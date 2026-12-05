import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { ensureDir, launch, outWork } from './lib/browser.mjs'
import { loadConfig, parseArgs, rel, writeJson } from './lib/paths.mjs'
import { serve } from './lib/server.mjs'

/**
 * What the live page does when the browser takes its WebGL context away (src/app/lost.ts).
 *
 * The built page is served from this machine and opened in a browser. The tool takes the context with the browser's own
 * WEBGL_lose_context extension and reads what a visitor would meet: what stands on the screen, whether anything still
 * reaches the card, whether the page comes back by itself, and every line of the console, of any kind.
 *
 *   node tools/lostcontext.mjs [--dist dist] [--name NAME] [--cases restore,none,...] [--sizes hd,phone] [--local]
 *                              [--season winter] [--quality low|medium|plain] [--limit 300] [--ready 300]
 *     --cases   restore   the page whole and at rest, a loss, then the context given back
 *               none      a loss and no context given back
 *               second    a loss, the load that follows, and a second loss right after it
 *               shake     a loss while a shake is held: asked for while the season it goes to is in the making
 *               making    a loss in the first seconds, while the other seasons are in the making
 *               low, medium, plain   a loss at each quality (plain: the address names none)
 *               change    a loss after the swap window of a change and before its landing: the season that came is drawn
 *               fragment  a loss on an address that ends with a fragment and names the season already
 *               offline   a second loss soon after a load of the page's own, with the network gone: the words, and
 *                         no mark of a broken picture where the still that could not be fetched was laid
 *               offline-first   a first loss with the network gone, no context given back: the words at once, no load
 *                         in 10 s; then the network given back: the page runs its wait and loads itself once
 *               unanswered   a first loss while the browser says that it is on a network and every request is refused,
 *                         no context given back: the page asks for its own address before its load, is given no answer
 *                         and makes no load in 10 s, with the words; then requests let through: it loads itself once
 *                         in 20 s
 *               loop      a loss on the address of the loop (mode=loop), which lays no first still while it draws
 *               menu      after the loss: the menu key, a click, a touch, a season mark, with the motion permission watched
 *               reduced   a loss while a shake is held, and reduced motion turned on after it
 *               usual     no loss at all: the page until every season is made, its marks with their times, its picture
 *                         at rest and every line of its console; only when it is asked for, at --quality (low)
 *     --local   the installed Chrome with its graphics card, as a visitor has it; without it the pinned browser
 *     --limit   the seconds a page is given to come to a mark
 *     --ready   the seconds the case `restore` waits for every season to be made before it takes the context
 *     --until   what the case `usual` waits for: made (every season made, as it is) or detail (the whole pictures of
 *               the season on show have arrived, which is what tools/firstlook.mjs calls ready)
 *
 * In every case the tool counts, from the loss on: the calls that reach the card, the calls of the page's own frames (a
 * function the page hands to requestAnimationFrame again and again) and the copies of the page's canvas onto another.
 * The season of a picture is read from the picture: it is laid beside the first still of each season, drawn on a page
 * whose scripts are held back, and the nearest names it. A frame of a shake is read by its colours, not pixel by pixel,
 * since the globe and the camera move in it (coloursOf). Which mark is lit is read from the frame as well.
 *
 * Files: out/work/context/<name>/: a picture before the loss, right after it, a moment later, and when the page is back
 * or stays as it is; a sheet of them for each case; lines.txt and result.json, which keeps every load of a case with its
 * time and the mark the page wrote for its own load. It ends with 1 when a case fails.
 * Run it alone on the machine.
 */

const args = parseArgs(process.argv.slice(2))
const cfg = loadConfig()
const str = (k, d) => (args[k] && args[k] !== true ? String(args[k]) : d)
const dist = path.resolve(str('dist', rel('dist')))
const name = str('name', 'context')
const LOSSES = ['restore', 'none', 'second', 'shake', 'making', 'low', 'medium', 'plain']
const MORE = ['change', 'fragment', 'offline', 'offline-first', 'unanswered', 'loop', 'menu', 'reduced']
const ALL = [...LOSSES, ...MORE, 'usual']
const cases = str('cases', [...LOSSES, ...MORE].join(',')).split(',')
const sizes = str('sizes', 'hd,phone').split(',')
const season = str('season', cfg.seasons[0])
const LIMIT = Number(str('limit', '300')) * 1000
const READY = Number(str('ready', '300')) * 1000
const UNTIL = str('until', 'made') === 'detail' ? 'detail' : 'made'
const local = args.local === true
const dir = ensureDir(outWork('context', name))
for (const c of cases) if (!ALL.includes(c)) throw new Error(`no case ${c}: ${ALL.join(', ')}`)

/** The page's own numbers (src/app/lost.ts), and how late a timer may be on a machine that draws without a card. */
const WAIT_MS = 4000
const LATE_MS = 2500
/**
 * A held shake begins two beats in and lasts four seconds at most (config.shake.swapWindow, config.live.loadWaitSeconds),
 * by the page's clock. The tool counts that clock as the page does, frame by frame and a quarter of a second for a frame
 * at most, and the loss falls when the count is this: the page's own clock is there or behind (it does not run ahead of
 * the engine's steps), so on a slow machine the loss can fall before the page has decided the hold. The files of the
 * season the shake goes to are held back by the tool, so that season cannot come at any point of the shake, on a machine
 * of any speed: what the case needs is a shake that is on, toward a season that is not made, drawn in the season it began in.
 */
const HELD_MS = 2000
/**
 * A change's swap window ends 1.8 s after the press and the shake lands at 2.4 s (config.shake.swapWindow, 100 beats a
 * minute), by the page's clock, which counts a quarter of a second for a frame at most and never runs more than that
 * ahead of the engine's steps: on a machine that draws a shake slowly it is far behind the wall (30 s and 14 frames after a
 * press the season had not turned, MEASURED at 1920x1080 on a machine without a card). So the loss of the case `change`
 * is set by the picture, and this is how long the tool waits for it. A frame of the swap is a storm: no miniature is to be
 * seen in it, and its colours go from those of the season that leaves to those of the season that comes as the window
 * runs. In the middle of that way no picture says which side of the page's rule a frame is on (src/shake/change.ts,
 * `seasonDrawn`; its unit tests hold the middle): a frame at four fifths of the way lay before the turn at 1920x1080 and
 * after it at phone size (MEASURED). So the loss falls when the colours have stopped moving, which is after the window:
 * every frame of the last `SETTLE_MS` of the page's clock, and `SETTLE_FRAMES` of them at least, nearer the season that
 * comes than `CLEAR` of the way to any other, and all of them within `EASE` of one another.
 */
const CAME_LIMIT_MS = 240000
const CLEAR = 0.8
const EASE = 0.05
const SETTLE_MS = 300
const SETTLE_FRAMES = 5
/**
 * Where a browser draws its own mark of a broken picture: at the top left of an img that has a size and no picture, with
 * a line around that img. The still is laid from the corner of the page, so the mark stood in the corner of the frame
 * and the line along its top and its left (MEASURED at both sizes: the brightest pixel of the mark 255 on a page without
 * the words, 89 under them; of the line 192 and 69; of the ground 10). The corner of the frame, `CORNER` pixels of the
 * page a side, is read against the square of ground next to it on the way into the page, which no such line crosses.
 */
const CORNER = 24
const CORNER_MOST = 12
const MEMORY = 'globe:loaded-after-loss'
const NOTICE = 'The globe stopped drawing. Reload the page to try again.'
/** How long a page that lost its context with the network gone is watched for a load: more than twice its wait. */
const STAY_MS = 10000
/** How long a page that got no answer is given to load itself once requests are let through: its step of 15 s, the 4 s of a request, and a second. */
const ANSWERED_MS = 20000
const after = (from) => cfg.seasons[(cfg.seasons.indexOf(from) + 1) % cfg.seasons.length]
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const DONE = Symbol('done')

const server = await serve({ dist })
const browser = await launch({ local })
const out = []
const say = (line) => {
  out.push(line)
  process.stdout.write(`${line}\n`)
}
const results = []

/** Counts every call that reaches the card from the moment the browser tells the page that its context is gone. */
function watchCard() {
  const w = (window.__card = { on: false, calls: 0, names: {}, before: null, isLost: WebGL2RenderingContext.prototype.isContextLost })
  try {
    w.before = JSON.parse(sessionStorage.getItem('tool:calls'))
    sessionStorage.removeItem('tool:calls')
  } catch {
    w.before = null
  }
  // The page's own frames. A function it hands to requestAnimationFrame again and again is a loop of frames: the app's, and
  // the interface's copy of the picture. Each call of one from the loss on is counted. What is handed once is a turn.
  const raf = (w.raf = window.requestAnimationFrame.bind(window))
  const handed = new WeakMap()
  w.frames = 0
  w.turns = 0
  w.loops = 0
  window.requestAnimationFrame = (fn) => {
    // What is no function is the browser's to refuse, in its own words.
    if (typeof fn !== 'function') return raf(fn)
    handed.set(fn, (handed.get(fn) ?? 0) + 1)
    return raf((t) => {
      const loop = handed.get(fn) > 1
      if (!w.on) w.loops += loop ? 1 : 0
      else if (loop) w.frames++
      else w.turns++
      return fn(t)
    })
  }
  // Every copy of the page's canvas onto another from the loss on.
  w.copies = 0
  const draw = CanvasRenderingContext2D.prototype.drawImage
  CanvasRenderingContext2D.prototype.drawImage = function (what, ...a) {
    if (w.on && what instanceof HTMLCanvasElement && what.id === 'view') w.copies++
    return draw.call(this, what, ...a)
  }
  const proto = WebGL2RenderingContext.prototype
  for (const key of Object.getOwnPropertyNames(proto)) {
    const d = Object.getOwnPropertyDescriptor(proto, key)
    if (!d || typeof d.value !== 'function' || key === 'constructor') continue
    const real = d.value
    proto[key] = function (...a) {
      if (w.on) {
        w.calls++
        w.names[key] = (w.names[key] ?? 0) + 1
      }
      return real.apply(this, a)
    }
  }
  // From the loss on: how long the page stays, and the longest stretch in which its thread did not come to a timer.
  let beat = 0
  document.addEventListener(
    'webglcontextlost',
    () => {
      if (w.on) return
      w.on = true
      // The browser took the context by itself, before the tool asked for it.
      w.natural = w.took === undefined
      // The status node that is in the page at the loss, and each time it is taken out of the page from here on.
      w.status = document.querySelector('#ui [role="status"]')
      w.statusOut = 0
      if (w.status)
        new MutationObserver((records) => {
          for (const r of records) for (const n of r.removedNodes) if (n === w.status || n.contains(w.status)) w.statusOut++
        }).observe(document.getElementById('ui'), { childList: true, subtree: true })
      w.lostAt = beat = performance.now()
      // When the page first says that it cannot draw, by its own clock from the loss, and what it says in the frame after the loss.
      const words = () => {
        if (document.documentElement.hasAttribute('data-cannot')) w.words ??= Math.round(performance.now() - w.lostAt)
      }
      new MutationObserver(words).observe(document.documentElement, { attributes: true, attributeFilter: ['data-cannot'] })
      raf(() => {
        words()
        w.wordsFrame = document.documentElement.hasAttribute('data-cannot') ? (document.querySelector('#ui > p .says-words')?.textContent ?? '') : ''
      })
      // What the frame after the loss paints of each season mark: the light of its dot and the colour of its glyph.
      raf(() => {
        w.lights = [...document.querySelectorAll('[data-season]')].map((b) => ({ season: b.dataset.season, dot: Number(getComputedStyle(b, '::after').opacity), glow: Number(getComputedStyle(b, '::before').opacity), colour: getComputedStyle(b).color }))
      })
      w.stood = 0
      setInterval(() => {
        const now = performance.now()
        w.stood = Math.max(w.stood, now - beat)
        beat = now
      }, 50)
      // When the file of the still is whole over the soft picture.
      const sharp = () => {
        const stills = [...document.querySelectorAll('#first img')].filter((i) => !i.src.startsWith('data:'))
        if (stills.length > 0 && stills.every((i) => i.complete && i.naturalWidth > 0)) w.sharp = Math.round(performance.now() - w.lostAt)
        else raf(sharp)
      }
      raf(sharp)
    },
    true,
  )
  // The page's own marks, with the time each was first seen, in ms from the start of the load.
  const marks = (window.__marks = {})
  const seen = () => {
    const d = document.documentElement.dataset
    const now = Math.round(performance.now())
    if (d.firstPicture) marks.firstPicture ??= now
    if (d.made) marks[`made-${d.made}`] ??= now
    if (d.detail) marks[`detail-${d.detail}`] ??= now
    if (document.getElementById('ui')?.dataset.interface === 'shown') marks.controls ??= now
    if (marks.firstPicture && !window.firstStill) marks.handedOver ??= now
  }
  new MutationObserver(seen).observe(document, { attributes: true, childList: true, subtree: true, attributeFilter: ['data-first-picture', 'data-made', 'data-detail', 'data-interface', 'data-live'] })
  window.__seen = seen
  window.addEventListener('pagehide', () => {
    try {
      if (w.on) sessionStorage.setItem('tool:calls', JSON.stringify({ calls: w.calls, stayed: Math.round(performance.now() - w.lostAt), stood: Math.round(Math.max(w.stood, performance.now() - beat)), sharp: w.sharp ?? -1, taking: Math.round(w.left - w.took), told: Math.round(w.lostAt - w.left), frames: w.frames, turns: w.turns, copies: w.copies }))
    } catch {
      // a page without storage keeps no count over a load
    }
  })
}

const read = (page) =>
  page.evaluate(() => {
    const doc = document.documentElement
    const view = document.getElementById('view')
    const first = document.getElementById('first')
    const imgs = [...first.querySelectorAll('img')]
    const stills = imgs.filter((i) => !i.src.startsWith('data:'))
    // The words that are seen, and every status node of the interface with what it says.
    const notice = document.querySelector('#ui > p .says-words')
    const status = [...document.querySelectorAll('#ui [role="status"]')]
    return {
      address: location.search,
      firstPicture: doc.dataset.firstPicture ?? '',
      made: doc.dataset.made ?? '',
      cannot: doc.dataset.cannot ?? '',
      // The canvas waits at a hair and never at nothing (0.004 in the page's sheet, item 295), before its first picture and
      // again after a loss: it is hidden at 0.005 or less, a level of 255 at most for the eye, and shown above that.
      canvasShown: !(Number(getComputedStyle(view).opacity) <= 0.005),
      stillFiles: [...new Set(stills.map((i) => (i.currentSrc || i.src).replace(/^.*\/first\//, '').replace(/\?.*$/, '')))],
      stillArrived: stills.length > 0 && stills.every((i) => i.complete && i.naturalWidth > 0),
      soft: imgs.length - stills.length,
      // Every img that is in the page and holds no decoded picture: a browser draws its mark of a broken picture there.
      bare: [...document.images].filter((i) => i.isConnected && !(i.complete && i.naturalWidth > 0)).map((i) => ((i.currentSrc || i.src).startsWith('data:') ? 'a picture of the page' : (i.currentSrc || i.src).replace(/^.*\//, '').replace(/\?.*$/, '') || 'no file')),
      notice: notice ? notice.textContent : '',
      said: status.map((n) => n.textContent),
      // The status node that says the words is the one that was in the page at the loss, never taken out since.
      sameStatus: status.length === 1 && status[0] === window.__card.status && window.__card.statusOut === 0,
      controls: document.getElementById('ui').dataset.interface ?? '',
      lit: [...document.querySelectorAll('[data-season][aria-pressed="true"]')].map((b) => b.dataset.season).join(' '),
      held: document.querySelector('[data-control="shake"]')?.getAttribute('aria-disabled') ?? '',
      lost: window.__card.isLost.call(view.getContext('webgl2')),
      marks: (window.__seen(), { ...window.__marks }),
      calls: window.__card.calls,
      names: window.__card.names,
      callsBeforeLoad: window.__card.before === null ? null : String(window.__card.before.calls),
      stayed: window.__card.before === null ? null : window.__card.before.stayed,
      stood: window.__card.before === null ? Math.round(window.__card.stood ?? 0) : window.__card.before.stood,
      sharp: window.__card.before === null ? (window.__card.sharp ?? -1) : window.__card.before.sharp,
      taking: window.__card.before === null ? Math.round(window.__card.left - window.__card.took) : window.__card.before.taking,
      told: window.__card.before === null ? Math.round(window.__card.lostAt - window.__card.left) : window.__card.before.told,
      frames: window.__card.frames,
      turns: window.__card.turns,
      loops: window.__card.loops,
      copies: window.__card.copies,
      framesBeforeLoad: window.__card.before === null ? null : window.__card.before.frames,
      copiesBeforeLoad: window.__card.before === null ? null : window.__card.before.copies,
      natural: window.__card.natural === true,
      lights: window.__card.lights ?? null,
      words: window.__card.words ?? null,
      wordsFrame: window.__card.wordsFrame ?? null,
      target: [...document.querySelectorAll('[data-season][data-target]')].map((b) => b.dataset.season).join(' '),
      menu: [...document.querySelectorAll('[data-menu]')].some((m) => !m.hidden),
      pressed: document.querySelectorAll('[data-press]').length,
      asked: window.__asked ?? 0,
      hash: location.hash,
      mark: (() => {
        try {
          return sessionStorage.getItem('globe:loaded-after-loss')
        } catch {
          return 'unreadable'
        }
      })(),
      clock: Date.now(),
      boxes: [...document.querySelectorAll('[data-season]')].map((b) => {
        const r = b.getBoundingClientRect()
        return { season: b.dataset.season, x: r.x, y: r.y, w: r.width, h: r.height }
      }),
    }
  })

async function mark(page, test, limit = LIMIT) {
  try {
    await page.waitForFunction(test, null, { timeout: limit, polling: 100 })
    return true
  } catch {
    return false
  }
}

/** The page's first picture, the canvas in full sight over it with the still gone, and the controls in their place. */
async function whole(page, loop = false) {
  const t0 = Date.now()
  // The loop has no controls and no first still: it is whole when its canvas is in sight with its first picture.
  const ok = loop
    ? await mark(page, () => document.documentElement.dataset.firstPicture === '1' && document.getElementById('view').dataset.live !== undefined)
    : await mark(page, () => document.documentElement.dataset.firstPicture === '1' && document.getElementById('view').dataset.live !== undefined && !window.firstStill && document.getElementById('ui').dataset.interface === 'shown')
  await sleep(1500)
  return { ok, seconds: (Date.now() - t0) / 1000 }
}

const lose = (page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        const view = document.getElementById('view')
        const gl = view.getContext('webgl2')
        window.__take = gl.getExtension('WEBGL_lose_context')
        document.addEventListener('webglcontextlost', () => window.__card.raf(() => window.__card.raf(() => resolve(true))), { capture: true, once: true })
        window.__card.took = performance.now()
        window.__take.loseContext()
        window.__card.left = performance.now()
      }),
  )

/**
 * The press on Shake and the loss, both in the page, the loss in the frame that the page has just drawn: that frame comes
 * back small, with what the page says of Shake and of the making at that moment. With `until` the loss is in the first
 * frame in which the colours have come to rest at that season (read as the tool reads such a frame: its upper four
 * fifths, small, against each first still; `CLEAR`, `EASE`, `SETTLE_MS` and `SETTLE_FRAMES` above) or `ms` after the
 * press at the latest; without it, when the tool has counted `ms` of the page's clock since the press.
 */
const pressThenLose = async (page, ms, refs, until) => {
  // The tool's own reading of colours, handed to the page as it is written here: one reading on both sides.
  await page.evaluate(`window.__colours = ${coloursOf}`)
  return page.evaluate(
    ({ ms, refs, until, clear, ease, settle, frames }) =>
      new Promise((resolve) => {
        const view = document.getElementById('view')
        const take = view.getContext('webgl2').getExtension('WEBGL_lose_context')
        window.__take = take
        const keep = document.createElement('canvas')
        keep.width = 480
        keep.height = Math.max(1, Math.round((480 * view.height) / Math.max(1, view.width)))
        const eye = document.createElement('canvas')
        eye.width = 96
        eye.height = 72
        const look = eye.getContext('2d', { willReadFrequently: true })
        // How far a frame is on the way to the season that comes: its distance from that season's first still over its
        // distance from the nearest other. Under one, that season is the nearest.
        const ways = []
        const came = () => {
          look.drawImage(view, 0, 0, view.width, Math.round(view.height * 0.8), 0, 0, 96, 72)
          const mine = window.__colours(look.getImageData(0, 0, 96, 72).data, 4)
          const far = (ref) => ref.reduce((sum, v, i) => sum + Math.abs(v - mine[i]), 0)
          const others = Object.keys(refs).filter((s) => s !== until).map((s) => far(refs[s]))
          ways.push({ clock: last.clock, way: far(refs[until]) / Math.max(1e-6, Math.min(...others)) })
          // At rest: the last frames, `frames` of them at least and back to one that is `settle` ms of the clock old or older.
          let first = ways.length - frames
          if (first < 0) return false
          while (first > 0 && ways[first].clock > last.clock - settle) first--
          if (ways[first].clock > last.clock - settle) return false
          const span = ways.slice(first).map((w) => w.way)
          return span.every((w) => w < clear) && Math.max(...span) - Math.min(...span) < ease
        }
        const last = { picture: '', disabled: false, made: '', ms: 0, frames: 0, clock: 0, ways: [] }
        document.addEventListener('webglcontextlost', () => window.__card.raf(() => window.__card.raf(() => resolve(last))), { capture: true, once: true })
        const shake = document.querySelector('[data-control="shake"]')
        const t0 = performance.now()
        shake.click()
        let before = null
        const tick = (now) => {
          const t = performance.now() - t0
          // The page's clock (src/app/session.ts): the time between two frames, a quarter of a second at most.
          if (before !== null) last.clock += Math.min(Math.max(0, now - before), 250)
          before = now
          last.frames++
          if (until ? t < ms && !came() : last.clock < ms) return void window.__card.raf(tick)
          keep.getContext('2d').drawImage(view, 0, 0, keep.width, keep.height)
          last.picture = keep.toDataURL('image/png')
          last.disabled = shake.getAttribute('aria-disabled') === 'true'
          last.made = document.documentElement.dataset.made ?? ''
          last.ms = Math.round(t)
          last.clock = Math.round(last.clock)
          last.ways = ways.slice(-8).map((w) => Number(w.way.toFixed(2)))
          window.__card.took = performance.now()
          take.loseContext()
          window.__card.left = performance.now()
        }
        window.__card.raf(tick)
      }),
    { ms, refs: until ? Object.fromEntries(Object.entries(refs).map(([s, b]) => [s, coloursOf(b, 3)])) : {}, until, clear: CLEAR, ease: EASE, settle: SETTLE_MS, frames: SETTLE_FRAMES },
  )
}

const giveBack = (page) => page.evaluate(() => window.__take.restoreContext()).catch(() => undefined)

async function stats(file) {
  const { data, info } = await sharp(file).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true })
  let sum = 0
  let dark = 0
  for (let i = 0; i < data.length; i++) {
    sum += data[i]
    if (data[i] < 12) dark++
  }
  return { mean: sum / data.length, dark: dark / data.length, width: info.width, height: info.height }
}

/** The brightest pixel in the corner of a frame, and in the ground next to it on the way in: `k` pixels of the file to one of the page. */
async function cornerOf(file, k) {
  const side = Math.round(CORNER * k)
  const most = async (at) => {
    const data = await sharp(file).extract({ left: at, top: at, width: side, height: side }).removeAlpha().raw().toBuffer()
    let m = 0
    for (let i = 0; i < data.length; i++) if (data[i] > m) m = data[i]
    return m
  }
  return { corner: await most(0), ground: await most(side) }
}

/** A picture small enough to lay beside another: its upper four fifths, where no control stands. */
async function small(file) {
  const meta = await sharp(file).metadata()
  return sharp(file).extract({ left: 0, top: 0, width: meta.width, height: Math.round(meta.height * 0.8) }).removeAlpha().resize(96, 72, { fit: 'fill' }).raw().toBuffer()
}

/** The first still of every season at this size, as the page lays it before any script of the app has run. */
const stills = {}
async function references(size, fmt, phone) {
  if (stills[size]) return stills[size]
  const context = await browser.newContext({ viewport: { width: fmt.width, height: fmt.height }, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone })
  const page = await context.newPage()
  await page.route('**/*.js', (r) => r.abort())
  const refs = {}
  for (const s of cfg.seasons) {
    const to = new URL(server.url)
    to.searchParams.set('season', s)
    await page.goto(to.href)
    await mark(page, () => {
      const all = [...document.querySelectorAll('#first img')].filter((i) => !i.src.startsWith('data:'))
      return all.length > 0 && all.every((i) => i.complete && i.naturalWidth > 0)
    }, 20000)
    await sleep(900)
    const file = path.join(dir, `still-${size}-${s}.png`)
    await page.screenshot({ path: file })
    refs[s] = await small(file)
  }
  await context.close()
  return (stills[size] = refs)
}

/** The season a picture shows: the one whose first still it is nearest to, with how far it is from each. */
async function seasonOf(file, refs) {
  const mine = await small(file)
  const far = {}
  for (const [s, ref] of Object.entries(refs)) {
    let sum = 0
    for (let i = 0; i < ref.length; i++) sum += Math.abs(ref[i] - mine[i])
    far[s] = Number((sum / ref.length).toFixed(2))
  }
  const order = Object.keys(far).sort((x, y) => far[x] - far[y])
  return { season: order[0], far, text: order.map((s) => `${s} ${far[s]}`).join(', ') }
}

/**
 * The colours of a picture, wherever they are in it: of every pixel that is lit, the hue in twelve parts of the circle,
 * weighed by how strong the colour is, and the white in it as a thirteenth part; the parts sum to one. `step` is the
 * number of values a pixel has. A shake moves the globe and the camera and whirls what falls, so a frame of it lies
 * pixel by pixel near no first still (35.1 from fall and 35.5 from winter, MEASURED at phone size on a frame of winter),
 * while its colours stay those of its season (0.149 from winter, 0.302 from spring, the next, for that frame). It is a
 * reading of a storm and of nothing else: between the storm and the landing of a change to spring the frames at phone
 * size lie nearer winter's first still than spring's by their colours (0.16 against 0.21, MEASURED), and the tool reads
 * no frame of that time.
 */
function coloursOf(data, step) {
  const parts = new Array(13).fill(0)
  for (let i = 0; i + 2 < data.length; i += step) {
    const r = data[i]
    const g = data[i + 1]
    const b = data[i + 2]
    const most = Math.max(r, g, b)
    const least = Math.min(r, g, b)
    if (most < 48) continue
    const strong = most - least
    if (strong > 0) {
      const hue = most === r ? ((g - b) / strong + 6) % 6 : most === g ? (b - r) / strong + 2 : (r - g) / strong + 4
      parts[Math.floor(hue * 2) % 12] += strong / 255
    }
    parts[12] += least / 255
  }
  const all = parts.reduce((sum, v) => sum + v, 0) || 1
  return parts.map((v) => v / all)
}

/** The season of a frame of a shake: its colours beside those of each first still, and the nearest names it. */
async function shownBy(file, refs) {
  const mine = coloursOf(await small(file), 3)
  const far = {}
  for (const [s, ref] of Object.entries(refs)) far[s] = Number(coloursOf(ref, 3).reduce((sum, v, i) => sum + Math.abs(v - mine[i]), 0).toFixed(3))
  const order = Object.keys(far).sort((x, y) => far[x] - far[y])
  return { season: order[0], far, text: `by its colours ${order.map((s) => `${s} ${far[s]}`).join(', ')}` }
}

/** The season mark that is lit in a picture: the brightest tenth of each mark's place is weighed, and the brightest mark named. */
async function litOf(file, boxes, width) {
  if (!boxes.length) return { season: '', text: 'no marks' }
  const meta = await sharp(file).metadata()
  const k = meta.width / width
  const light = {}
  for (const b of boxes) {
    const box = { left: Math.max(0, Math.round(b.x * k)), top: Math.max(0, Math.round(b.y * k)), width: Math.max(1, Math.round(b.w * k)), height: Math.max(1, Math.round(b.h * k)) }
    if (box.left + box.width > meta.width || box.top + box.height > meta.height) continue
    const data = await sharp(file).extract(box).removeAlpha().greyscale().raw().toBuffer()
    const sorted = [...data].sort((x, y) => y - x)
    const top = sorted.slice(0, Math.max(1, Math.round(sorted.length / 10)))
    light[b.season] = Number((top.reduce((x, y) => x + y, 0) / top.length).toFixed(1))
  }
  const order = Object.keys(light).sort((x, y) => light[y] - light[x])
  return { season: order[0] ?? '', light, lead: order.length > 1 ? light[order[0]] - light[order[1]] : 0, text: order.map((s) => `${s} ${light[s]}`).join(', ') }
}

async function run(id, size) {
  const fmt = cfg.formats[size]
  if (!fmt) throw new Error(`no size ${size}`)
  const phone = size !== 'hd'
  const refs = await references(size, fmt, phone)
  const context = await browser.newContext({ viewport: { width: fmt.width, height: fmt.height }, deviceScaleFactor: phone ? 3 : 1, hasTouch: phone, isMobile: phone })
  const page = await context.newPage()
  const lines = []
  const where = []
  /** A line the browser writes by itself for a file of this server that it could not fetch. */
  const refused = (i) => /^error: Failed to load resource: net::ERR_/.test(lines[i]) && where[i].startsWith(server.url)
  // Every load of the case: when the page asked for a document, and which. A change of address inside the document asks for none.
  const navs = []
  const began = Date.now()
  page.on('console', (m) => {
    lines.push(`${m.type()}: ${m.text()}`)
    where.push(m.location()?.url ?? '')
  })
  page.on('pageerror', (e) => {
    lines.push(`pageerror: ${e.message}`)
    where.push('')
  })
  // Every file of a first still that the page asks for: a still whose file cannot be had leaves the page, and is known by this.
  const asks = []
  // Every request of the page's own address that is no load: what the page asks right before its load, to hear whether anything answers.
  const own = []
  const bare = (address) => address.replace(/#.*$/, '')
  page.on('request', (r) => {
    if (r.isNavigationRequest() && r.frame() === page.mainFrame()) navs.push({ ms: Date.now() - began, address: r.url().slice(server.url.length - 1) })
    else if (bare(r.url()) === bare(page.url())) own.push(Date.now() - began)
    const still = /\/first\/([^/?]+)/.exec(r.url())
    if (still) asks.push(still[1])
  })
  await page.addInitScript(watchCard)
  // The motion permission of a phone, as the app asks for it at the first press: here it only counts how often it is asked.
  if (id === 'menu')
    await page.addInitScript(() => {
      window.__asked = 0
      const source = window.DeviceMotionEvent ?? (window.DeviceMotionEvent = function DeviceMotionEvent() {})
      source.requestPermission = () => {
        window.__asked++
        return Promise.resolve('denied')
      }
    })
  const tag = `${id}-${size}`
  const fails = []
  const notes = []
  const shots = []
  let extra = {}
  const need = (ok, what) => {
    if (!ok) fails.push(what)
    return ok
  }
  const shot = async (k, label) => {
    const file = path.join(dir, `${tag}-${k}.png`)
    await page.screenshot({ path: file })
    const s = await stats(file)
    shots.push({ file, label, ...s })
    return { ...s, file }
  }
  /** Waits for the page to load itself again; says how long it took, or null when it did not. */
  const loadsAgain = async (from, limit) => {
    const t0 = Date.now()
    while (navs.length === from && Date.now() - t0 < limit) await sleep(50)
    return navs.length === from ? null : Date.now() - t0
  }
  const loop = id === 'loop'
  const held = id === 'shake' || id === 'reduced'
  // With every request refused the file of the still cannot be had again: this server lets the browser keep nothing
  // (cache-control: no-store). Such a case wants the words, on a page that shows nothing else: the still is asked for, and
  // an img whose file cannot be had leaves the page, where a browser would draw its own mark of a broken picture.
  const cut = id === 'offline' || id === 'offline-first' || id === 'unanswered'
  const named = id === 'usual' ? str('quality', 'low') : id
  const quality = named === 'medium' ? 'medium' : named === 'plain' ? null : 'low'
  const address = new URL(server.url)
  address.searchParams.set('season', season)
  if (quality) address.searchParams.set('quality', quality)
  if (loop) address.searchParams.set('mode', 'loop')
  if (id === 'fragment') address.hash = 'review'

  try {
    // A request that is given no answer waits: the season the shake goes to is in the making for as long as the case lasts.
    if (held) await page.route(`**/assets/${after(season)}/**`, () => undefined)
    await page.goto(address.href)
    const up = await whole(page, loop)
    need(up.ok, `the page did not come whole in ${LIMIT / 1000} s`)
    if (id === 'restore' || id === 'change') {
      const made = await mark(page, () => document.documentElement.dataset.made === 'ready', READY)
      notes.push(made ? 'every season was made before the loss' : `the seasons were not all made ${READY / 1000} s after the page was whole: lost while in the making`)
      if (id === 'change') need(made, 'the seasons were not all made: the change would have been held')
      await sleep(1000)
    }
    if (id === 'usual') {
      const made = await mark(page, UNTIL === 'detail' ? () => document.documentElement.dataset.detail === 'ready' : () => document.documentElement.dataset.made === 'ready', READY)
      need(made, UNTIL === 'detail' ? `the whole pictures had not arrived ${READY / 1000} s after the page was whole` : `the seasons were not all made ${READY / 1000} s after the page was whole`)
      await sleep(2000)
      // A picture at rest, and whether the page stands still: two pictures 1.5 s apart, equal in every pixel or not.
      const raw = async (k, label) => {
        await shot(k, label)
        const pixels = await sharp(path.join(dir, `${tag}-${k}.png`)).removeAlpha().raw().toBuffer()
        return { pixels, sha: crypto.createHash('sha256').update(pixels).digest('hex').slice(0, 16) }
      }
      const a = await raw('1-rest', UNTIL === 'detail' ? 'at rest, the whole pictures arrived' : 'at rest, every season made')
      await sleep(1500)
      const b = await raw('2-rest-later', '1.5 s later')
      let differ = 0
      for (let i = 0; i < a.pixels.length; i += 3) if (a.pixels[i] !== b.pixels[i] || a.pixels[i + 1] !== b.pixels[i + 1] || a.pixels[i + 2] !== b.pixels[i + 2]) differ++
      const now = await read(page)
      extra = { marks: now.marks, picture: a.sha, later: b.sha, differ, address: now.address }
      need(now.canvasShown && !now.cannot && now.stillFiles.length === 0 && now.controls === 'shown', 'the page is not whole at rest')
      notes.push(`marks in ms: ${Object.entries(now.marks).map(([k, v]) => `${k} ${v}`).join(', ')}; picture at rest ${a.sha}, 1.5 s later ${b.sha} (${differ} pixels differ)`)
      throw DONE
    }
    if (id === 'offline') {
      // A tab that loaded itself after a loss a moment ago, and then no network at all: nothing the page asks for arrives.
      await page.evaluate((key) => sessionStorage.setItem(key, String(Date.now())), MEMORY)
      await page.route('**/*', (r) => r.abort())
      await context.setOffline(true)
      notes.push('the mark of a load made a moment ago was written by the tool, then every request was refused')
    }
    if (id === 'offline-first') {
      // A page that never loaded itself, and then no network at all: a laptop that wakes before its network is back.
      await page.route('**/*', (r) => r.abort())
      await context.setOffline(true)
      const says = await page.evaluate(() => navigator.onLine)
      need(says === false, `the browser says navigator.onLine is ${says}`)
      notes.push(`no mark of a load; every request was refused and the browser says navigator.onLine is ${says}`)
    }
    if (id === 'unanswered') {
      // A page that never loaded itself, on a network where nothing answers while the browser says that it is on one: weak
      // data in a tunnel, Wi-Fi with no uplink, a network that wants a sign-in first.
      await page.route('**/*', (r) => r.abort())
      const says = await page.evaluate(() => navigator.onLine)
      need(says === true, `the browser says navigator.onLine is ${says}`)
      notes.push(`no mark of a load; every request was refused and the browser says navigator.onLine is ${says}`)
    }
    const before = await shot('1-before', 'before the loss')
    const at = await read(page)
    // The season the page draws, read from its picture: the still that a loss lays is wanted of that one, whatever was asked for.
    let drawn = await seasonOf(before.file, refs)
    if (loop) {
      // The loop draws one season, the address's, with a camera of its own: its picture is near no first still.
      notes.push(`the loop's picture is near no first still (${drawn.text}): its season is the address's`)
      drawn = { ...drawn, season }
    }
    const litBefore = await litOf(before.file, at.boxes, fmt.width)
    notes.push(`at the loss: seasons ${at.made}, canvas ${at.canvasShown ? 'shown' : 'hidden'}, marks in ms ${Object.entries(at.marks).map(([k, v]) => `${k} ${v}`).join(', ')}`)
    if (id === 'making') need(at.made === 'making', `the seasons were ${at.made} at the loss, not in the making`)
    const from = navs.length
    const asked = asks.length
    const owned = own.length
    const t0 = Date.now()
    if (id === 'change' || held) {
      // The press, and the loss in a frame that the page has just drawn (the first that shows the season that comes, or the
      // one at a set count of the page's clock): that frame is kept small, and it is the picture drawn before the loss. A
      // picture that the tool takes from outside is older than the loss by as long as the tool and the machine need, and
      // the shake goes on in that time.
      const last = await pressThenLose(page, id === 'change' ? CAME_LIMIT_MS : HELD_MS, refs, id === 'change' ? after(season) : null)
      const file = path.join(dir, `${tag}-0-last-frame.png`)
      fs.writeFileSync(file, Buffer.from(last.picture.split(',')[1], 'base64'))
      const s = await stats(file)
      shots.push({ file, label: 'the last frame drawn', ...s })
      // The canvas alone, as the app drew it, with nothing of the page over it: a frame of a shake, read by its colours.
      drawn = await shownBy(file, refs)
      if (id === 'change') {
        need(drawn.season === after(season), `the frame drawn before the loss shows ${drawn.season} (${drawn.text}): the loss did not fall after the change`)
        need(last.disabled, 'the shake had landed before the loss')
        notes.push(`Shake pressed and the context taken when the colours of the frames had come to rest at ${after(season)} (the way to it in the last frames: ${last.ways.join(', ')}), ${last.ms} ms and ${last.frames} frames after the press (${last.clock} ms of the page's clock at most), the shake still on: the last frame drawn shows ${drawn.season}`)
      } else {
        // A shake asked for while the season it goes to is in the making is held: the globe goes on shaking in the season it
        // began in until that season is there. The case is a held shake only while that frame is of the season it began in.
        need(last.disabled && last.made === 'making', `at the loss Shake could ${last.disabled ? 'not ' : ''}be pressed and the seasons were ${last.made || 'unsaid'}: the shake was over, or every season made`)
        need(drawn.season === season, `the frame drawn before the loss shows ${drawn.season} (${drawn.text}): the season had turned, the shake was not held`)
        notes.push(`the files of ${after(season)} held back; Shake pressed, and the context taken when the tool had counted ${last.clock} ms of the page's clock, its most (${last.ms} ms and ${last.frames} frames after the press), the shake on and ${after(season)} not made: the last frame drawn shows ${drawn.season}`)
      }
    } else await lose(page)
    const wanted = drawn.season
    const lost = await shot('2-lost', 'right after the loss')
    const then = await read(page).catch(() => null)
    // The page with the context gone: a whole picture, the still of the season, nothing asked of the card, and presses that do nothing.
    if (then) {
      need(!then.natural, 'the browser took the context by itself before the tool did')
      need(!then.canvasShown, 'the canvas is still shown after the loss')
      if (!cut) need(then.stillFiles.length > 0 && then.stillFiles.every((f) => f.startsWith(`${wanted}-`)), `the still laid is ${then.stillFiles.join(', ') || 'none'}, wanted one of ${wanted}`)
      if (!cut) need(then.soft > 0 || then.stillArrived, 'no picture of the still was there in the frame after the loss')
      // The picture after the loss is of the season the picture before it showed: both are read from the pictures.
      const stands = await seasonOf(lost.file, refs)
      if (!cut) need(stands.season === wanted, `the picture after the loss shows ${stands.season} (${stands.text}), the picture before it ${wanted} (${drawn.text})`)
      notes.push(cut ? `by the pictures: ${wanted} before the loss (${drawn.text}), no still after it (mean ${lost.mean.toFixed(1)} against ${before.mean.toFixed(1)})` : `by the pictures: ${wanted} before the loss (${drawn.text}), ${stands.season} after it (${stands.text})`)
      if (!loop && !cut) {
        // The season mark that is lit is the season of the still, in the frame after the loss: what that frame paints of each
        // mark, and the marks in the picture. Shake does nothing from here on. A page that says its words at once, as one
        // does with the network gone at a first loss as at a second, has taken its controls away by that frame.
        const lit = then.lights ? then.lights.filter((l) => l.dot > 0.5).map((l) => l.season).join(' ') : ''
        need(lit === wanted, `in the frame after the loss the lit mark is ${lit || 'none'} (${(then.lights ?? []).map((l) => `${l.season} ${l.dot.toFixed(2)}`).join(', ')}), the still is of ${wanted}`)
        const seen = await litOf(lost.file, then.boxes, fmt.width)
        need(seen.season === wanted, `in the picture after the loss the brightest mark is ${seen.season} (${seen.text}), the still is of ${wanted}`)
        need(then.lit === wanted, `the season mark named as lit after the loss is ${then.lit || 'none'}, the still is of ${wanted}`)
        need(then.target === '', `the mark of ${then.target} still shows where a change goes`)
        need(then.held === 'true', 'Shake can be pressed after the loss')
        notes.push(`season marks: ${litBefore.season} the brightest before the loss (${litBefore.text}), ${seen.season} after it (${seen.text}); in the frame after the loss the dots are ${(then.lights ?? []).map((l) => `${l.season} ${l.dot.toFixed(2)}`).join(', ')}; Shake disabled: ${at.held} before, ${then.held} after`)
      }
      need(then.calls === 0, `${then.calls} calls reached the card after the loss (${Object.entries(then.names).slice(0, 6).map(([k, n]) => `${k} ${n}`).join(', ')})`)
      need(then.frames === 0, `${then.frames} frames of the page were called after the loss`)
    }
    if (!cut) need(lost.dark < before.dark + 0.1 && lost.mean > before.mean * 0.6, `the picture right after the loss is darker than a whole one (mean ${lost.mean.toFixed(1)} against ${before.mean.toFixed(1)}, dark share ${lost.dark.toFixed(3)} against ${before.dark.toFixed(3)})`)

    let again = null
    if (id === 'offline') {
      // The page must stay, and say so, with nothing to fetch the words from.
      await sleep(1500)
      const stays = await read(page)
      const stands = await shot('3-stays', 'the state it stays in')
      need(stays.cannot === '1' && stays.notice === NOTICE, `with the network gone the notice is "${stays.notice}"`)
      need(stays.said.length === 1 && stays.said[0] === NOTICE && stays.sameStatus, `the status nodes say ${JSON.stringify(stays.said)}, and the one that was there at the loss ${stays.sameStatus ? 'says it' : 'does not, or was taken out'}`)
      need(!stays.canvasShown, 'the canvas is shown')
      // The still of the season was asked for, and no other. Its file could not be had: no img without a picture is in the
      // page, and the corner of the frame, where the browser's mark of a broken picture stood, is as the ground next to it.
      const files = [...new Set(asks.slice(asked))]
      need(files.length > 0 && files.every((f) => f.startsWith(`${wanted}-`)), `the still asked for after the loss is ${files.join(', ') || 'none'}, wanted one of ${wanted}`)
      need(stays.bare.length === 0, `${stays.bare.length} img in the page with no decoded picture (${[...new Set(stays.bare)].join(', ')}): the browser draws its mark of a broken picture there`)
      const spot = await cornerOf(stands.file, phone ? 3 : 1)
      need(spot.corner - spot.ground <= CORNER_MOST, `a mark stands in the corner of the frame: its brightest pixel is ${spot.corner}, the ground's next to it ${spot.ground}`)
      need(navs.length === from, 'the page loaded again')
      need(stays.calls === 0 && stays.frames === 0 && stays.copies === 0, `${stays.calls} calls reached the card, ${stays.frames} frames were called, ${stays.copies} copies of the canvas were made`)
      const other = lines.filter((_, i) => !refused(i))
      need(other.length === 0, `${other.length} console lines that are not the browser's own for a file it could not fetch: ${[...new Set(other)].slice(0, 4).join(' | ')}`)
      notes.push(`network gone: notice "${stays.notice}", said by ${stays.said.length} status node${stays.said.length === 1 ? '' : 's'}; the file of the still (${files.join(', ') || 'none asked for'}) ${stays.stillArrived ? 'was there' : 'could not be fetched, the page stands on its ground with the words'}; img in the page with no decoded picture: ${stays.bare.length}; the brightest pixel in the corner of the frame ${spot.corner}, of the ground next to it ${spot.ground}; ${lines.length} console lines, ${lines.length - other.length} of them the browser's own for a file that it could not fetch`)
      throw DONE
    }
    if (id === 'offline-first') {
      // A load now would be answered by the browser with a page of its own. The page makes none: it stays as a page does at
      // a second loss, with the words, and loads itself once, its wait after the browser says that the network is back.
      // No wait brings a load where there is no network, so the words are there at once: in the frame after the loss.
      if (need(then?.wordsFrame === NOTICE, `in the frame after the loss the notice is "${then?.wordsFrame ?? ''}": with the network gone the words did not come at once`))
        notes.push(`the words were in the frame after the loss, ${then.words} ms after it by the page's clock`)
      const left = await loadsAgain(from, STAY_MS)
      if (!need(left === null, `with the network gone the page loaded itself ${left} ms after the loss, and stands at ${page.url()}`)) {
        await sleep(1500)
        await shot('3-left', 'the page it left for')
        throw DONE
      }
      const stays = await read(page)
      const stands = await shot('3-stays', 'the state it stays in, network gone')
      need(stays.address === at.address && stays.hash === at.hash, `the address changed from ${at.address}${at.hash} to ${stays.address}${stays.hash}`)
      need(stays.mark === null, `a mark of a load was written though none was made: ${stays.mark}`)
      need(stays.cannot === '1' && stays.notice === NOTICE, `with the network gone the notice is "${stays.notice}"`)
      need(stays.said.length === 1 && stays.said[0] === NOTICE && stays.sameStatus, `the status nodes say ${JSON.stringify(stays.said)}, and the one that was there at the loss ${stays.sameStatus ? 'says it' : 'does not, or was taken out'}`)
      need(!stays.canvasShown, 'the canvas is shown')
      // The still as a page without a network has it: asked for, of the season drawn, and where its file could not be had
      // no img without a picture is in the page and no mark of the browser's stands in the corner of the frame.
      const files = [...new Set(asks.slice(asked))]
      need(files.length > 0 && files.every((f) => f.startsWith(`${wanted}-`)), `the still asked for after the loss is ${files.join(', ') || 'none'}, wanted one of ${wanted}`)
      need(stays.bare.length === 0, `${stays.bare.length} img in the page with no decoded picture (${[...new Set(stays.bare)].join(', ')}): the browser draws its mark of a broken picture there`)
      const spot = await cornerOf(stands.file, phone ? 3 : 1)
      need(spot.corner - spot.ground <= CORNER_MOST, `a mark stands in the corner of the frame: its brightest pixel is ${spot.corner}, the ground's next to it ${spot.ground}`)
      need(stays.calls === 0 && stays.frames === 0 && stays.copies === 0, `${stays.calls} calls reached the card, ${stays.frames} frames were called, ${stays.copies} copies of the canvas were made`)
      const other = lines.filter((_, i) => !refused(i))
      need(other.length === 0, `${other.length} console lines that are not the browser's own for a file it could not fetch: ${[...new Set(other)].slice(0, 4).join(' | ')}`)
      notes.push(`network gone, no context given back: no load in ${STAY_MS / 1000} s, the address ${stays.address}${stays.hash} as it was, no mark of a load; notice "${stays.notice}", said by ${stays.said.length} status node${stays.said.length === 1 ? '' : 's'}; the file of the still (${files.join(', ') || 'none asked for'}) ${stays.stillArrived ? 'was there' : 'could not be fetched'}; img in the page with no decoded picture: ${stays.bare.length}; the brightest pixel in the corner of the frame ${spot.corner}, of the ground next to it ${spot.ground}; ${stays.calls} calls to the card and ${stays.frames} frames of the page since the loss; ${lines.length} console lines, ${lines.length - other.length} of them the browser's own for a file that it could not fetch`)
      // The network is given back: the browser tells the page, the page runs its wait as at a first loss, whole, and
      // then makes its one load. The time is counted from before the browser is told, so the wait cannot read short.
      await page.unroute('**/*')
      const back = Date.now()
      await context.setOffline(false)
      again = await loadsAgain(from, WAIT_MS + LATE_MS + 5000)
      const took = Date.now() - back
      need(again !== null, 'the page did not load itself when the network was back')
      if (again !== null) need(took >= WAIT_MS, `the page loaded itself ${took} ms after the network was given back, before its wait of ${WAIT_MS} ms was over`)
      notes.push(`network given back: loaded again ${again === null ? 'never' : `${took} ms later, after its wait of ${WAIT_MS} ms`}`)
    } else if (id === 'unanswered') {
      // The browser says that it is on a network, and nothing answers. A load now would end on a page of the browser's own.
      // Right before its load the page asks for its own address, is given no answer and makes no load: it stays as it does
      // with the network gone, with the words, and asks again step by step.
      const left = await loadsAgain(from, STAY_MS)
      const mine = own.length - owned
      if (!need(left === null, `with every request refused the page loaded itself ${left} ms after the loss, and stands at ${page.url()}`)) {
        await sleep(1500)
        await shot('3-left', 'the page it left for')
        throw DONE
      }
      const stays = await read(page)
      const stands = await shot('3-stays', 'the state it stays in, nothing answers')
      need(stays.address === at.address && stays.hash === at.hash, `the address changed from ${at.address}${at.hash} to ${stays.address}${stays.hash}`)
      need(stays.mark === null, `a mark of a load was written though none was made: ${stays.mark}`)
      need(stays.cannot === '1' && stays.notice === NOTICE, `with nothing answering the notice is "${stays.notice}"`)
      need(stays.said.length === 1 && stays.said[0] === NOTICE && stays.sameStatus, `the status nodes say ${JSON.stringify(stays.said)}, and the one that was there at the loss ${stays.sameStatus ? 'says it' : 'does not, or was taken out'}`)
      need(!stays.canvasShown, 'the canvas is shown')
      // The page asked for its own address at the end of its wait, and at most once more, a step later: never in a row.
      need(mine >= 1 && mine <= 2, `in ${STAY_MS / 1000} s the page asked for its own address ${mine} times, wanted once at the end of its wait and at most once more a step later`)
      need(stays.words !== null && stays.words >= WAIT_MS - 50, `the words came ${stays.words ?? 'never'} ms after the loss by the page's clock: before the wait of ${WAIT_MS} ms and the request were over, or never`)
      // The still as a page that is answered by nothing has it: asked for, of the season drawn, and where its file could not
      // be had no img without a picture is in the page and no mark of the browser's stands in the corner of the frame.
      const files = [...new Set(asks.slice(asked))]
      need(files.length > 0 && files.every((f) => f.startsWith(`${wanted}-`)), `the still asked for after the loss is ${files.join(', ') || 'none'}, wanted one of ${wanted}`)
      need(stays.bare.length === 0, `${stays.bare.length} img in the page with no decoded picture (${[...new Set(stays.bare)].join(', ')}): the browser draws its mark of a broken picture there`)
      const spot = await cornerOf(stands.file, phone ? 3 : 1)
      need(spot.corner - spot.ground <= CORNER_MOST, `a mark stands in the corner of the frame: its brightest pixel is ${spot.corner}, the ground's next to it ${spot.ground}`)
      need(stays.calls === 0 && stays.frames === 0 && stays.copies === 0, `${stays.calls} calls reached the card, ${stays.frames} frames were called, ${stays.copies} copies of the canvas were made`)
      const other = lines.filter((_, i) => !refused(i))
      need(other.length === 0, `${other.length} console lines that are not the browser's own for a file it could not fetch: ${[...new Set(other)].slice(0, 4).join(' | ')}`)
      notes.push(`nothing answers, no context given back: the page asked for its own address ${mine} time${mine === 1 ? '' : 's'} and made no load in ${STAY_MS / 1000} s, the address ${stays.address}${stays.hash} as it was, no mark of a load; the words came ${stays.words} ms after the loss by the page's clock; notice "${stays.notice}", said by ${stays.said.length} status node${stays.said.length === 1 ? '' : 's'}; the file of the still (${files.join(', ') || 'none asked for'}) ${stays.stillArrived ? 'was there' : 'could not be fetched'}; img in the page with no decoded picture: ${stays.bare.length}; the brightest pixel in the corner of the frame ${spot.corner}, of the ground next to it ${spot.ground}; ${stays.calls} calls to the card and ${stays.frames} frames of the page since the loss; ${lines.length} console lines, ${lines.length - other.length} of them the browser's own for a file that it could not fetch`)
      // Requests are let through: at its next step the page asks again, is answered, and makes its one load.
      await page.unroute('**/*')
      const back = Date.now()
      again = await loadsAgain(from, ANSWERED_MS)
      need(again !== null, `the page did not load itself in ${ANSWERED_MS / 1000} s after requests were let through`)
      notes.push(`requests let through: loaded again ${again === null ? 'never' : `${Date.now() - back} ms later`}, after ${own.length - owned} requests of its own address since the loss`)
    } else if (id === 'none') {
      again = await loadsAgain(from, WAIT_MS + LATE_MS + 12000)
      need(again !== null, 'with no context given back the page never loaded again')
      notes.push(`no context given back: the tool saw the load ${again === null ? 'never' : `${Date.now() - t0} ms after it took the context`}`)
    } else {
      if (id === 'reduced') await page.emulateMedia({ reducedMotion: 'reduce' })
      if (id === 'menu') {
        // Every way in, at once after the loss: the menu key, a click and a touch on the page, a season mark, the arrow keys.
        await page.keyboard.press('m')
        await page.mouse.click(fmt.width / 2, fmt.height * 0.4)
        if (phone) await page.touchscreen.tap(fmt.width / 2, fmt.height * 0.3)
        const other = then?.boxes.find((b) => b.season !== wanted)
        if (other) await page.mouse.click(other.x + other.w / 2, other.y + other.h / 2)
        await page.keyboard.press('ArrowRight')
        await page.keyboard.press('Enter')
        await sleep(200)
        const done = await read(page).catch(() => null)
        if (done) {
          need(!done.menu, 'the menu key opened the menu after the loss')
          need(done.asked === 0, `the motion permission was asked for ${done.asked} times after the loss`)
          need(done.lit === wanted && done.target === '', `after the presses ${done.lit || 'no'} mark is lit and ${done.target || 'none'} shows where a change goes`)
          need(done.pressed === 0, `${done.pressed} controls show a press`)
          need(done.calls === 0 && done.frames === 0 && done.copies === 0, `after the presses ${done.calls} calls reached the card, ${done.frames} frames were called, ${done.copies} copies of the canvas were made`)
          notes.push(`after the loss: menu key, click${phone ? ', touch' : ''}, a season mark, arrow and Enter: menu ${done.menu ? 'open' : 'shut'}, the motion permission asked for ${done.asked} times, ${done.pressed} controls show a press`)
        }
      }
      await sleep(1200)
      const later = await shot('3-still', 'a moment later')
      const still = await read(page).catch(() => null)
      if (still) {
        need(still.stillArrived, 'the still had not arrived 1.2 s after the loss')
        need(still.calls === 0, `${still.calls} calls reached the card in the 1.2 s after the loss`)
        need(still.frames === 0, `${still.frames} frames of the page were called in the 1.2 s after the loss`)
        need(still.copies === 0, `${still.copies} copies of the lost canvas were made in the 1.2 s after the loss`)
        notes.push(`1.2 s after the loss: ${still.calls} calls to the card, ${still.frames} frames of the page (${still.loops} before the loss), ${still.turns} turns handed before it, ${still.copies} copies of the canvas`)
      }
      need(later.mean > before.mean * 0.6, 'the picture a moment after the loss is darker than a whole one')
      // A press on the globe, on the Shake control and on the space bar while the context is gone.
      if (!loop) {
        await page.mouse.click(fmt.width / 2, fmt.height * 0.4)
        const box = await page.locator('[data-control="shake"]').first().boundingBox().catch(() => null)
        if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
        await page.keyboard.press('Space')
        await sleep(300)
        const pressed = await read(page).catch(() => null)
        if (pressed) need(pressed.calls === 0 && pressed.frames === 0 && !pressed.canvasShown, `after three presses ${pressed.calls} calls reached the card and ${pressed.frames} frames were called`)
      }
      // A tool that was slow here says so: the page's wait is the page's, and its length is read from the page's clock below.
      const early = navs.length !== from
      if (early) notes.push('the page loaded by its own wait before the tool gave the context back: the tool was slow')
      await giveBack(page)
      again = early ? 0 : await loadsAgain(from, 5000)
      need(again !== null, 'the page did not load again when the context was given back')
      notes.push(`context given back: loaded again ${again === null ? 'never' : `${again} ms later`}`)
    }

    if (again !== null) {
      const back = await whole(page, loop)
      need(back.ok, `the page that was loaded again did not come whole in ${LIMIT / 1000} s`)
      const now = await read(page)
      const pic = await shot('4-back', 'the page loaded again')
      need(new URLSearchParams(now.address).get('season') === wanted, `it was loaded again at ${now.address}, wanted season ${wanted}`)
      need((quality ?? '') === (new URLSearchParams(now.address).get('quality') ?? ''), `the address lost its quality: ${now.address}`)
      if (loop) need(new URLSearchParams(now.address).get('mode') === 'loop', `the address lost its mode: ${now.address}`)
      if (id === 'fragment') need(now.hash === '#review', `the address lost its fragment: ${now.address}${now.hash}`)
      need(now.canvasShown && !now.cannot && !now.lost, 'the page that was loaded again does not draw')
      // The load brings the season of the still: read from its picture.
      const came = await seasonOf(pic.file, refs)
      if (!loop) need(came.season === wanted, `the page that was loaded again shows ${came.season} (${came.text}), the still was of ${wanted}`)
      need(now.callsBeforeLoad === '0', `${now.callsBeforeLoad ?? 'an unknown number of'} calls reached the card between the loss and the load`)
      need(now.framesBeforeLoad === 0, `${now.framesBeforeLoad ?? 'an unknown number of'} frames of the page were called between the loss and the load`)
      need(now.copiesBeforeLoad === 0, `${now.copiesBeforeLoad ?? 'an unknown number of'} copies of the lost canvas were made between the loss and the load`)
      // By the page's own clock: how long it stayed after the loss, and the longest its thread stood in that time.
      if (id === 'none') need(now.stayed !== null && now.stayed >= WAIT_MS - 50 && now.stayed <= WAIT_MS + LATE_MS, `with no context given back the page stayed ${now.stayed} ms after the loss, wanted ${WAIT_MS} ms`)
      notes.push(`by the page's clock: taking the context held the thread ${now.taking} ms, the browser told the page ${now.told} ms later, the page stayed ${now.stayed} ms from then, its thread stood ${now.stood} ms at most, the file of the still was whole ${now.sharp < 0 ? 'never' : `${now.sharp} ms after the page was told`}; from the loss to the load ${now.callsBeforeLoad} calls to the card, ${now.framesBeforeLoad} frames of the page, ${now.copiesBeforeLoad} copies of the canvas`)
      if (!cut) need(now.sharp >= 0, 'the file of the still was never whole between the loss and the load')
      need(navs.length === from + 1, `the page loaded ${navs.length - from} times`)
      // The mark the page wrote for its own load, and how old it was when the tool read it.
      need(now.mark !== null && now.mark !== 'unreadable' && Number(now.mark) <= now.clock, `the mark of the load reads ${now.mark}`)
      notes.push(`back whole ${back.seconds.toFixed(1)} s after its load, at ${now.address}${now.hash}, showing ${came.season}; the mark of that load was ${now.clock - Number(now.mark)} ms old when read`)
      if (id === 'second') {
        const second = navs.length
        const t1 = Date.now()
        await lose(page)
        await shot('5-lost-again', 'after the second loss')
        const none = await loadsAgain(second, WAIT_MS + LATE_MS + 3000)
        need(none === null, 'the page loaded again after a second loss')
        const stays = await read(page)
        await shot('6-stays', 'the state it stays in')
        need(stays.cannot === '1' && stays.notice === NOTICE, `the notice is "${stays.notice}"`)
        // The words are said by the status node that was in the page already, and by no second one.
        need(stays.said.length === 1 && stays.said[0] === NOTICE && stays.sameStatus, `the status nodes say ${JSON.stringify(stays.said)}, and the one that was there at the loss ${stays.sameStatus ? 'says it' : 'does not, or was taken out'}`)
        need(!stays.canvasShown && stays.stillFiles.length > 0 && stays.stillFiles.every((f) => f.startsWith(`${wanted}-`)) && stays.stillArrived, 'the page does not stay on its still')
        need(stays.calls === 0, `${stays.calls} calls reached the card after the second loss`)
        need(stays.frames === 0, `${stays.frames} frames of the page were called after the second loss`)
        notes.push(`second loss ${((t1 - t0) / 1000).toFixed(1)} s after the first: no load in ${(WAIT_MS + LATE_MS + 3000) / 1000} s, notice "${stays.notice}"`)
      }
    } else {
      await sleep(3000)
      const stays = await read(page).catch(() => null)
      await shot('4-not-back', 'the page that did not come back')
      if (stays) notes.push(`not back: canvas ${stays.canvasShown ? 'shown' : 'hidden'}, ${stays.calls} calls reached the card since the loss, ${stays.frames} frames of the page, notice "${stays.notice}", the mark ${stays.mark === null ? 'not written' : 'written'}`)
    }
  } catch (e) {
    if (e !== DONE) fails.push(`the tool stopped: ${String(e.message ?? e).split('\n')[0]}`)
  }
  // With the network gone the browser writes a line of its own for each file that it cannot fetch: not the page's.
  const counted = cut ? lines.filter((_, i) => !refused(i)) : lines
  need(counted.length === 0, `${counted.length} lines in the console`)
  notes.push(`loads: ${navs.map((n) => `${(n.ms / 1000).toFixed(1)} s ${n.address}`).join('; ')}`)
  extra = { ...extra, loads: navs }
  await context.close()

  const tiles = []
  const high = 360
  for (const s of shots) {
    const w = Math.round((s.width / s.height) * high)
    tiles.push({ input: await sharp(s.file).resize(w, high).png().toBuffer(), w, label: s.label })
  }
  const sheet = path.join(dir, `${tag}-sheet.png`)
  if (tiles.length) {
    const width = tiles.reduce((a, t) => a + t.w + 8, 8)
    let left = 8
    const parts = []
    for (const t of tiles) {
      const text = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${t.w}" height="22"><text x="0" y="16" font-family="sans-serif" font-size="14" fill="#e8e8e8">${t.label}</text></svg>`)
      parts.push({ input: t.input, left, top: 30 }, { input: text, left, top: 4 })
      left += t.w + 8
    }
    await sharp({ create: { width, height: high + 38, channels: 3, background: '#202226' } }).composite(parts).png().toFile(sheet)
  }
  const result = { case: id, size, ok: fails.length === 0, messages: counted.length, lines, fails, notes, ...extra, pictures: shots.map((s) => ({ file: path.relative(rel(), s.file), label: s.label, mean: Number(s.mean.toFixed(2)), dark: Number(s.dark.toFixed(4)) })), sheet: path.relative(rel(), sheet) }
  results.push(result)
  say(`${fails.length ? 'FAIL' : 'PASS'} ${tag}: console ${counted.length}; ${notes.join('; ')}`)
  for (const f of fails) say(`      not as wanted: ${f}`)
  for (const l of [...new Set(lines)].slice(0, 12)) say(`      console (${lines.filter((x) => x === l).length} times): ${l.slice(0, 220)}`)
}

const version = browser.version()
say(`lost context, ${name}: ${path.relative(rel(), dist) || dist} (${fs.existsSync(path.join(dist, 'build.json')) ? fs.readFileSync(path.join(dist, 'build.json'), 'utf8').trim() : 'no build.json'}), ${local ? 'the installed Chrome' : 'the pinned browser'} ${version}, season ${season}`)
for (const size of sizes) for (const id of cases) await run(id, size)
await browser.close()
await server.close()
const failed = results.filter((r) => !r.ok)
say(`${results.length - failed.length} of ${results.length} cases as wanted; console lines in all: ${results.reduce((a, r) => a + r.messages, 0)}`)
fs.writeFileSync(path.join(dir, 'lines.txt'), `${out.join('\n')}\n`)
writeJson(path.join(dir, 'result.json'), { name, dist, browser: version, local, season, results })
process.exit(failed.length ? 1 : 0)
