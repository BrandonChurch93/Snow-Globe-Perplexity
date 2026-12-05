// What the page promises a visitor, checked in a real browser on the built page: one row a promise.
//   npm run promises                    every row, on dist/ (npm run build first)
//   npm run promises -- --only M1       the rows of one item (M1 to M9; more than one with commas)
//   npm run promises -- --row M4.2,M4.6 single rows of an item, where the item takes them (M3, M4, M5, M8, M9)
//   npm run promises -- --dist DIR      another built folder
// Every row says what was expected and what was seen. The table is printed and written to out/work/promises/table.txt,
// what was read for it to out/work/promises/rows.json. The tool ends with 1 if a row is not as expected.
//
// The browser is the pinned one of the other tools (tools/lib/browser.mjs), with its software renderer. Its mouse, wheel,
// keys and fingers are the browser's own input (not events made by a script); where an event is made by the tool the
// row says so. The page is read through what it draws with: the camera it hands to WebGL (the uniform `viewMatrix`), and
// on a page asked for no diagnostic view (`?diag=none`) the visitor's turn and the engine of the liquid, which such a
// page hands to a tool (src/app/app.ts `liveLook`, src/main.ts `liveSim`). That query changes nothing else of the page.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { findBrowser, launch, outWork, softwareRenderer } from './lib/browser.mjs'
import { rel } from './lib/paths.mjs'
import { serve } from './lib/server.mjs'

const argv = process.argv.slice(2)
const args = {}
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) args[argv[i].slice(2)] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true
const dist = path.resolve(String(args.dist ?? rel('dist')))
const only = args.only ? String(args.only).toUpperCase().split(',') : null
const onlyRows = args.row ? String(args.row).toUpperCase().split(',') : null
const out = args.out ? path.resolve(String(args.out)) : outWork('promises')
fs.mkdirSync(out, { recursive: true })
const SIZE = { width: 960, height: 540 }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const stamp = () => new Date().toISOString().slice(11, 19)
const say = (...a) => console.log(stamp(), ...a)
const deg = (v, n = 4) => (v === null || v === undefined || Number.isNaN(v) ? 'none' : Number(v).toFixed(n))

/** The rows, in the order they were made. */
const rows = []
const row = (item, id, promise, expected, seen, ok, read = null) => {
  rows.push({ item, id, promise, expected, seen, ok, read })
  say(`${id} ${ok === null ? 'UNKNOWN' : ok ? 'AS EXPECTED' : 'NOT AS EXPECTED'}: ${promise} | expected: ${expected} | seen: ${seen}`)
}

/** Put into every document before its own scripts: what the page draws with, and what its engine is told. */
function hooks() {
  if (window.__p) return
  const P = (window.__p = { view: null, views: 0, stirs: 0, told: {}, errors: [], heard: {} })
  // What the browser hands the page of a visitor's doing, heard at the window before any script of the page hears it.
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown', 'devicemotion']) {
    window.addEventListener(type, (e) => void (P.heard[e.pointerType ? `${type} ${e.pointerType}` : type] = (P.heard[e.pointerType ? `${type} ${e.pointerType}` : type] || 0) + 1), true)
  }
  const tagged = new WeakSet()
  for (const G of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
    if (!G) continue
    const locate = G.prototype.getUniformLocation
    G.prototype.getUniformLocation = function (program, name) {
      const loc = locate.call(this, program, name)
      if (loc && name === 'viewMatrix') tagged.add(loc)
      return loc
    }
    const hand = G.prototype.uniformMatrix4fv
    G.prototype.uniformMatrix4fv = function (loc, transpose, data, ...rest) {
      if (loc && tagged.has(loc) && data && data.length >= 16) {
        const o = rest.length ? rest[0] | 0 : 0
        const m = Array.prototype.slice.call(data, o, o + 16)
        // A pass that draws with no camera hands over the plain matrix: that is not the view.
        const plain = m[0] === 1 && m[5] === 1 && m[10] === 1 && m[12] === 0 && m[13] === 0 && m[14] === 0
        if (!plain) {
          P.views++
          P.view = m
        }
      }
      return hand.call(this, loc, transpose, data, ...rest)
    }
  }
  // What the engine of the liquid is told on its worker, by kind. The steps of time are not counted.
  if (window.Worker) {
    const post = Worker.prototype.postMessage
    Worker.prototype.postMessage = function (m, ...rest) {
      if (m && typeof m.type === 'string' && m.type !== 'advance') P.told[m.type] = (P.told[m.type] || 0) + 1
      return post.call(this, m, ...rest)
    }
  }
  // The engine itself, on a page that hands it to a tool: every stir it is given is counted, on the worker or not.
  let sim
  Object.defineProperty(window, 'liveSim', {
    configurable: true,
    get: () => sim,
    set: (v) => {
      sim = v
      if (v && typeof v.stir === 'function') {
        const stir = v.stir.bind(v)
        v.stir = (...a) => {
          P.stirs++
          return stir(...a)
        }
      }
    },
  })
  window.addEventListener('error', (e) => P.errors.push(String(e.message || (e.target && (e.target.src || e.target.href)) || 'error')), true)
  window.addEventListener('unhandledrejection', (e) => P.errors.push('unhandled: ' + String(e.reason && e.reason.message ? e.reason.message : e.reason)))
}

/**
 * THE NOTICE of a page that stays on its still (src/ui/cannot.ts, and the first script of index.html where the page's
 * own script never came). Its look is one sheet and its nodes carry that sheet's names (SAYS in src/loader/look.ts);
 * the line for a globe that stopped holds one button beside its words. The tool reads the names and the button's word
 * from the source and spells none of them. What a line SAYS, here, is its text without the words of its buttons: the
 * words are held against src/copy.ts, and a button is read on its own.
 */
const SAYS = Object.fromEntries([...(/export const SAYS = \{([^}]*)\}/.exec(fs.readFileSync(rel('src', 'loader', 'look.ts'), 'utf8'))?.[1] ?? '').matchAll(/(\w+): '([^']*)'/g)].map((m) => [m[1], m[2]]))
const AGAIN = /reload: '([^']+)'/.exec(fs.readFileSync(rel('src', 'copy.ts'), 'utf8'))?.[1] ?? ''
if (!SAYS.line || !SAYS.words || !SAYS.wait || !SAYS.again || !AGAIN) throw new Error('the names of the notice (SAYS in src/loader/look.ts) or the word of its button (reload in src/copy.ts) are not where the tool reads them')

/** What the page shows and holds at this moment. */
const read = (page) =>
  page.evaluate(() => {
    const P = window.__p
    const pre = document.getElementById('pre')
    const doc = document.documentElement
    const look = window.liveLook
    const sim = window.liveSim
    const m = P.view
    const ui = document.getElementById('ui')
    const told = (e) => {
      const c = e.cloneNode(true)
      for (const b of c.querySelectorAll('button')) b.remove()
      return c.textContent.trim()
    }
    const words = ui ? [...ui.querySelectorAll('[role="status"], [role="alert"], p')].map(told).filter(Boolean) : []
    return {
      pre: pre ? (pre.hidden ? 'hidden' : pre.dataset.pre === 'out' ? 'going' : pre.dataset.pre === 'held' ? 'held' : 'up') : 'gone',
      at: pre ? (pre.dataset.at ?? '') : '',
      number: document.getElementById('pre-n')?.textContent ?? '',
      again: pre ? (pre.dataset.again ?? null) : null,
      first: doc.dataset.firstPicture ?? '',
      cannot: doc.dataset.cannot ?? null,
      live: !!document.querySelector('canvas[data-live]'),
      look: look ? { yaw: look.yaw, pitch: look.pitch, held: look.held } : null,
      view: m ? { yaw: (Math.atan2(m[2], m[10]) * 180) / Math.PI, pitch: (Math.asin(Math.max(-1, Math.min(1, m[6]))) * 180) / Math.PI, m } : null,
      views: P.views,
      stirs: P.stirs,
      told: { ...P.told },
      heard: { ...P.heard },
      season: sim ? sim.season : null,
      words,
      errors: [...P.errors],
      name: window.name,
    }
  })

/** Requests of one kind are kept waiting until they are let go. */
const holdBack = async (page, pattern) => {
  let letGo = () => undefined
  const gate = new Promise((r) => (letGo = r))
  let asked = 0
  await page.route(pattern, async (route) => {
    asked++
    await gate
    await route.continue().catch(() => undefined)
  })
  return { release: () => letGo(), asked: () => asked }
}

const until = async (what, test, ms = 240000, step = 100) => {
  const end = Date.now() + ms
  for (;;) {
    const v = await test()
    if (v) return v
    if (Date.now() > end) throw new Error(`waited ${ms} ms for ${what}`)
    await sleep(step)
  }
}

const middle = (page) =>
  page.evaluate(() => {
    const r = document.querySelector('canvas').getBoundingClientRect()
    return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]
  })

/** A press at the middle of the canvas and a drag from there, with the browser's own mouse. */
const press = async (page, dx, dy, { lift = true, steps = 12 } = {}) => {
  const [x, y] = await middle(page)
  await page.mouse.move(x, y)
  await page.mouse.down()
  for (let i = 1; i <= steps; i++) {
    await page.mouse.move(x + (dx * i) / steps, y + (dy * i) / steps)
    await sleep(16)
  }
  if (lift) await page.mouse.up()
  return [x + dx, y + dy]
}

/** Two fingers that come down on the canvas and move apart, with the browser's own touch input. */
const twoFingers = async (cdp, x, y) => {
  const at = (d) => [
    { x: x - d, y, id: 1 },
    { x: x + d, y, id: 2 },
  ]
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(60) })
  for (const d of [80, 100, 120, 140, 160]) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(d) })
    await sleep(16)
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
}

/** Everything a visitor can do to the globe, once: a drag, the wheel, the keys, two fingers, a shake of the device. */
const everyWayIn = async (page, cdp) => {
  const [x, y] = await middle(page)
  await press(page, 300, 40)
  await page.mouse.move(x, y)
  for (let i = 0; i < 3; i++) await page.mouse.wheel(0, -120)
  await page.keyboard.press('Shift+Equal')
  await page.keyboard.press('Space')
  await twoFingers(cdp, x, y)
  // No browser on a desk has a sensor of motion: the three events are made by the tool, as a shaken phone sends them.
  await page.evaluate(async () => {
    for (let i = 0; i < 3; i++) {
      window.dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x: 40, y: 0, z: 0 }, accelerationIncludingGravity: { x: 40, y: 0, z: 9.81 }, interval: 16 }))
      await new Promise((r) => setTimeout(r, 120))
    }
  })
  await sleep(300)
}

const told = (t) => Object.keys(t).sort().map((k) => `${k} ${t[k]}`).join(', ') || 'nothing'
/** What was counted between two readings. */
const less = (after, before) => Object.fromEntries(Object.keys(after).map((k) => [k, after[k] - (before[k] ?? 0)]).filter(([, n]) => n > 0))
const poseOf = (s) => `turn ${s.look ? deg(s.look.yaw) + ' ' + deg(s.look.pitch) : 'none'}, view ${s.view ? deg(s.view.yaw) + ' ' + deg(s.view.pitch) : 'none'}`
const apart = (a, b) => (a && b ? Math.max(...a.map((v, i) => Math.abs(v - b[i]))) : NaN)

/**
 * M1. A press behind the loader. One load that nobody touches and one in which every way in is used at three moments of
 * the load and a press is held across the moment the loader goes. Both loads are held at the same three places, by the
 * same files kept waiting, so that they differ in the visitor alone.
 */
async function m1(browser, url) {
  const load = async (touch) => {
    const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, hasTouch: true })
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await page.addInitScript(hooks)
    const first = await holdBack(page, '**/assets/index.json')
    const season = await holdBack(page, '**/assets/winter/**')
    const rest = await holdBack(page, '**/assets/fall/**')
    const seen = []
    const moment = async (name, wait) => {
      await until(name, wait)
      await sleep(400)
      const before = await read(page)
      if (touch) await everyWayIn(page, cdp)
      else await sleep(1500)
      const after = await read(page)
      seen.push({ name, before, after })
      say(`  ${touch ? 'touched' : 'untouched'}, ${name}: loader ${after.pre} at ${after.at || 'its start'} number ${after.number}, first picture ${after.first || 'no'}, ${poseOf(after)}, stirs ${after.stirs}, season ${after.season}, handed ${told(less(after.heard, before.heard))}`)
    }
    await page.goto(url + '?diag=none', { waitUntil: 'commit' })
    await moment('nothing of the globe is loaded yet', () => first.asked() > 0)
    first.release()
    await moment('the files of the first season are on their way', () => season.asked() > 0)
    season.release()
    await moment('the first live picture is in under the loader', async () => (await read(page)).first === '1' && rest.asked() > 0)
    // The press that is held across: it begins here, behind the loader, and is lifted when the loader has gone.
    let held = null
    const [x, y] = await middle(page)
    if (touch) {
      await page.mouse.move(x, y)
      await page.mouse.down()
    }
    rest.release()
    let dx = 0
    let goneAt = 0
    await until('the loader to go', async () => {
      if (touch) await page.mouse.move(x + (dx = Math.min(260, dx + 6)), y + dx / 8)
      const s = await read(page)
      if (s.pre === 'gone' && !goneAt) goneAt = Date.now()
      return goneAt && Date.now() - goneAt > 1500
    })
    held = await read(page)
    held.moved = dx
    held.handed = less(held.heard, seen[seen.length - 1].after.heard)
    say(`  ${touch ? 'touched, the press held across' : 'untouched'}: loader ${held.pre}, moved ${dx} px, ${poseOf(held)}, stirs ${held.stirs}, season ${held.season}, handed ${told(held.handed)}`)
    if (touch) await page.mouse.up()
    await sleep(1000)
    const end = await read(page)
    // The page is the visitor's now: the same drag turns the view. Without this row nothing above would be shown to work.
    await press(page, 200, 0)
    await sleep(600)
    const turned = await read(page)
    await context.close()
    return { seen, held, end, turned }
  }
  const quiet = await load(false)
  const loud = await load(true)
  const rest = quiet.end
  const expected = `${poseOf(rest)}, stirs ${rest.stirs}, season ${rest.season}, engine told ${told(rest.told)}`
  for (const m of loud.seen) {
    const s = m.after
    const handed = less(s.heard, m.before.heard)
    // The browser did hand the page all of it: a press, moves, the wheel, two keys, two fingers, three motions.
    const whole = handed['pointerdown mouse'] >= 1 && handed['pointermove mouse'] >= 1 && handed.wheel >= 3 && handed.keydown >= 2 && handed['pointerdown touch'] >= 2 && handed.devicemotion >= 3
    const still = (!s.look || (s.look.yaw === 0 && s.look.pitch === 0 && !s.look.held)) && s.stirs === 0 && (s.season === null || s.season === rest.season) && s.pre === 'up'
    row('M1', `M1.${loud.seen.indexOf(m) + 1}`, `every way in, used while ${m.name} (loader at ${s.at || 'its start'}, number ${s.number || 'none'}), changes nothing`, 'the browser hands the page all of it; the loader still up; no turn, no stir, the season as it was', `handed ${told(handed)}; loader ${s.pre}; ${poseOf(s)}, stirs ${s.stirs}, season ${s.season ?? 'not yet'}`, whole && still, m)
  }
  const h = loud.held
  row('M1', 'M1.4', 'a press that began behind the loader and is held while the loader goes moves nothing until it is lifted', `the press and its moves handed to the page; loader gone; ${poseOf(quiet.held)}, stirs ${quiet.held.stirs}`, `handed ${told(h.handed)} over ${h.moved} px; loader ${h.pre}; ${poseOf(h)}, held ${h.look ? h.look.held : 'none'}, stirs ${h.stirs}`, h.handed['pointerdown mouse'] >= 1 && h.handed['pointermove mouse'] >= 10 && h.pre === 'gone' && !!h.look && h.look.yaw === quiet.held.look.yaw && h.look.pitch === quiet.held.look.pitch && !h.look.held && h.stirs === 0, h)
  const e = loud.end
  const gap = apart(e.view ? e.view.m : null, rest.view ? rest.view.m : null)
  row('M1', 'M1.5', 'the first live picture after all of that is the picture of a load nobody touched: the pose and the liquid', expected, `${poseOf(e)}, stirs ${e.stirs}, season ${e.season}, engine told ${told(e.told)}; largest difference of the two cameras ${gap.toExponential(2)}`, !!e.look && e.look.yaw === rest.look.yaw && e.look.pitch === rest.look.pitch && e.stirs === rest.stirs && e.season === rest.season && told(e.told) === told(rest.told) && gap <= 1e-6, { touched: e, untouched: rest })
  const t = loud.turned
  row('M1', 'M1.6', 'control: once the loader has gone the same drag turns the view', 'a turn of more than 5 degrees', `${poseOf(t)}, stirs ${t.stirs}`, !!t.look && Math.abs(t.look.yaw - e.look.yaw) > 5, t)
}

/** How far the camera stands from the middle of the scene, out of the view it hands to WebGL. */
const standsOff = (s) => (s.view ? Math.hypot(s.view.m[12], s.view.m[13], s.view.m[14]) : NaN)

/**
 * M2. Two fingers after a lost capture. A finger comes down on the canvas, moves by 2 px and lifts; then one finger alone
 * drags 240 px to the right, away from where the first was. In one load that is all (the control). In two more the tool takes the first finger away to
 * the body while it is down (`setPointerCapture`, a call any script of a page may make): once after the browser has
 * given the capture to the canvas, so that the canvas is told of the loss and never of the lifting, and once before,
 * so that the canvas is told of nothing more. The finger that then drags alone must do what it does in the control:
 * turn the view, and bring the camera no nearer.
 */
async function m2(browser, url) {
  const load = async (how) => {
    const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, hasTouch: true })
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await page.addInitScript(hooks)
    await page.goto(url + '?diag=none', { waitUntil: 'commit' })
    await until('the loader to go', async () => {
      const s = await read(page)
      return s.pre === 'gone' && s.live
    }, 240000, 500)
    await sleep(1500)
    const [x, y] = await middle(page)
    const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    // What the canvas, and the body itself, are told of fingers from here on.
    await page.evaluate(() => {
      const P = window.__p
      P.canvas = []
      P.body = []
      const canvas = document.querySelector('canvas')
      for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'gotpointercapture', 'lostpointercapture']) {
        canvas.addEventListener(type, (e) => P.canvas.push(`${type} ${e.pointerId}`))
        document.body.addEventListener(type, (e) => e.target === document.body && P.body.push(`${type} ${e.pointerId}`))
      }
    })
    const take = (really) =>
      page.evaluate((really) => {
        const P = window.__p
        const down = P.canvas.filter((l) => l.startsWith('pointerdown ')).pop()
        if (!down) return { id: null, said: 'the canvas heard no finger' }
        const id = Number(down.split(' ')[1])
        if (!really) return { id, said: 'left alone' }
        try {
          document.body.setPointerCapture(id)
          return { id, said: document.body.hasPointerCapture(id) ? 'asked for by the body' : 'not given to the body' }
        } catch (e) {
          return { id, said: 'refused: ' + e.message }
        }
      }, really)
    const start = await read(page)
    await touch('touchStart', [{ x: x - 150, y, id: 0 }])
    await sleep(60)
    let took = await take(how === 'before')
    await touch('touchMove', [{ x: x - 150, y: y + 2, id: 0 }])
    await sleep(60)
    if (how === 'after') took = await take(true)
    const down = await read(page)
    await touch('touchEnd', [])
    await sleep(400)
    const heard = await page.evaluate(() => ({ canvas: window.__p.canvas.slice(), body: window.__p.body.slice() }))
    // The finger that drags alone: away from where the first finger was, so that two fingers would come nearer.
    await touch('touchStart', [{ x: x - 100, y, id: 1 }])
    for (let i = 1; i <= 12; i++) {
      await touch('touchMove', [{ x: x - 100 + 20 * i, y, id: 1 }])
      await sleep(16)
    }
    await sleep(100)
    const held = await read(page)
    await touch('touchEnd', [])
    await sleep(1500)
    const end = await read(page)
    say(`  ${how === 'none' ? 'control' : 'capture taken away ' + how + ' the canvas was given it'}: first finger ${took.id} ${took.said}; canvas told ${heard.canvas.join(', ') || 'nothing'}; body told ${heard.body.join(', ') || 'nothing'}; the finger alone: held ${held.look?.held}, ${poseOf(held)}, camera at ${deg(standsOff(start), 6)} before and ${deg(standsOff(end), 6)} after`)
    await context.close()
    return { took, heard, start, down, held, end }
  }
  const plain = await load('none')
  const turn = (r) => `held ${r.held.look ? r.held.look.held : 'none'}, ${poseOf(r.held)}`
  const off = (r) => `camera at ${deg(standsOff(r.start), 6)} before, ${deg(standsOff(r.end), 6)} after`
  const asControl = (r) => !!r.held.look && !!plain.held.look && r.held.look.held === plain.held.look.held && Math.abs(r.held.look.yaw - plain.held.look.yaw) < 0.01 && Math.abs(r.held.look.pitch - plain.held.look.pitch) < 0.5 && Math.abs(plain.held.look.yaw) > 5
  // The camera's distance is read 1.5 s after the lifting, and it moves by some thousandths with the tilt that the
  // first finger's 2 px left: within NEAR of the control's is no zoom. Two fingers that part by 240 px bring it nearer
  // by far more (the run on a build without the mend says by how much).
  const NEAR = 0.05
  const noNearer = (r) => Math.abs(standsOff(r.end) - standsOff(plain.end)) < NEAR && Math.abs(standsOff(r.start) - standsOff(plain.start)) < NEAR
  const told = (r) => `finger ${r.took.id} ${r.took.said}; canvas told ${r.heard.canvas.join(', ') || 'nothing'}; body told ${r.heard.body.join(', ') || 'nothing'}`
  // After the browser has given the capture to the canvas: the case a reader found.
  const late = await load('after')
  const id = late.took.id
  const c = late.heard.canvas
  const away = id !== null && c.includes(`gotpointercapture ${id}`) && c.includes(`lostpointercapture ${id}`) && !c.includes(`pointerup ${id}`) && !c.includes(`pointercancel ${id}`)
  row('M2', 'M2.1', 'the browser lets the tool take a finger away from the canvas after the canvas was given its capture: the canvas is told of the loss and never of the lifting', `in the control the canvas is told ${plain.heard.canvas.join(', ')}; here a gotpointercapture and a lostpointercapture of the finger, no pointerup and no pointercancel of it`, told(late), away ? true : null, late.heard)
  row('M2', 'M2.2', 'after a finger whose capture was lost, the next finger alone is one finger: it turns the view as in the control', `${turn(plain)} (a turn of more than 5 degrees)`, turn(late), away ? asControl(late) : null, late.held)
  row('M2', 'M2.3', 'and it brings the camera no nearer: the wheel is asked nothing', `${off(plain)}, within ${NEAR}`, off(late), away ? noNearer(late) : null, { start: standsOff(late.start), end: standsOff(late.end) })
  // Before the browser has given it: the canvas is told nothing more of that finger, and the body is told its lifting.
  const early = await load('before')
  const e = early.heard.canvas
  const silent = early.took.id !== null && e.length === 1 && e[0] === `pointerdown ${early.took.id}` && early.heard.body.includes(`pointerup ${early.took.id}`)
  row('M2', 'M2.4', 'the browser lets the tool take a finger away before the canvas was given its capture: the canvas is told nothing more of it, the body is told its lifting', 'the canvas is told the pointerdown alone; the body is told a pointerup of the finger', told(early), silent ? true : null, early.heard)
  row('M2', 'M2.5', 'after such a finger too the next finger alone is one finger: it turns the view as in the control, and the camera comes no nearer', `${turn(plain)}; ${off(plain)}, within ${NEAR}`, `${turn(early)}; ${off(early)}`, silent ? asControl(early) && noNearer(early) : null, early.held)
}

/** What the browser tells of a page, over every document it loads: the console's errors, what was thrown and not caught, what did not come. */
const listen = (page, url) => {
  const log = { errors: [], uncaught: [], refused: [], answered: [], docs: 0 }
  const file = (u) => {
    try {
      return path.posix.basename(new URL(u).pathname) || '/'
    } catch {
      return String(u)
    }
  }
  page.on('console', (m) => {
    if (m.type() === 'error') log.errors.push(`${m.text()}${m.location()?.url ? ` [${file(m.location().url)}]` : ''}`)
  })
  page.on('pageerror', (e) => log.uncaught.push(String(e && e.message ? e.message : e)))
  page.on('requestfailed', (r) => log.refused.push(`${file(r.url())} ${r.failure()?.errorText ?? ''}`.trim()))
  page.on('response', (r) => {
    if (r.status() >= 400) log.answered.push(`${file(r.url())} ${r.status()}`)
  })
  // A new document of the tab, as the browser's own protocol tells it. The driver's event for it also counts an address
  // or a state that a page writes into its own entry, which is no new document (MEASURED on this browser).
  log.ready = page
    .context()
    .newCDPSession(page)
    .then(async (cdp) => {
      cdp.on('Page.frameNavigated', (e) => {
        if (!e.frame.parentId && e.frame.url.startsWith(url)) log.docs++
      })
      await cdp.send('Page.enable')
    })
  return log
}

/** What a visitor has before him: the loader, the still, the canvas, the words. Nothing of the tool is in such a page. */
const stands = (page) =>
  page.evaluate((names) => {
    const doc = document.documentElement
    const pre = document.getElementById('pre')
    const ui = document.getElementById('ui')
    const first = document.getElementById('first')
    const canvas = document.querySelector('canvas')
    const line = ui ? ui.querySelector('p') : null
    const box = (el) => {
      const r = el.getBoundingClientRect()
      return [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10)
    }
    const told = (e) => {
      const c = e.cloneNode(true)
      for (const b of c.querySelectorAll('button')) b.remove()
      return c.textContent.trim()
    }
    // Where the words stand: the node the sheet names for them, or the line itself where a notice has no such node.
    const spoken = line ? (line.querySelector('.' + names.words) ?? line) : null
    const button = line ? line.querySelector('button') : null
    const looks = (el) => ({ box: box(el), size: getComputedStyle(el).fontSize, ink: getComputedStyle(el).color })
    const pictures = first ? [...first.querySelectorAll('img')].filter((i) => i.complete && i.naturalWidth > 0 && i.getBoundingClientRect().width > 0) : []
    return {
      pre: pre ? (pre.hidden ? 'hidden' : pre.dataset.pre === 'out' ? 'going' : pre.dataset.pre === 'held' ? 'held' : 'up') : 'gone',
      number: document.getElementById('pre-n')?.textContent ?? '',
      again: pre ? (pre.dataset.again ?? null) : null,
      cannot: doc.dataset.cannot ?? null,
      words: line ? told(line) : '',
      said: [...document.querySelectorAll('[role="status"]')].map(told).filter(Boolean),
      buttons: line ? [...line.querySelectorAll('button')].map((b) => b.textContent.trim()) : [],
      line: line
        ? {
            ...looks(spoken),
            opacity: getComputedStyle(line).opacity,
            names: [...line.classList].filter((n) => n !== names.wait).join(' '),
            waits: line.classList.contains(names.wait),
            style: line.getAttribute('style'),
            strip: box(line),
            button: button ? looks(button) : null,
          }
        : null,
      still: { laid: !!window.firstStill, pictures: pictures.length, opacity: first ? getComputedStyle(first).opacity : null },
      canvas: canvas ? { opacity: getComputedStyle(canvas).opacity, live: canvas.hasAttribute('data-live') } : null,
      controls: ui ? [...ui.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') || b.textContent.trim()) : [],
      first: doc.dataset.firstPicture ?? '',
    }
  }, SAYS)

/** How far the picture on the screen is from one flat colour: the spread of its brightness, of 255. A blank page has 0. */
const spreadOf = async (png) => {
  const { data } = await sharp(png).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true })
  let sum = 0
  let squares = 0
  for (const v of data) {
    sum += v
    squares += v * v
  }
  const mean = sum / data.length
  return Math.sqrt(Math.max(0, squares / data.length - mean * mean))
}

/**
 * M4. A script that does not come. One row is one load of the page as a visitor opens it, in which the tool refuses one
 * script, answers for it, or holds it back; all else is the page's own. A load ends in the globe (the loader gone, the
 * live picture in), in the page's words over its still, or in neither within the time the row gives it. The words are
 * read from src/copy.ts. Every row says how many documents the page loaded, what the console carried as an error, and
 * what was thrown and caught by no one. In one row the browser is made to give no WebGL2: a script of the tool before
 * the page's own makes getContext answer null for it and counts how often it was asked.
 */
async function m4(browser, url) {
  const WORDS = /lost: '([^']+)'/.exec(fs.readFileSync(rel('src', 'copy.ts'), 'utf8'))?.[1] ?? ''
  const CANNOT = /cannot: '([^']+)'/.exec(fs.readFileSync(rel('src', 'copy.ts'), 'utf8'))?.[1] ?? ''
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
  const main = /<script type="module"[^>]*\ssrc="[^"]*?(assets\/[^"]+)"/.exec(html)?.[1].split('/').pop()
  const parts = fs.readdirSync(path.join(dist, 'assets')).filter((f) => f.endsWith('.js'))
  const part = (name) => parts.find((f) => f.startsWith(name + '-')) ?? null
  const THROWN = 'thrown by the tool as the script starts'

  const load = async (id, { refuse = null, answer = null, hold = null, max = 300000, noWebgl2 = false } = {}) => {
    const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1 })
    if (noWebgl2)
      await context.addInitScript(() => {
        const real = HTMLCanvasElement.prototype.getContext
        window.webgl2Asked = 0
        HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
          if (kind !== 'webgl2') return real.call(this, kind, ...rest)
          window.webgl2Asked++
          return null
        }
      })
    const page = await context.newPage()
    const log = listen(page, url)
    await log.ready
    const began = Date.now()
    const note = { asked: 0, askedAt: null, letGoAt: null }
    const target = refuse ?? answer?.file ?? hold?.file ?? null
    if (target) {
      await page.route(`**/assets/${target}`, async (route) => {
        note.asked++
        if (note.askedAt === null) note.askedAt = Date.now() - began
        if (refuse) return route.abort('failed')
        if (answer) return route.fulfill({ status: answer.status, contentType: answer.type, body: answer.body })
        // Held back: for a time counted from the first asking, or until the page has begun another document.
        if (hold.ms) await sleep(Math.max(0, note.askedAt + hold.ms - (Date.now() - began)))
        else await until('the page to begin another document', () => log.docs >= hold.docs, max, 200).catch(() => undefined)
        if (note.letGoAt === null) note.letGoAt = Date.now() - began
        await route.continue().catch(() => undefined)
      })
    }
    await page.goto(url, { waitUntil: 'commit' })
    let last = null
    let kind = 'neither'
    let since = Date.now()
    let wordsAt = null
    let secondAt = null
    for (;;) {
      // Between two documents nothing can be read: the reading before it stands.
      const s = await stands(page).catch(() => null)
      if (s) {
        last = s
        const k = s.cannot !== null && s.words ? 'words' : s.pre === 'gone' && s.canvas?.live ? 'globe' : 'neither'
        if (s.words && wordsAt === null) wordsAt = Date.now() - began
        if (k !== kind) {
          kind = k
          since = Date.now()
        }
        if (kind !== 'neither' && s.pre === 'gone' && Date.now() - since >= 3000) break
      }
      if (log.docs >= 2 && secondAt === null) secondAt = Date.now() - began
      if (Date.now() - began > max) break
      await sleep(500)
    }
    const png = await page.screenshot({ path: path.join(out, `${id}.png`) }).catch(() => null)
    const spread = png ? await spreadOf(png) : NaN
    // How often a canvas of the last document was asked for a context for WebGL2, where the tool gives none.
    const asks = noWebgl2 ? await page.evaluate(() => window.webgl2Asked ?? null).catch(() => null) : undefined
    const ms = Date.now() - began
    await context.close()
    return { ...last, kind, ms, wordsAt, secondAt, spread, log, note, target, asks }
  }

  const secs = (ms) => (ms === null || ms === undefined ? 'never' : (ms / 1000).toFixed(1) + ' s')
  const list = (a) => (a.length ? a.map((t) => (t.length > 150 ? t.slice(0, 150) + '...' : t)).join(' | ') : 'none')
  // What the console may carry: the request the tool refused, by the file's name, and nothing else.
  const beyond = (r, allow = () => false) => [...r.log.errors, ...r.log.uncaught].filter((t) => !(r.target && t.includes(r.target)) && !allow(t))
  const seen = (r) =>
    `ended in ${r.kind === 'words' ? 'the words' : r.kind === 'globe' ? 'the globe' : 'neither'} after ${secs(r.ms)}, ${r.log.docs} document${r.log.docs === 1 ? '' : 's'}${r.secondAt !== null ? ` (the second began at ${secs(r.secondAt)})` : ''}; ` +
    `words ${r.words ? `"${r.words}"` : 'none'}${r.words ? ` (said as a status ${r.said.filter((t) => t === r.words).length} time(s), first seen at ${secs(r.wordsAt)})` : r.wordsAt !== null ? ` (words were seen at ${secs(r.wordsAt)} and went)` : ''}; ` +
    `${r.words ? `in their line ${r.buttons.length ? r.buttons.map((b) => `the button "${b}"`).join(' and ') : 'no button'}; ` : ''}` +
    `loader ${r.pre}; still: ${r.still.pictures} picture(s) at opacity ${r.still.opacity}; canvas ${r.canvas ? `opacity ${r.canvas.opacity}${r.canvas.live ? ', live' : ''}` : 'none'}; the screen's brightness spreads by ${deg(r.spread, 1)} of 255; ` +
    `${r.target ? `${r.target} asked ${r.note.asked} time(s)${r.note.letGoAt !== null ? `, first at ${secs(r.note.askedAt)}, let go at ${secs(r.note.letGoAt)}` : ''}; ` : ''}` +
    `${r.asks === undefined ? '' : `a canvas asked for a context for webgl2 ${r.asks === null ? 'an unknown number of' : r.asks} time(s) and given none; the line has the names "${r.line ? r.line.names : ''}"; `}` +
    `console errors: ${list(r.log.errors)}; thrown and not caught: ${list(r.log.uncaught)}`
  const inWords = (r) => r.kind === 'words' && r.words === WORDS && r.said.filter((t) => t === WORDS).length === 1 && r.buttons.length === 1 && r.buttons[0] === AGAIN && r.pre === 'gone' && r.still.pictures > 0 && r.spread > 2
  const inGlobe = (r) => r.kind === 'globe' && !r.words && r.cannot === null && r.wordsAt === null && r.spread > 2
  // The words of a browser that cannot draw: once, alone in their line, which has the one name of the notice and no button.
  const inCannot = (r) => r.kind === 'words' && r.words === CANNOT && r.said.length === 1 && r.said[0] === CANNOT && r.buttons.length === 0 && r.controls.length === 0 && r.line.names === SAYS.line && r.pre === 'gone' && r.still.pictures > 0 && r.spread > 2
  const WANT_WORDS = `the still with the words "${WORDS}" said once and the one button "${AGAIN}" in their line, the loader gone, a picture on the screen; in the console nothing beyond the request that did not come`
  const want = (id) => !onlyRows || onlyRows.includes(id)
  const kept = {}
  const run = async (id, promise, expected, options, ok) => {
    if (!want(id)) return
    const r = (kept[id] = await load(id, options))
    if (r.target && r.note.asked === 0) return row('M4', id, promise, expected, `the page never asked for ${r.target}: ${seen(r)}`, null, r)
    row('M4', id, promise, expected, seen(r), ok(r), r)
  }

  await run('M4.1', 'control: with every script whole the page ends in the globe and says nothing', 'the globe, no words at any time, nothing in the console', {}, (r) => inGlobe(r) && beyond(r).length === 0 && r.log.docs === 1)
  await run('M4.2', `the page's main script (${main}) is refused: the still stays and the page says its words`, WANT_WORDS, { refuse: main, max: 20000 }, (r) => inWords(r) && beyond(r).length === 0)
  await run('M4.3', `the page's main script is answered with 404: the same`, WANT_WORDS, { answer: { file: main, status: 404, type: 'text/plain', body: 'Not Found' }, max: 20000 }, (r) => inWords(r) && beyond(r).length === 0)
  await run('M4.4', `a part the main script cannot start without (${part('config')}) is refused: the same`, WANT_WORDS, { refuse: part('config'), max: 20000 }, (r) => inWords(r) && beyond(r).length === 0)
  await run('M4.5', 'the main script fails as it starts (the tool answers for it with a script that throws): the same', `${WANT_WORDS}, and the error the tool threw`, { answer: { file: main, status: 200, type: 'text/javascript', body: `throw new Error('${THROWN}')\n` }, max: 20000 }, (r) => inWords(r) && beyond(r, (t) => t.includes(THROWN)).length === 0)
  await run('M4.6', `the loader's part (${part('loader')}) is refused: the page loads itself once and then says its words`, `${WANT_WORDS}; at most two documents`, { refuse: part('loader'), max: 240000 }, (r) => inWords(r) && beyond(r).length === 0 && r.log.docs <= 2)
  await run('M4.7', `a part asked for later, the interface (${part('ui')}), is refused: the page loads itself once and then says its words`, `${WANT_WORDS}; at most two documents`, { refuse: part('ui'), max: 600000 }, (r) => inWords(r) && beyond(r).length === 0 && r.log.docs <= 2)
  await run('M4.8', `the last part asked for, the sound (${part('audio')}), is refused: the globe opens without it, and the words would be false`, 'the globe, no words at any time; in the console nothing beyond the request that did not come', { refuse: part('audio'), max: 420000 }, (r) => inGlobe(r) && beyond(r).length === 0)
  await run('M4.9', `the liquid's worker (${part('worker')}) is refused: the globe opens with its liquid on the page's own thread, and the words would be false`, 'the globe, no words at any time; in the console nothing beyond the request that did not come', { refuse: part('worker'), max: 420000 }, (r) => inGlobe(r) && beyond(r).length === 0)
  await run('M4.10', `a part that comes late but whole: the loader's script is held back for 60 s and then let go`, 'the globe, in the document that asked; no words at any time; nothing in the console', { hold: { file: part('loader'), ms: 60000 }, max: 480000 }, (r) => inGlobe(r) && beyond(r).length === 0 && r.log.docs === 1)
  await run('M4.11', `a part that comes late but whole: the interface's script is held back until the page has given the load up and begun again, and then let go`, 'the globe, in the second document; no words at any time; nothing in the console', { hold: { file: part('ui'), docs: 2 }, max: 600000 }, (r) => inGlobe(r) && beyond(r).length === 0 && r.log.docs === 2)
  // The words the page's first script writes stand where and as the words of its later script stand.
  const a = kept['M4.2']
  const b = kept['M4.6']
  if (a?.line && b?.line && want('M4.12')) {
    // Whether a line waits for the loader to go is a matter of the moment its words are said at: named, and not compared.
    // Where the line lies follows the foot of the globe (--gb of the sheet): a page whose main script never came has the
    // glass as its first script guesses it, a page whose main script came is told it exactly. The two lie within NEAR.
    const NEAR = 1
    const held = (r) => JSON.stringify({ ...r.line, waits: null, box: null, strip: null, button: r.line.button && { ...r.line.button, box: null } })
    const boxes = (r) => [r.line.box, r.line.strip, r.line.button ? r.line.button.box : []]
    const far = Math.max(0, ...boxes(a).flatMap((p, i) => p.map((v, j) => Math.abs(v - (boxes(b)[i][j] ?? Infinity)))))
    const same = held(a) === held(b) && far <= NEAR
    const tell = (r) =>
      `the words at ${r.line.box.join(' ')}, size ${r.line.size}, ink ${r.line.ink}, opacity ${r.line.opacity}; the line at ${r.line.strip.join(' ')} with the names "${r.line.names}"${r.line.waits ? ` (and "${SAYS.wait}" as it was said)` : ''} and ${r.line.style === null ? 'no style of its own' : `a style of its own (${r.line.style})`}; ` +
      `${r.line.button ? `the button at ${r.line.button.box.join(' ')}, size ${r.line.button.size}, ink ${r.line.button.ink}` : 'no button'}`
    row('M4', 'M4.12', "the words stand where and as the page sets its notice (the one sheet of src/loader/look.ts): after a main script that did not come, written by the page's first script, as after a loader that did not come", `as M4.6, every box within ${NEAR} px of it (the line lies under the foot of the globe, which the page's first script guesses where the main script never came): ${tell(b)}`, `${tell(a)}; the largest difference of a box ${far.toFixed(1)} px`, same, { first: a.line, later: b.line, far })
  }
  // The main script as the build made it, changed at one place: where it reads `sim` from the address it throws. That
  // place is past the loader's beginning and before the app's, so the page's script is asked for its own last word.
  if (want('M4.13')) {
    const whole = fs.readFileSync(path.join(dist, 'assets', main), 'utf8')
    const PLACE = /\.get\((["'`])sim\1\)/g
    const places = whole.match(PLACE)?.length ?? 0
    const promise = 'the main script fails as it starts with the loader begun (the tool answers for it with the script itself, made to throw where it reads `sim` from the address): the same'
    if (places !== 1) row('M4', 'M4.13', promise, `${WANT_WORDS}, and the error the tool threw`, `the built script reads \`sim\` at ${places} places, not at one: the tool cannot make this case`, null)
    else await run('M4.13', promise, `${WANT_WORDS}, and the error the tool threw`, { answer: { file: main, status: 200, type: 'text/javascript', body: whole.replace(PLACE, `.get((()=>{throw new Error('${THROWN}')})())`) }, max: 20000 }, (r) => inWords(r) && beyond(r, (t) => t.includes(THROWN)).length === 0)
  }
  // Where the browser gives no WebGL2 a second load would end as the first: the page does not say that a reload helps.
  if (want('M4.14')) {
    const promise = "the main script fails as it starts, as in M4.5, in a browser that gives no WebGL2 (a script before the page's own makes getContext answer null for webgl2): the page says the words of a browser that cannot draw, once, and offers no reload"
    const expected = `the still with the words "${CANNOT}" said once, alone in a line with the name "${SAYS.line}" and no button, the loader gone, a picture on the screen; a canvas asked for a context for webgl2 once; in the console the error the tool threw and nothing else`
    if (!CANNOT || !SAYS.line) row('M4', 'M4.14', promise, expected, 'the tool finds no line cannot in src/copy.ts or no name of the notice in src/loader/look.ts: it cannot tell the words', null)
    else await run('M4.14', promise, expected, { answer: { file: main, status: 200, type: 'text/javascript', body: `throw new Error('${THROWN}')\n` }, max: 20000, noWebgl2: true }, (r) => inCannot(r) && r.asks === 1 && beyond(r, (t) => t.includes(THROWN)).length === 0)
  }
}

/**
 * M9. A part that comes late but whole after the page has said its words (Order 693, M9). The tool holds the script
 * of the interface back in every asking. The page gives the load up when the waits of its loader have run, loads itself
 * once (M4.7), gives that load up as well and stands with its words in its second document. What it does from there is
 * the row: the part is let go, it is never let go, or it is let go and held back again in the document that follows.
 * The page makes one more load when the part has come whole, and no further one. The words are read from src/copy.ts;
 * no line of the loader is read here.
 */
async function m9(browser, url) {
  const WORDS = /lost: '([^']+)'/.exec(fs.readFileSync(rel('src', 'copy.ts'), 'utf8'))?.[1] ?? ''
  const ui = fs.readdirSync(path.join(dist, 'assets')).find((f) => f.startsWith('ui-') && f.endsWith('.js')) ?? null
  // Longer than the longest wait of the page: its loader gives a load up after 60 s in which nothing moves (src/loader/index.ts, STILL_MS).
  const AFTER = 90000
  const secs = (ms) => (ms === null || ms === undefined ? 'never' : (ms / 1000).toFixed(1) + ' s')
  const list = (a) => (a.length ? a.map((t) => (t.length > 150 ? t.slice(0, 150) + '...' : t)).join(' | ') : 'none')

  /**
   * One visit. The part is held until the second document has stood in its words for 3 s. `letGo` false: it is held on,
   * and the tool waits AFTER ms. `letGo` true: every asking that waits is let go; with `again` the askings after it are
   * held once more until the third document has stood in its words for 3 s, are let go then, and the tool waits AFTER ms;
   * without it they pass, and the visit ends when the globe has stood for 3 s.
   */
  const load = async (id, { letGo, again = false, max = 720000 }) => {
    const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1 })
    const page = await context.newPage()
    const log = listen(page, url)
    await log.ready
    const began = Date.now()
    const at = () => Date.now() - began
    const note = { asked: [], letGo: [], began: [], words: [], waited: null }
    let open = false
    const held = []
    await page.route(`**/assets/${ui}`, async (route) => {
      const asking = { document: log.docs, at: at(), held: !open }
      note.asked.push(asking)
      if (asking.held) await new Promise((go) => held.push(go))
      await route.continue().catch(() => undefined)
    })
    const release = (then) => {
      note.letGo.push(at())
      open = then
      for (const go of held.splice(0)) go()
    }
    await page.goto(url, { waitUntil: 'commit' })
    let last = null
    let key = ''
    let kind = 'neither'
    let since = Date.now()
    let phase = 'held'
    let from = null
    for (;;) {
      // The count is read before the page is: a reading is never counted to a later document than its own.
      const docs = log.docs
      while (note.began.length < docs) note.began.push(at())
      // Between two documents nothing can be read: the reading before it stands.
      const s = await stands(page).catch(() => null)
      if (s) {
        last = s
        kind = s.cannot !== null && s.words ? 'words' : s.pre === 'gone' && s.canvas?.live ? 'globe' : 'neither'
        if (`${docs} ${kind}` !== key) {
          key = `${docs} ${kind}`
          since = Date.now()
        }
        if (s.words && note.words[docs - 1] === undefined) note.words[docs - 1] = at()
        const stood = s.pre === 'gone' && Date.now() - since >= 3000
        if (phase === 'held' && docs === 2 && kind === 'words' && stood) {
          if (letGo) {
            release(!again)
            phase = again ? 'held again' : 'let go'
          } else {
            phase = 'waiting'
            from = Date.now()
          }
        } else if (phase === 'held again' && docs === 3 && kind === 'words' && stood) {
          release(true)
          phase = 'waiting'
          from = Date.now()
        } else if (phase === 'let go' && kind === 'globe' && stood) break
        else if (phase === 'waiting' && Date.now() - from >= AFTER) {
          note.waited = Date.now() - from
          break
        }
      }
      if (at() > max) break
      await sleep(500)
    }
    const png = await page.screenshot({ path: path.join(out, `${id}.png`) }).catch(() => null)
    const spread = png ? await spreadOf(png) : NaN
    const ms = at()
    const docs = log.docs
    await context.close()
    for (const go of held.splice(0)) go()
    return { ...last, kind, ms, docs, phase, spread, log, note }
  }

  const beyond = (r) => [...r.log.errors, ...r.log.uncaught].filter((t) => !t.includes(ui))
  const seen = (r) =>
    `ended in ${r.kind === 'words' ? 'the words' : r.kind === 'globe' ? 'the globe' : 'neither'} after ${secs(r.ms)}, ${r.docs} document${r.docs === 1 ? '' : 's'} (begun at ${r.note.began.map(secs).join(', ')}); ` +
    `words at the end ${r.words ? `"${r.words}" (said as a status ${r.said.filter((t) => t === r.words).length} time(s), in their line ${r.buttons.length ? r.buttons.map((b) => `the button "${b}"`).join(' and ') : 'no button'})` : 'none'}; words first seen: ${[0, 1, 2, 3].filter((i) => r.note.words[i] !== undefined).map((i) => `document ${i + 1} at ${secs(r.note.words[i])}`).join(', ') || 'in no document'}; ` +
    `loader ${r.pre}; still: ${r.still.pictures} picture(s) at opacity ${r.still.opacity}; canvas ${r.canvas ? `opacity ${r.canvas.opacity}${r.canvas.live ? ', live' : ''}` : 'none'}; the screen's brightness spreads by ${deg(r.spread, 1)} of 255; ` +
    `${ui} asked ${r.note.asked.length} time(s): ${r.note.asked.map((a) => `document ${a.document} at ${secs(a.at)} ${a.held ? 'held' : 'passed'}`).join(', ') || 'never'}; let go ${r.note.letGo.length ? `at ${r.note.letGo.map(secs).join(' and at ')}` : 'never'}` +
    `${r.note.waited !== null ? `; watched for ${secs(r.note.waited)} after that` : r.phase === 'waiting' ? '; the watch after that was cut short' : ''}; ` +
    `console errors: ${list(r.log.errors)}; thrown and not caught: ${list(r.log.uncaught)}`
  const inWords = (r) => r.kind === 'words' && r.words === WORDS && r.said.filter((t) => t === WORDS).length === 1 && r.buttons.length === 1 && r.buttons[0] === AGAIN && r.pre === 'gone' && r.still.pictures > 0 && r.spread > 2
  const quiet = (r) => beyond(r).length === 0 && r.log.uncaught.length === 0
  const want = (id) => !onlyRows || onlyRows.includes(id)
  const run = async (id, promise, expected, options, ok) => {
    if (!want(id)) return
    if (!ui) return row('M9', id, promise, expected, 'the built page has no script of the interface under assets: the tool cannot make this case', null)
    const r = await load(id, options)
    if (r.note.asked.length === 0) return row('M9', id, promise, expected, `the page never asked for ${ui}: ${seen(r)}`, null, r)
    row('M9', id, promise, expected, seen(r), ok(r), r)
  }
  const CONSOLE = 'in the console nothing beyond the request that was held, nothing thrown and not caught'

  await run(
    'M9.1',
    `a part that comes whole after the page has said its words: the interface's script (${ui}) is held back in every asking until the second document stands in its words, and then let go`,
    `the globe, in the third document; the words stood in the second document alone and are gone; three documents at most; ${CONSOLE}`,
    { letGo: true },
    (r) => r.kind === 'globe' && !r.words && r.cannot === null && r.spread > 2 && r.docs === 3 && r.note.words[1] !== undefined && r.note.words[0] === undefined && r.note.words[2] === undefined && quiet(r),
  )
  await run(
    'M9.2',
    `the part never comes: the interface's script is held back and not let go`,
    `the still with the words "${WORDS}" said once and the one button "${AGAIN}" in their line, in the second document; two documents, and no third within ${secs(AFTER)} after the words stood; ${CONSOLE}`,
    { letGo: false },
    (r) => inWords(r) && r.docs === 2 && r.note.letGo.length === 0 && r.note.waited !== null && r.note.waited >= AFTER && quiet(r),
  )
  await run(
    'M9.3',
    `once: the part is let go when the second document stands in its words and held back again in the third; it is let go a second time when the third stands in its words`,
    `the still with the words "${WORDS}" said once and the one button "${AGAIN}" in their line, in the third document; three documents, and no fourth within ${secs(AFTER)} after the part was let go the second time; ${CONSOLE}`,
    { letGo: true, again: true },
    (r) => inWords(r) && r.docs === 3 && r.note.letGo.length === 2 && r.note.words[2] !== undefined && r.note.waited !== null && r.note.waited >= AFTER && quiet(r),
  )
}

/**
 * M8. A browser that knows no module scripts (Order 693, M8). The built page carries one script with the attribute
 * `nomodule` behind its first script; a browser that knows module scripts passes it over. So that this browser runs
 * it, the tool answers for the page's document with the document itself, changed: the attribute is taken off, and the
 * line of the page's module script is taken out, which such a browser never asks for. Where a row says so, the first
 * script is made to fail at its first line, the module script's line is kept (a browser that knows module scripts and
 * not the attribute runs both), or the page's own sheet is given without the one word for the four sides, which such
 * a browser may not know. All else is the page's own. This is a current browser made to run that script, and not a
 * browser without module scripts: what such a one shows stays unknown here.
 *
 * Every row reads the page when the words stand and again AFTER ms later, and holds the two readings against each
 * other. The words are read from src/copy.ts; no line of the loader is read here.
 */
async function m8(browser, url) {
  const copyText = fs.readFileSync(rel('src', 'copy.ts'), 'utf8')
  // One line of that file, a name and one piece of text in single quotes, as the build takes it (src/ui/old.ts, `said`).
  const wordsNamed = (key) => {
    const found = new RegExp(`^ {2}${key}: '((?:[^'\\\\\\n]|\\\\.)*)',$`, 'm').exec(copyText)?.[1]
    return found ? JSON.parse(`"${found.replace(/\\'/g, "'").replace(/"/g, '\\"')}"`) : ''
  }
  const WORDS = wordsNamed('cannot')
  const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
  const main = /<script type="module"[^>]*\ssrc="[^"]*?(assets\/[^"]+)"/.exec(html)?.[1].split('/').pop() ?? null
  const MODULE = /[ \t]*<script type="module"[^>]*><\/script>\n/g
  const OLD = '<script nomodule>'
  const FIRST = '<script>\n'
  const SHEET = /<style>([^<]*)<\/style>/
  const SIDES = /\binset:0;?/g
  const THROWN = 'thrown by the tool as the script starts'
  // Longer than the longest wait of the page: its loader gives a load up after 60 s in which nothing moves (src/loader/index.ts, STILL_MS).
  const AFTER = 90000
  const count = (text, what) => (typeof what === 'string' ? text.split(what).length - 1 : (text.match(what)?.length ?? 0))
  const sheet = SHEET.exec(html)?.[1] ?? ''
  // The face the script names behind the page's own, which the built page carries in the loader's sheet.
  const face = /<script nomodule>[\s\S]*?font-family: 'Jost', '([^']+)'/.exec(html)?.[1] ?? null
  const made = count(html, MODULE) === 1 && count(html, OLD) === 1 && count(html, FIRST) === 1 && main !== null && WORDS !== ''
  const WHY = `the built page has ${count(html, MODULE)} line(s) of a module script, ${count(html, OLD)} script(s) with nomodule and ${count(html, FIRST)} script(s) without an attribute, and src/copy.ts ${WORDS ? 'has' : 'has not'} the words: the tool makes this case only with one of each`

  const secs = (ms) => (ms === null || ms === undefined ? 'never' : (ms / 1000).toFixed(1) + ' s')
  const list = (a) => (a.length ? a.map((t) => (t.length > 150 ? t.slice(0, 150) + '...' : t)).join(' | ') : 'none')
  const want = (id) => !onlyRows || onlyRows.includes(id)

  /** The document as the row's browser is given it. */
  const changed = (text, { both, failFirst, noSides }) => {
    let t = text.replace(OLD, '<script>')
    if (!both) t = t.replace(MODULE, '')
    if (failFirst) t = t.replace(FIRST, `${FIRST}throw new Error('${THROWN}')\n`)
    if (noSides) t = t.replace(SHEET, (all) => all.replace(SIDES, ''))
    return t
  }

  /** Where the words stand and how: the box of their letters, the window, the face, and whether the page can be moved. */
  const wordsBox = (page, q = '[role="status"]') =>
    page.evaluate((q) => {
      const line = document.querySelector(q)
      if (!line) return null
      // The letters themselves: the boxes of the pieces of text, line by line, and not the boxes that hold them.
      const rects = []
      const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const r of range.getClientRects()) if (r.width > 0 && r.height > 0) rects.push(r)
      }
      if (!rects.length) return null
      const round = (v) => Math.round(v * 10) / 10
      const style = getComputedStyle(line)
      const faces = []
      for (const f of [...document.fonts]) faces.push(`${f.family.replace(/['"]/g, '')} ${f.status}`)
      const root = document.documentElement
      return {
        box: [Math.min(...rects.map((r) => r.left)), Math.min(...rects.map((r) => r.top)), Math.max(...rects.map((r) => r.right)), Math.max(...rects.map((r) => r.bottom))].map(round),
        lines: new Set(rects.map((r) => Math.round(r.top))).size,
        window: [window.innerWidth, window.innerHeight],
        page: [root.scrollWidth, root.scrollHeight, root.scrollLeft, root.scrollTop],
        size: style.fontSize,
        ink: style.color,
        faces: [...new Set(faces)].sort(),
        statuses: document.querySelectorAll('[role="status"]').length,
      }
    }, q)

  /** The screen: how bright the words are at their brightest, and the mean and the spread of all that is not the words, of 255. */
  const screenOf = async (png, box) => {
    const { data, info } = await sharp(png).removeAlpha().greyscale().raw().toBuffer({ resolveWithObject: true })
    const sx = info.width / box.window[0]
    const sy = info.height / box.window[1]
    const [l, t, r, b] = [Math.floor(box.box[0] * sx) - 2, Math.floor(box.box[1] * sy) - 2, Math.ceil(box.box[2] * sx) + 2, Math.ceil(box.box[3] * sy) + 2]
    let ink = 0
    let n = 0
    let sum = 0
    let squares = 0
    for (let y = 0; y < info.height; y++)
      for (let x = 0; x < info.width; x++) {
        const v = data[y * info.width + x]
        if (x >= l && x < r && y >= t && y < b) ink = Math.max(ink, v)
        else {
          n++
          sum += v
          squares += v * v
        }
      }
    const mean = n ? sum / n : NaN
    return { ink, mean, spread: n ? Math.sqrt(Math.max(0, squares / n - mean * mean)) : NaN }
  }

  const reading = async (page, file) => {
    const s = await stands(page)
    const box = await wordsBox(page)
    const png = await page.screenshot({ path: path.join(out, file) })
    return { ...s, at: box, screen: box ? await screenOf(png, box) : null }
  }

  /** One visit: the page is opened and read when the words stand. `again()` reads it once more AFTER ms later and ends the visit. */
  const open = async (id, { size, both = false, failFirst = false, noSides = false, refuse = false, answer = null, noWebgl2 = false }) => {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 })
    if (noWebgl2)
      await context.addInitScript(() => {
        const real = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
          return kind === 'webgl2' ? null : real.call(this, kind, ...rest)
        }
      })
    const page = await context.newPage()
    const log = listen(page, url)
    await log.ready
    const note = { documents: 0, asked: 0 }
    await page.route(
      (u) => u.href === url,
      async (route) => {
        note.documents++
        const response = await route.fetch()
        // The server's own word on the length is left out: the changed document has another.
        const headers = { ...response.headers() }
        delete headers['content-length']
        await route.fulfill({ status: response.status(), headers, body: changed(await response.text(), { both, failFirst, noSides }) })
      },
    )
    if (refuse || answer)
      await page.route(`**/assets/${main}`, (route) => {
        note.asked++
        return refuse ? route.abort('failed') : route.fulfill({ status: 200, contentType: 'text/javascript', body: answer })
      })
    const began = Date.now()
    await page.goto(url, { waitUntil: 'commit' })
    let wordsAt = null
    await until('the words', async () => {
      const s = await stands(page).catch(() => null)
      if (s?.said.includes(WORDS) && wordsAt === null) wordsAt = Date.now() - began
      return wordsAt !== null
    }, 20000, 100).catch(() => undefined)
    // The loader's number moves within this time where a loader stands, and a part that was refused has been answered for.
    await sleep(2500)
    const first = await reading(page, `${id}.png`)
    const again = async () => {
      await sleep(Math.max(0, (wordsAt ?? 0) + AFTER - (Date.now() - began)))
      const waited = Date.now() - began - (wordsAt ?? 0)
      const last = await reading(page, `${id}-after.png`)
      await context.close()
      return { first, last, wordsAt, waited, log, note, size, target: refuse || answer ? main : null }
    }
    return again
  }

  const tell = (r) =>
    `said as a status: ${list(r.said)}${r.at ? `, ${r.at.statuses} status in the page` : ''}; ` +
    `${r.at ? `their letters stand in ${r.at.box.join(' ')} (left, top, right, bottom) of a window of ${r.at.window.join('x')}, on ${r.at.lines} line(s), at ${r.at.size}, ink ${r.at.ink}, at their brightest ${r.screen.ink} of 255; the page is ${r.at.page[0]}x${r.at.page[1]} and stands at ${r.at.page[2]} ${r.at.page[3]}; faces: ${list(r.at.faces)}; ` : 'no letters on the screen; '}` +
    `loader ${r.pre}${r.number ? ` at number ${r.number}` : ''}; still: ${r.still.pictures} picture(s) at opacity ${r.still.opacity}; buttons: ${list(r.controls)}; canvas ${r.canvas ? `opacity ${r.canvas.opacity}${r.canvas.live ? ', live' : ''}` : 'none'}` +
    `${r.screen ? `; the screen beside the words: mean ${deg(r.screen.mean, 1)}, spread ${deg(r.screen.spread, 1)} of 255` : ''}`
  const seen = (v) =>
    `words first seen at ${secs(v.wordsAt)}; THEN: ${tell(v.first)}. AFTER ${secs(v.waited)} MORE: ${tell(v.last)}. ` +
    `${v.log.docs} document(s), asked of the server ${v.note.documents} time(s)${v.target ? `; ${v.target} asked ${v.note.asked} time(s)` : ''}; console errors: ${list(v.log.errors)}; thrown and not caught: ${list(v.log.uncaught)}`
  // The words, once, whole inside the window, in the page's face, bright enough to be read, and nothing of the loader.
  const whole = (r, size) =>
    r.said.length === 1 &&
    r.said[0] === WORDS &&
    r.at !== null &&
    r.at.statuses === 1 &&
    r.at.box[0] >= 0 &&
    r.at.box[1] >= 0 &&
    r.at.box[2] <= size.width &&
    r.at.box[3] <= size.height &&
    r.at.window[0] === size.width &&
    r.at.window[1] === size.height &&
    r.at.page[0] <= size.width &&
    r.at.page[1] <= size.height &&
    r.at.page[2] === 0 &&
    r.at.page[3] === 0 &&
    face !== null &&
    r.at.faces.includes(`${face} loaded`) &&
    r.screen.ink >= 120 &&
    r.pre === 'gone' &&
    r.number === '' &&
    r.controls.length === 0 &&
    r.cannot !== null
  const dimmed = (r) => r.still.pictures > 0 && Number(r.still.opacity) > 0.3 && Number(r.still.opacity) < 0.34 && r.screen.spread > 2
  const dark = (r) => r.still.pictures === 0 && r.screen.mean < 12 && r.screen.spread < 1
  const same = (v) => JSON.stringify([v.first.said, v.first.at?.box, v.first.at?.lines, v.first.at?.size, v.first.pre, v.first.controls]) === JSON.stringify([v.last.said, v.last.at?.box, v.last.at?.lines, v.last.at?.size, v.last.pre, v.last.controls])
  const beyond = (v, allow = () => false) => [...v.log.errors, ...v.log.uncaught].filter((t) => !(v.target && t.includes(v.target)) && !allow(t))
  const quick = (v) => v.wordsAt !== null && v.wordsAt <= 5000 && v.waited >= AFTER && v.log.docs === 1 && v.note.documents === 1

  const SAID = `the words "${WORDS}" said once as a status within 5 s, whole inside the window, in the face of the page (${face ?? 'none named'}), at their brightest 120 of 255 or more; no loader, no number, no button`
  const STAYS = `the same after ${AFTER / 1000} s more, which is longer than the longest wait of the page (60 s); one document`
  const ON_STILL = 'the still under them, dimmed (opacity 0.32), a picture on the screen'
  const ON_DARK = 'no still: the screen beside the words dark and flat (mean under 12, spread under 1 of 255)'
  const WIDE = { width: 1280, height: 720 }
  const TALL = { width: 390, height: 844 }
  const at = (s) => `${s.width}x${s.height}`
  const alone = 'the script is run and the module script is never asked for'
  const bothRun = 'the script is run and the module script is asked for as well, as in a browser that knows module scripts and not the attribute'
  const table = [
    ['M8.1', `${alone}, the first script whole, window ${at(WIDE)}: the words for a browser that cannot draw, at once and for good`, `${SAID}; ${ON_STILL}; ${STAYS}; nothing in the console`, { size: WIDE }, (v) => whole(v.first, WIDE) && whole(v.last, WIDE) && dimmed(v.first) && dimmed(v.last) && same(v) && quick(v) && beyond(v).length === 0],
    ['M8.2', `the same, window ${at(TALL)}`, `${SAID}; ${ON_STILL}; ${STAYS}; nothing in the console`, { size: TALL }, (v) => whole(v.first, TALL) && whole(v.last, TALL) && dimmed(v.first) && dimmed(v.last) && same(v) && quick(v) && beyond(v).length === 0],
    ['M8.3', `${alone}, the first script made to fail at its first line (the tool puts a line that throws at its head), window ${at(WIDE)}: the words alone on the dark page`, `${SAID}; ${ON_DARK}; ${STAYS}; in the console the error the tool threw and nothing else`, { size: WIDE, failFirst: true }, (v) => whole(v.first, WIDE) && whole(v.last, WIDE) && dark(v.first) && dark(v.last) && same(v) && quick(v) && beyond(v, (t) => t.includes(THROWN)).length === 0 && v.log.uncaught.some((t) => t.includes(THROWN))],
    ['M8.4', `the same, window ${at(TALL)}`, `${SAID}; ${ON_DARK}; ${STAYS}; in the console the error the tool threw and nothing else`, { size: TALL, failFirst: true }, (v) => whole(v.first, TALL) && whole(v.last, TALL) && dark(v.first) && dark(v.last) && same(v) && quick(v) && beyond(v, (t) => t.includes(THROWN)).length === 0 && v.log.uncaught.some((t) => t.includes(THROWN))],
    ['M8.5', `${bothRun}; the page's main script (${main}) fails as it starts (the tool answers for it with a script that throws), window ${at(WIDE)}: the words are said once, and the page's answer to a script that failed adds none`, `${SAID}; ${ON_STILL}; ${STAYS}; in the console the error the tool threw and nothing else`, { size: WIDE, both: true, answer: `throw new Error('${THROWN}')\n` }, (v) => whole(v.first, WIDE) && whole(v.last, WIDE) && dimmed(v.first) && dimmed(v.last) && same(v) && quick(v) && v.note.asked > 0 && beyond(v, (t) => t.includes(THROWN)).length === 0 && v.log.uncaught.some((t) => t.includes(THROWN))],
    ['M8.6', `${bothRun}; the page's main script is refused, window ${at(WIDE)}: the same`, `${SAID}; ${ON_STILL}; ${STAYS}; in the console nothing beyond the request that did not come`, { size: WIDE, both: true, refuse: true }, (v) => whole(v.first, WIDE) && whole(v.last, WIDE) && dimmed(v.first) && dimmed(v.last) && same(v) && quick(v) && v.note.asked > 0 && beyond(v).length === 0],
    ['M8.7', `${bothRun}; the page's main script comes whole and the browser gives no WebGL2 (a script before the page's own makes getContext answer null for webgl2), window ${at(WIDE)}: the page's own script says the same words in its notice, and they stand once`, `the words "${WORDS}" said once as a status, whole inside the window, no loader, no button; ${ON_STILL}; ${STAYS}; nothing thrown and not caught`, { size: WIDE, both: true, noWebgl2: true }, (v) => v.first.said.length === 1 && v.first.said[0] === WORDS && v.last.said.length === 1 && v.last.said[0] === WORDS && v.first.at?.statuses === 1 && v.last.at?.statuses === 1 && v.last.at.box[0] >= 0 && v.last.at.box[1] >= 0 && v.last.at.box[2] <= WIDE.width && v.last.at.box[3] <= WIDE.height && v.last.pre === 'gone' && v.last.controls.length === 0 && dimmed(v.last) && quick(v) && v.log.uncaught.length === 0],
    ['M8.8', `${alone}, the first script whole, and the page's own sheet given without the one word for the four sides (${count(sheet, SIDES)} place(s) in it), window ${at(WIDE)}: the script names the four sides itself, so the words and the still stand as in M8.1`, `${SAID}; ${ON_STILL}; ${STAYS}; nothing in the console; the letters in the box of M8.1`, { size: WIDE, noSides: true }, (v, kept) => whole(v.first, WIDE) && whole(v.last, WIDE) && dimmed(v.first) && dimmed(v.last) && same(v) && quick(v) && beyond(v).length === 0 && (!kept['M8.1'] || JSON.stringify(kept['M8.1'].last.at.box) === JSON.stringify(v.last.at.box))],
  ].filter(([id]) => want(id))

  // A BROWSER WITH ITS SCRIPTS SWITCHED OFF (Ruling 693-R2 point 4 b). No script of the page runs there, so the page
  // itself carries a line for it, in the one element that such a browser alone shows, with the names of the notice's
  // sheet. A row reads that line, and then, with scripts on and no WebGL2, the page's notice for a browser that cannot
  // draw at the same window, and holds the two looks side by side. One thing parts them by rule: the notice lies under
  // the foot of the globe, which the page's first script tells the sheet (--gb on the root element); no script tells
  // it here, so the sheet's own value holds. The tool takes that one word off the root element and reads the notice
  // once more: then the two strips must be one. What the tool reads in a page without scripts is read without a
  // callback handed to the browser, which runs none there (MEASURED: forEach of the page's faces fails).
  const OFF = wordsNamed('noscript')
  const OFF_LINE = 'noscript > p'
  const NOTICE = '#ui p'
  const offFace = /<noscript><p [^>]*style="font-family:'Jost','([^']+)'/.exec(html)?.[1] ?? null
  /** How a line of words is set: its words, its names, its strip, and the size, weight, line, ink and opacity of its words. */
  const lookOf = (page, q) =>
    page.evaluate(
      ([q, names]) => {
        const line = document.querySelector(q)
        if (!line) return null
        const style = getComputedStyle(line.querySelector('.' + names.words) ?? line)
        const r = line.getBoundingClientRect()
        const told = line.cloneNode(true)
        for (const b of told.querySelectorAll('button')) b.remove()
        return {
          text: told.textContent.trim(),
          names: [...line.classList].filter((n) => n !== names.wait).join(' '),
          strip: [r.left, r.top, r.right, r.bottom].map((v) => Math.round(v * 100) / 100),
          size: style.fontSize,
          weight: style.fontWeight,
          tall: style.lineHeight,
          ink: style.color,
          opacity: getComputedStyle(line).opacity,
        }
      },
      [q, SAYS],
    )
  const scriptsOff = async (id, size) => {
    const promise = `a browser with its scripts switched off (the tool's browser, told to run no script), window ${at(size)}: the page's own line for it, alone on the dark page, in the look of the notice`
    const expected =
      `the words "${OFF}" once, in the one element of the page that such a browser alone shows, whole inside the window, in the face the page carries (${offFace ?? 'none named'}), at their brightest 120 of 255 or more; ` +
      `no status and no button in the page, the loader out of sight; ${ON_DARK}; one document, the page's main script (${main}) never asked for, nothing in the console. ` +
      `BESIDE THE NOTICE for a browser that cannot draw, at the same window with scripts on and no WebGL2: the name "${SAYS.line}" on both and the same size, weight, height of a line, ink and opacity; ` +
      `the same strip (each side within 0.5 px) and the middle of the letters within 1.5 px, once the tool has taken the foot of the globe off the root element, which the page's first script tells the sheet and no script tells it here; with scripts on the element holds no node`
    const n2 = (v) => String(Math.round(v * 100) / 100)
    const mid = (b) => (b ? [(b.box[0] + b.box[2]) / 2, (b.box[1] + b.box[3]) / 2] : [NaN, NaN])
    const apart = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])))

    // The visit with scripts off.
    const quiet = await browser.newContext({ viewport: size, deviceScaleFactor: 1, javaScriptEnabled: false })
    const page = await quiet.newPage()
    const log = listen(page, url)
    await log.ready
    const asked = []
    page.on('request', (r) => asked.push(path.posix.basename(new URL(r.url()).pathname) || '/'))
    await page.goto(url, { waitUntil: 'load' })
    // The face of the words is in the page and is read out of it when a letter asks for it.
    await until('the face of the line', async () => (await wordsBox(page, OFF_LINE).catch(() => null))?.faces.includes(`${offFace} loaded`) === true, 5000, 100).catch(() => undefined)
    await sleep(500)
    const s = await stands(page)
    const box = await wordsBox(page, OFF_LINE)
    const look = await lookOf(page, OFF_LINE)
    const count = await page.evaluate(() => ({ lines: document.querySelectorAll('noscript > *').length, statuses: document.querySelectorAll('[role="status"]').length, buttons: document.querySelectorAll('button').length }))
    const png = await page.screenshot({ path: path.join(out, `${id}.png`) })
    const screen = await screenOf(png, box ?? { box: [0, 0, 0, 0], window: [size.width, size.height] })
    await quiet.close()

    // The visit with scripts on and no WebGL2: the page's notice for a browser that cannot draw.
    const loud = await browser.newContext({ viewport: size, deviceScaleFactor: 1 })
    await loud.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function (kind, ...rest) {
        return kind === 'webgl2' ? null : real.call(this, kind, ...rest)
      }
    })
    const other = await loud.newPage()
    await other.goto(url, { waitUntil: 'commit' })
    await until('the notice', async () => (await stands(other).catch(() => null))?.said.includes(WORDS) === true, 30000, 100).catch(() => undefined)
    // The notice comes in by its sheet (src/loader/look.ts, SAYS_MS): it is read when it stands.
    await sleep(2500)
    const told = await lookOf(other, NOTICE)
    const toldBox = await wordsBox(other, NOTICE)
    await other.screenshot({ path: path.join(out, `${id}-notice.png`) })
    const inert = await other.evaluate(() => document.querySelectorAll('noscript > *').length)
    const foot = await other.evaluate(() => {
      const told = document.documentElement.style.getPropertyValue('--gb')
      document.documentElement.style.removeProperty('--gb')
      return told
    })
    const bare = await lookOf(other, NOTICE)
    const bareBox = await wordsBox(other, NOTICE)
    const footAfter = await other.evaluate(() => document.documentElement.style.getPropertyValue('--gb'))
    await loud.close()

    const alone =
      OFF !== '' &&
      look !== null &&
      look.text === OFF &&
      count.lines === 1 &&
      count.statuses === 0 &&
      count.buttons === 0 &&
      box !== null &&
      box.box[0] >= 0 &&
      box.box[1] >= 0 &&
      box.box[2] <= size.width &&
      box.box[3] <= size.height &&
      box.window[0] === size.width &&
      box.window[1] === size.height &&
      box.page[0] <= size.width &&
      box.page[1] <= size.height &&
      box.page[2] === 0 &&
      box.page[3] === 0 &&
      offFace !== null &&
      box.faces.includes(`${offFace} loaded`) &&
      screen.ink >= 120 &&
      s.pre === 'hidden' &&
      s.said.length === 0 &&
      s.controls.length === 0 &&
      dark({ still: s.still, screen }) &&
      log.docs === 1 &&
      main !== null &&
      !asked.includes(main) &&
      log.errors.length === 0 &&
      log.uncaught.length === 0
    const like =
      look !== null &&
      told !== null &&
      bare !== null &&
      told.text === WORDS &&
      inert === 0 &&
      foot !== '' &&
      footAfter === '' &&
      look.names === SAYS.line &&
      told.names === SAYS.line &&
      [look.size, look.weight, look.tall, look.ink, look.opacity].join(' | ') === [told.size, told.weight, told.tall, told.ink, told.opacity].join(' | ') &&
      apart(look.strip, bare.strip) <= 0.5 &&
      apart(mid(box), mid(bareBox)) <= 1.5

    const set = (l) => `at ${l.size}, weight ${l.weight}, a line ${l.tall} high, ink ${l.ink}, opacity ${l.opacity}`
    const where = (d) => `${n2(Math.abs(d))} px ${d >= 0 ? 'lower' : 'higher'}`
    const seenOff = !look
      ? `no line for such a browser in the page (${count.lines} element(s) in a noscript); no letters on the screen`
      : !box
        ? `a line for such a browser in the page with the words "${look.text}", and no letter of it on the screen`
        : `the words "${look.text}" in ${count.lines} element(s) of the page for such a browser; their letters stand in ${box.box.join(' ')} (left, top, right, bottom) of a window of ${box.window.join('x')}, on ${box.lines} line(s), ${set(look)}, at their brightest ${screen.ink} of 255; the line has the name(s) "${look.names}" and stands in ${look.strip.join(' ')}; the page is ${box.page[0]}x${box.page[1]} and stands at ${box.page[2]} ${box.page[3]}; faces: ${list(box.faces)}`
    const seenOn =
      told && bare
        ? `the words "${told.text}" with the name(s) "${told.names}", ${set(told)}; with scripts on the element for a browser without scripts holds ${inert} node(s). ` +
          (look && box
            ? `AS THE PAGE HAS IT (the foot of the globe told as ${foot || 'nothing'}) the notice stands in ${told.strip.join(' ')} and the middle of its letters at ${mid(toldBox).map(n2).join(' ')}: the line begins ${where(look.strip[1] - told.strip[1])} and the middle of its letters stands ${where(mid(box)[1] - mid(toldBox)[1])}. ` +
              `WITH THE FOOT TAKEN OFF THE ROOT ELEMENT (then told as ${footAfter || 'nothing'}) the notice stands in ${bare.strip.join(' ')} and the middle of its letters at ${mid(bareBox).map(n2).join(' ')}: the sides of the two strips are at most ${n2(apart(look.strip, bare.strip))} px apart and the middles of the letters ${n2(apart(mid(box), mid(bareBox)))} px`
            : `the notice stands in ${told.strip.join(' ')}; there is no line to hold beside it`)
        : 'no notice came in the visit with scripts on'
    const seen =
      `${seenOff}; ${count.statuses} status(es) and ${count.buttons} button(s) in the page; loader ${s.pre}; still: ${s.still.pictures} picture(s); the screen ${look ? 'beside the words' : 'whole'}: mean ${deg(screen.mean, 1)}, spread ${deg(screen.spread, 1)} of 255; ` +
      `${log.docs} document(s); asked of the server: ${list(asked)}; console errors: ${list(log.errors)}; thrown and not caught: ${list(log.uncaught)}. BESIDE THE NOTICE: ${seenOn}`
    row('M8', id, promise, expected, seen, alone && like, { off: { stands: s, at: box, look, count, screen, asked, log }, notice: { told, toldBox, bare, bareBox, inert, foot, footAfter } })
  }
  const withoutScripts = async () => {
    if (want('M8.9')) await scriptsOff('M8.9', WIDE)
    if (want('M8.10')) await scriptsOff('M8.10', TALL)
  }

  if (!made) {
    for (const [id, promise, expected] of table) row('M8', id, promise, expected, WHY, null)
    await withoutScripts()
    return
  }
  // The visits are opened one after the other and read; their waits then run side by side, and each is read once more.
  const going = []
  for (const [id, , , options] of table) going.push([id, await open(id, options)])
  const kept = {}
  for (const [id, again] of going) kept[id] = await again()
  for (const [id, promise, expected, options, ok] of table) {
    const v = kept[id]
    if (options.noSides && count(sheet, SIDES) < 1) row('M8', id, promise, expected, `the page's own sheet names the four sides in that one word at no place: the tool cannot make this case; ${seen(v)}`, null, v)
    else row('M8', id, promise, expected, seen(v), ok(v, kept), v)
  }
  await withoutScripts()
}

/**
 * The built page behind this machine's server, with the server's word on keeping left out. The tools' server tells the
 * browser to keep nothing (cache-control: no-store), and a page that may not be kept is never taken into the browser's
 * cache of pages; a host says no such thing of the page.
 */
const serveKept = async (from) => {
  const server = http.createServer((req, res) => {
    const up = http.request(new URL(req.url, from), { method: req.method, headers: { ...req.headers, host: new URL(from).host } }, (r) => {
      const headers = { ...r.headers }
      delete headers['cache-control']
      res.writeHead(r.statusCode ?? 502, headers)
      r.pipe(res)
    })
    up.on('error', () => {
      res.writeHead(502)
      res.end()
    })
    req.pipe(up)
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return {
    url: `http://127.0.0.1:${server.address().port}/`,
    close: () =>
      new Promise((r) => {
        server.close(r)
        server.closeAllConnections?.()
      }),
  }
}

/**
 * M5. The mark of the second load: what a document is told of the load that brought it. Real loads over this machine's
 * server; what a document was told is read where a visitor sees it (the loader's line for a load the page made by
 * itself) and where the page keeps it (the state of the tab's entry, the tab's memory, the window's name).
 */
async function m5(browser, url) {
  // The names and the times of the page's recovery, out of its source: src/app/lost.ts, and src/app/mark.ts where there is one.
  const lost = ['lost.ts', 'mark.ts']
    .map((name) => rel('src', 'app', name))
    .filter((file) => fs.existsSync(file))
    .map((file) => fs.readFileSync(file, 'utf8'))
    .join('\n')
  const number = (name) => Number((new RegExp(`export const ${name} = ([\\d_]+)`).exec(lost)?.[1] ?? '0').replaceAll('_', ''))
  const MEMORY = /export const MEMORY = '([^']+)'/.exec(lost)?.[1] ?? ''
  // A source that knows no record in the entry (before the mend) names none: the rows then write none and expect none.
  const MARK = /export const MARK = '([^']+)'/.exec(lost)?.[1] ?? ''
  const LOAD_MS = number('LOAD_MS') || 10000
  const WAIT_MS = number('WAIT_MS')
  const ANSWER_MS = number('ANSWER_MS')
  const SOON_MS = number('SOON_MS')
  const WORDS = /lost: '([^']+)'/.exec(fs.readFileSync(rel('src', 'copy.ts'), 'utf8'))?.[1] ?? ''
  const want = (...ids) => !onlyRows || ids.some((id) => onlyRows.includes(id))
  const secs = (ms) => (ms === null || ms === undefined ? 'never' : (ms / 1000).toFixed(1) + ' s')

  /** What a document was told and what the page keeps, read in the page. */
  const FACTS = ([mark, memory]) => {
    const pre = document.getElementById('pre')
    const line = pre ? pre.querySelector('.pre-again') : null
    const state = history.state
    let kept = null
    try {
      kept = sessionStorage.getItem(memory)
    } catch (e) {
      kept = 'not to be read'
    }
    const ui = document.getElementById('ui')
    const told = (e) => {
      const c = e.cloneNode(true)
      for (const b of c.querySelectorAll('button')) b.remove()
      return c.textContent.trim()
    }
    const said = ui ? [...ui.querySelectorAll('[role="status"], [role="alert"], p')].map(told).filter(Boolean) : []
    const canvas = document.querySelector('canvas')
    return {
      ready: document.readyState,
      loader: pre ? (pre.hidden ? 'hidden' : 'up') : 'gone',
      marked: !!(pre && pre.dataset.again !== undefined),
      line: line ? getComputedStyle(line).display !== 'none' : false,
      name: window.name,
      record: mark && state && typeof state === 'object' && mark in state ? state[mark] : null,
      state: (() => {
        try {
          return JSON.stringify(state ?? null)
        } catch (e) {
          return 'not to be read'
        }
      })(),
      memory: kept,
      href: location.href,
      cannot: document.documentElement.dataset.cannot ?? null,
      first: document.documentElement.dataset.firstPicture ?? '',
      words: said[0] ?? '',
      live: !!(canvas && canvas.hasAttribute('data-live')),
      shows: window.__shows ? [...window.__shows] : null,
    }
  }
  const tells = (f) => (f.marked ? `told that the page loaded it (the loader's line for it ${f.line ? 'shown' : 'not shown'})` : f.loader === 'gone' ? 'not told (no loader in it)' : 'not told')
  const holds = (f) => `window name "${f.name}", record in the entry ${f.record === null ? 'none' : 'there'}, time of a load kept ${f.memory === null ? 'none' : 'there'}`
  const at = (f) => f.href.replace(/^https?:\/\/[^/]+/, '')
  const isGlobe = (f) => !!f && f.loader === 'gone' && f.live && f.cannot === null
  /** The browser takes the picture away, by its own means for it. */
  const LOSE = () => void document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()

  const open = async () => {
    const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1 })
    const page = await context.newPage()
    const log = listen(page, url)
    await log.ready
    return { context, page, log }
  }
  /** Read when the document's first script has run: the page is past its last line. A document on its way out is read again. */
  const facts = async (page) => {
    for (let i = 0; ; i++) {
      try {
        await page.waitForFunction(() => document.readyState !== 'loading', null, { timeout: 60000 })
        return await page.evaluate(FACTS, [MARK, MEMORY])
      } catch (e) {
        if (i >= 5) throw e
        await sleep(300)
      }
    }
  }
  /** A load by the visitor's hand: the browser's own reload. */
  const byHand = async (page) => {
    await page.reload({ waitUntil: 'commit' })
    return facts(page)
  }
  const waitFor = (page, what, test, ms) =>
    until(what, async () => test(await facts(page).catch(() => null)), ms, 500).then(
      () => true,
      () => false,
    )
  const globe = (page) => waitFor(page, 'the globe', isGlobe, 300000)
  /** The first live picture is in, under the loader: from here the browser can take the drawing away. */
  const drawing = (page) => waitFor(page, 'the first live picture', (f) => !!f && f.first === '1', 300000)

  if (want('M5.1')) {
    const { context, page } = await open()
    await page.goto(url, { waitUntil: 'commit' })
    await facts(page)
    // Set by the tool in the tab, as another page could have set it before this one came into the window.
    await page.evaluate(() => void (window.name = 'again:again:kept'))
    const a = await byHand(page)
    const b = await byHand(page)
    await context.close()
    row('M5', 'M5.1', 'a window name that another page could set, again:again:kept, and two loads by hand: neither is told that the page loaded it, and the name is left alone', 'not told, twice; the name again:again:kept after both', `first load: ${tells(a)}, name "${a.name}"; second load: ${tells(b)}, name "${b.name}"`, !a.marked && !b.marked && a.name === 'again:again:kept' && b.name === 'again:again:kept', { a, b })
  }

  if (want('M5.2')) {
    const { context, page } = await open()
    await page.goto(url, { waitUntil: 'commit' })
    await facts(page)
    // The opener's entry carries a record, written by the tool as the page's recovery writes one: the worst moment to be opened from.
    if (MARK) await page.evaluate((mark) => history.replaceState({ [mark]: Date.now() }, ''), MARK)
    const [opened] = await Promise.all([context.waitForEvent('page'), page.evaluate((u) => void window.open(u, 'again:from-opener'), url)])
    const f = await facts(opened)
    const opener = await facts(page)
    await context.close()
    row('M5', 'M5.2', `a page opened from this one into a window named again:from-opener${MARK ? ', while the opener carries a record' : ''}: the opened page is not told that the page loaded it, and uses nothing up`, `not told; its name again:from-opener${MARK ? '; the record still with the opener' : ''}`, `the opened page: ${tells(f)}, ${holds(f)}; the opener: record in its entry ${opener.record === null ? 'none' : 'there'}`, !f.marked && f.name === 'again:from-opener' && f.record === null && (!MARK || opener.record !== null), { f, opener })
  }

  for (const [id, query, what] of [
    ['M5.3', '?mode=probe', "the probe's page"],
    ['M5.4', '?mode=capture', 'a capture page'],
    ['M5.5', '?detail=first', 'a page held at its first files'],
  ]) {
    if (!want(id)) continue
    const { context, page } = await open()
    await page.goto(url + query, { waitUntil: 'commit' })
    await facts(page)
    // Both ways a mark was ever carried, set by the tool: before the window's name, and as a record in the entry.
    await page.evaluate((mark) => {
      window.name = 'again:kept'
      if (mark) history.replaceState({ [mark]: Date.now() }, '')
    }, MARK)
    const f = await byHand(page)
    await context.close()
    row('M5', id, `${what} (${query}) that finds a mark: it is not told, and uses none up`, `no loader, not told; the name again:kept${MARK ? ' and the record both' : ''} still there`, `${tells(f)}, ${holds(f)}`, !f.marked && f.loader === 'gone' && f.name === 'again:kept' && (!MARK || f.record !== null), { f })
  }

  if (want('M5.6', 'M5.7')) {
    const { context, page, log } = await open()
    await page.goto(url, { waitUntil: 'commit' })
    const whole = await globe(page)
    const before = await facts(page)
    const docs = log.docs
    const t0 = Date.now()
    if (whole) await page.evaluate(LOSE)
    const came = whole && (await until('the page to load itself', () => log.docs > docs, 30000, 50).then(() => true, () => false))
    const took = Date.now() - t0
    const a = await facts(page)
    row(
      'M5',
      'M5.6',
      'the recovery of the page itself after a lost drawing: the document it loads is told so, and uses the mark up',
      `one load by the page itself, ${secs(WAIT_MS)} after the loss or a little later; that document told, the loader's line for it shown; no record left in its entry; the window's name as it was; the time of the load kept`,
      `${whole ? '' : 'the globe did not come in 300 s; '}before the loss: ${tells(before)}, ${holds(before)}; ${came ? `the page loaded itself ${secs(took)} after the loss, at ${at(a)}` : 'the page did not load itself in 30 s'}; that document: ${tells(a)}, ${holds(a)}`,
      !before.marked && before.record === null && came && a.marked && a.line && a.record === null && a.name === before.name && a.memory !== null,
      { before, a, took },
    )
    const b = await byHand(page)
    row('M5', 'M5.7', 'a reload by hand right after that load is not told that the page loaded it', 'not told; no record in the entry', `${tells(b)}, ${holds(b)}`, !b.marked && b.record === null, { b })
    await context.close()
  }

  if (want('M5.8', 'M5.9')) {
    const { context, page, log } = await open()
    await page.goto(url, { waitUntil: 'commit' })
    const whole = await globe(page)
    const before = await facts(page)
    // The load the page asks for is answered with no content: a browser then drops the load without a word, and the
    // document stands. Everything else the page asks for is answered as it is.
    const nav = { asked: 0, at: null }
    await page.route('**/*', async (route) => {
      const r = route.request()
      if (r.isNavigationRequest() && r.frame() === page.mainFrame()) {
        nav.asked++
        if (nav.at === null) nav.at = Date.now()
        return route.fulfill({ status: 204, body: '' })
      }
      return route.continue()
    })
    const docs = log.docs
    if (whole) await page.evaluate(LOSE)
    await until('the page to ask for its load', () => nav.at !== null, WAIT_MS + ANSWER_MS + 20000, 20).catch(() => undefined)
    // The words are watched for as long as the page gives its load, and 10 s more.
    const WATCH = LOAD_MS + 10000
    const end = (nav.at ?? Date.now()) + WATCH
    let wordsAt = null
    let f = null
    while (Date.now() < end && wordsAt === null) {
      f = (await page.evaluate(FACTS, [MARK, MEMORY]).catch(() => null)) ?? f
      if (f && f.cannot !== null && f.words) wordsAt = Date.now()
      else await sleep(100)
    }
    f = (await page.evaluate(FACTS, [MARK, MEMORY]).catch(() => null)) ?? f
    await page.unroute('**/*')
    const after = wordsAt !== null && nav.at !== null ? wordsAt - nav.at : null
    row(
      'M5',
      'M5.8',
      'a recovery load that does not happen (the browser is answered with no content and drops the load): the page says its words, and nothing of the try is left',
      `the words "${WORDS}" within ${secs(LOAD_MS)} of the asking, in the document that asked; no time of a load kept, no record in the entry, the address and the window's name as before the loss`,
      `${whole ? '' : 'the globe did not come in 300 s; '}${nav.at === null ? 'the page asked for no load' : `the page asked for its load ${nav.asked} time(s)`}; ${log.docs === docs ? 'no new document' : `${log.docs - docs} new document(s)`}; words ${f && f.words ? `"${f.words}"` : 'none'}${after !== null ? ` ${secs(after)} after the asking` : ` in the ${secs(WATCH)} watched`}; ${f ? `${holds(f)}; address ${at(f)} (before the loss: ${at(before)})` : 'the page could not be read'}`,
      nav.at !== null && log.docs === docs && after !== null && after <= LOAD_MS + 1500 && !!f && f.words === WORDS && f.memory === null && f.record === null && f.href === before.href && f.name === before.name,
      { before, f, nav, after },
    )
    if (want('M5.9')) {
      const c = await byHand(page)
      const drawn = await drawing(page)
      const docs2 = log.docs
      const t1 = Date.now()
      if (drawn) await page.evaluate(LOSE)
      const came = drawn && (await until('the page to load itself', () => log.docs > docs2, 30000, 50).then(() => true, () => false))
      const took = Date.now() - t1
      const d = await facts(page).catch(() => null)
      row(
        'M5',
        'M5.9',
        `a later visit after that try, a load by hand and a loss in it ${nav.at === null ? '' : `${secs(t1 - nav.at)} after the try `}(a second loss counts within ${secs(SOON_MS)}): the load is not told that the page loaded it, and the loss is answered as a first loss`,
        'the load by hand not told; after the loss one load by the page itself, and that document told',
        `the load by hand: ${tells(c)}, ${holds(c)}; ${drawn ? '' : 'no live picture came in 300 s; '}after the loss: ${came ? `the page loaded itself ${secs(took)} later, that document ${d ? tells(d) : 'not to be read'}` : `no load in 30 s, ${d && d.words ? `the words "${d.words}"` : 'no words'}`}`,
        !c.marked && c.record === null && came && !!d && d.marked,
        { c, d, took },
      )
    }
    await context.close()
  }

  if (want('M5.14')) {
    const { context, page } = await open()
    await page.goto(url, { waitUntil: 'commit' })
    await facts(page)
    // Written by the tool into the entry as the page's recovery writes it, beside something else that the entry holds,
    // and the entry then loaded again. The last is the control: the row can see a load that is told.
    const CASES = [
      [`a record ${secs(LOAD_MS + 1000)} old, older than the time a load is given (${secs(LOAD_MS)})`, (now) => now - LOAD_MS - 1000, false],
      ['a record of a clock that is 60.0 s ahead', (now) => now + 60000, false],
      ['a record that is no time', () => 'a word', false],
      ['the control, a record 1.0 s old', (now) => now - 1000, true],
    ]
    const seen = []
    let ok = true
    for (const [what, value, told] of MARK ? CASES : []) {
      await page.evaluate(([mark, at]) => history.replaceState({ [mark]: at, kept: 'by the page' }, ''), [MARK, value(Date.now())])
      const f = await byHand(page)
      seen.push(`${what}: ${tells(f)}, the entry then holds ${f.state}`)
      ok = ok && f.marked === told && f.record === null && f.state === '{"kept":"by the page"}'
    }
    await context.close()
    row(
      'M5',
      'M5.14',
      'the record runs out, and is used up by the document that reads it whether that document shows it or not: a record that is too old, one of a clock that is ahead and one that is no time tell nothing; what the entry holds beside the record is kept',
      'not told, three times; told, for the control; each time the record taken out of the entry and {"kept":"by the page"} left in it',
      MARK ? seen.join('; ') : 'the source names no record in the entry: the row cannot be made',
      MARK ? ok : null,
      { seen },
    )
  }

  if (want('M5.15')) {
    const { context, page, log } = await open()
    // A watcher of the tool, in the page: when the page says its words, the moment and what the page then holds are
    // kept in the tab's memory, where the next document can be asked for them. A document whose own load is held back
    // answers the tool nothing until that load has come (MEASURED on this browser, by the protocol and by the driver).
    await page.addInitScript(`(() => {
      const read = ${FACTS}
      const look = () => {
        try {
          const f = read(${JSON.stringify([MARK, MEMORY])})
          if (f.cannot === null || !f.words) return false
          if (sessionStorage.getItem('tool:said') === null) sessionStorage.setItem('tool:said', JSON.stringify({ at: Date.now(), f }))
        } catch (e) {}
        return true
      }
      new MutationObserver(() => {
        if (look()) return
        const t = setInterval(() => look() && clearInterval(t), 50)
        setTimeout(() => clearInterval(t), 5000)
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-cannot'] })
    })()`)
    await page.goto(url, { waitUntil: 'commit' })
    const whole = await globe(page)
    const before = await facts(page)
    // The load the page asks for is held back for longer than the page gives it, and then let through.
    const HELD = LOAD_MS + 5000
    const nav = { asked: 0, at: null, freed: null }
    await page.route('**/*', async (route) => {
      const r = route.request()
      if (r.isNavigationRequest() && r.frame() === page.mainFrame()) {
        nav.asked++
        if (nav.at === null) {
          nav.at = Date.now()
          await sleep(HELD)
          nav.freed = Date.now()
        }
      }
      return route.continue().catch(() => undefined)
    })
    const docs = log.docs
    if (whole) await page.evaluate(LOSE)
    await until('the page to ask for its load', () => nav.at !== null, WAIT_MS + ANSWER_MS + 20000, 20).catch(() => undefined)
    if (nav.at !== null) await until('the held load to be let through', () => nav.freed !== null, HELD + 5000, 50).catch(() => undefined)
    const came = nav.freed !== null && (await until('the late document', () => log.docs > docs, 30000, 50).then(() => true, () => false))
    const cameAt = Date.now()
    await page.unroute('**/*').catch(() => undefined)
    const late = await facts(page).catch(() => null)
    const said = await page.evaluate(() => JSON.parse(sessionStorage.getItem('tool:said') ?? 'null')).catch(() => null)
    const f = said ? said.f : null
    const after = said && nav.at !== null ? said.at - nav.at : null
    row(
      'M5',
      'M5.15',
      `a recovery load that is held back for ${secs(HELD)}, longer than the page gives it, and then comes: the page says its words in time and takes back what it wrote, and the document that comes late is a load like any other`,
      `the words "${WORDS}" within ${secs(LOAD_MS)} of the asking, in the document that asked (kept there by a watcher of the tool: a document whose load is held answers the tool nothing); with the words no time of a load kept, no record in the entry, the address as before the loss; the late document not told, with no record and no time of a load`,
      `${whole ? '' : 'the globe did not come in 300 s; '}${nav.at === null ? 'the page asked for no load' : `the page asked for its load ${nav.asked} time(s), and it was ${nav.freed === null ? 'not let through' : `let through ${secs(nav.freed - nav.at)} later`}`}; ${f ? `the words "${f.words}" ${secs(after)} after the asking, with them ${holds(f)}, address ${at(f)} (before the loss ${at(before)})` : 'the watcher kept no words'}; ${came ? `the late document came ${secs(cameAt - nav.at)} after the asking at ${late ? `${at(late)}: ${tells(late)}, ${holds(late)}` : 'a page that could not be read'}` : 'no document came in the 30 s after'}`,
      nav.at !== null && !!f && after !== null && after <= LOAD_MS + 1500 && f.words === WORDS && f.memory === null && f.record === null && f.href === before.href && (!came || (!!late && !late.marked && late.record === null && late.memory === null)),
      { before, said, late, nav, came },
    )
    await context.close()
  }

  if (want('M5.10', 'M5.11', 'M5.12', 'M5.13')) {
    // The browser of the other rows is started by its driver with the cache of pages switched off, and the tools' server
    // lets the browser keep nothing. Here the browser has its cache of pages, and the page is served as a host serves it.
    const soft = softwareRenderer()
    const cached = await chromium.launch({ executablePath: findBrowser(), headless: true, ignoreDefaultArgs: ['--disable-back-forward-cache'], args: [...soft.flags, '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--force-color-profile=srgb', '--hide-scrollbars', '--mute-audio'], ...(soft.env ? { env: soft.env } : {}) })
    const host = await serveKept(url)
    const side = http.createServer((req, res) => {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end('<!doctype html><title>another page</title><p>another page</p>')
    })
    await new Promise((r) => side.listen(0, '127.0.0.1', r))
    const away = `http://127.0.0.1:${side.address().port}/`
    const same = (a, b) => a.split(/[?#]/)[0] === b.split(/[?#]/)[0]
    try {
      /** In the page: the calls by which it draws are counted, so that a row can say whether the globe is drawn, and not only whether the browser gives frames. */
      const COUNT_DRAWS = () => {
        const gl = window.WebGL2RenderingContext && window.WebGL2RenderingContext.prototype
        if (!gl) return
        for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
          const draw = gl[name]
          gl[name] = function () {
            window.__draws++
            return draw.apply(this, arguments)
          }
        }
      }
      /** A tab that is driven by the browser's own protocol alone: the driver does not follow a page out of the cache of pages. */
      const tab = async () => {
        const context = await cached.newContext({ viewport: SIZE, deviceScaleFactor: 1 })
        const page = await context.newPage()
        const cdp = await context.newCDPSession(page)
        await cdp.send('Page.enable')
        const t = { context, docs: 0, why: [] }
        cdp.on('Page.frameNavigated', (e) => {
          if (!e.frame.parentId) t.docs++
        })
        cdp.on('Page.backForwardCacheNotUsed', (e) => t.why.push(...(e.notRestoredExplanations ?? []).map((x) => `${x.reason} (${x.type})`)))
        // Every pageshow the browser gives a document is kept in it, with what the browser said of it, and every call by
        // which the page hands something to WebGL to be drawn is counted in it.
        await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.__shows = []; addEventListener("pageshow", function (e) { if (e.isTrusted) window.__shows.push(e.persisted) }); window.__draws = 0; (${COUNT_DRAWS})()` })
        t.ask = async (fn, arg = null, wait = false) => {
          const r = await cdp.send('Runtime.evaluate', { expression: `(${fn})(${JSON.stringify(arg)})`, returnByValue: true, awaitPromise: wait })
          if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
          return r.result.value
        }
        t.read = () => t.ask(FACTS, [MARK, MEMORY]).catch(() => null)
        t.wait = (what, test, ms = 300000) =>
          until(what, async () => {
            const f = await t.read()
            return f && f.ready !== 'loading' && test(f) ? f : null
          }, ms, 300).catch(() => null)
        t.go = async (to, test = () => true, ms = 300000) => {
          await cdp.send('Page.navigate', { url: to })
          return t.wait(`the page at ${to}`, (f) => same(f.href, to) && test(f), ms)
        }
        t.reload = async () => {
          const from = t.docs
          await cdp.send('Page.reload')
          await until('the reload', () => t.docs > from, 30000, 50).catch(() => undefined)
        }
        /** Away to another page and back by the browser's history, as its Back button goes. What the document then says of itself, and whether the browser's own pageshow said that it came out of the cache. */
        t.awayAndBack = async (home) => {
          t.why.length = 0
          await t.go(away + 'two', () => true, 30000)
          await sleep(500)
          const h = await cdp.send('Page.getNavigationHistory')
          await cdp.send('Page.navigateToHistoryEntry', { entryId: h.entries[h.currentIndex - 1].id })
          let f = await t.wait('the way back', (g) => same(g.href, home), 20000)
          // A document that came out of the cache says so at once: a little time for it.
          await sleep(1000)
          f = (await t.read()) ?? f
          return { f, cache: !!(f && f.shows && f.shows.includes(true)), why: [...new Set(t.why)] }
        }
        return t
      }
      /**
       * Whether the page lives: the frames the browser gives it and the calls by which the page draws, counted for 1 s
       * at least and, on a renderer that is slow, until three frames were given, for 20 s at most.
       */
      const ALIVE = () =>
        new Promise((done) => {
          let frames = 0
          const t0 = performance.now()
          const d0 = window.__draws
          const tick = () => {
            frames++
            const ms = performance.now() - t0
            if (ms < 1000 || (frames < 3 && ms < 20000)) return requestAnimationFrame(tick)
            let lost = null
            try {
              lost = document.querySelector('canvas').getContext('webgl2').isContextLost()
            } catch (e) {}
            done({ frames, ms: Math.round(ms), draws: typeof d0 === 'number' ? window.__draws - d0 : null, lost })
          }
          requestAnimationFrame(tick)
        })
      const state = (f, alive) => `${f ? `${tells(f)}, loader ${f.loader}, ${f.live ? 'canvas live' : 'canvas not live'}, words ${f.words ? `"${f.words}"` : 'none'}, ${holds(f)}` : 'the page could not be read'}${alive ? `; ${alive.frames} frames given in ${(alive.ms / 1000).toFixed(1)} s and ${alive.draws === null ? 'the calls by which the page draws not counted' : `${alive.draws} calls by which the page draws`} in that time, drawing ${alive.lost === false ? 'not lost' : alive.lost === true ? 'lost' : 'not to be read'}` : ''}`
      const asGlobe = (f, alive) => isGlobe(f) && !f.marked && !f.words && f.record === null && !!alive && alive.frames >= 3 && alive.draws > 0 && alive.lost === false
      const reasons = (r) => (r.why.length ? ` (the browser's reasons: ${r.why.join(', ')})` : '')

      // Whether this browser gives a true return at all: two plain pages.
      const plain = await tab()
      await plain.go(away + 'one', () => true, 30000)
      const can = await plain.awayAndBack(away + 'one')
      await plain.context.close()
      say(`  a true return on a plain page: ${can.cache ? 'yes' : 'no'}${reasons(can)}, pageshow ${JSON.stringify(can.f?.shows ?? null)}`)

      const t = await tab()
      const there = await t.go(host.url, isGlobe)
      const back = there ? await t.awayAndBack(there.href) : { f: null, cache: false, why: [] }
      const alive = back.cache ? await t.ask(ALIVE, null, true).catch(() => null) : null
      row(
        'M5',
        'M5.10',
        "a page that comes back out of the browser's cache of pages is shown as what it is, the globe, and is not told that the page loaded it",
        "a pageshow of the browser's own with persisted true; after it the globe, live, at least 3 frames given and the page drawing into them, no loader, not told, no words, no record in the entry",
        `${there ? '' : 'the globe did not come in 300 s; '}a true return on a plain page: ${can.cache ? 'yes' : `no${reasons(can)}`}; on the globe's page: ${back.cache ? `yes (its pageshows: persisted ${back.f.shows.join(', ')})` : `no${reasons(back)}, a new document was made`}; after it: ${state(back.f, alive)}`,
        back.cache ? asGlobe(back.f, alive) : null,
        { can, back, alive },
      )

      if (want('M5.11', 'M5.12', 'M5.13')) {
        // The page's own handlers, under a pageshow made by the tool: first on the globe, whichever way the document came.
        const now = back.cache ? back.f : await t.wait('the globe', isGlobe)
        await t.ask(() => void window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
        await sleep(1500)
        const g = await t.read()
        const alive2 = await t.ask(ALIVE, null, true).catch(() => null)
        row('M5', 'M5.11', 'the same under a pageshow that the tool makes and hands to the window (persisted true), on the globe: nothing changes', 'the globe, live, at least 3 frames given and the page drawing into them, not told, no words, no record in the entry', `${now ? '' : 'the globe did not come in 300 s; '}${state(g, alive2)}`, asGlobe(g, alive2), { g, alive2 })

        if (want('M5.12', 'M5.13')) {
          // A page whose drawing is lost and which waits to load itself, under the same made pageshow: it began no document, and stays.
          const docs = t.docs
          await t.ask(LOSE)
          await sleep(500)
          await t.ask(() => void window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
          const saidAt = Date.now()
          const s = await t.wait('the words', (f) => f.cannot !== null && !!f.words, 5000)
          const took = Date.now() - saidAt
          await sleep(WAIT_MS + ANSWER_MS + 3000)
          const s2 = await t.read()
          row(
            'M5',
            'M5.12',
            `a page whose drawing is lost and which waits to load itself, under a pageshow that the tool makes (persisted true) 0.5 s after the loss: it stays, with its words, and writes nothing`,
            `the words "${WORDS}" at once; no load by the page in the ${secs(WAIT_MS + ANSWER_MS + 3000)} after; no record in the entry, no time of a load kept`,
            `${s ? `the words "${s.words}" ${secs(took)} after the pageshow` : 'no words in 5 s'}; ${t.docs === docs ? 'no new document' : `${t.docs - docs} new document(s)`}; ${s2 ? holds(s2) : 'the page could not be read'}`,
            !!s && s.words === WORDS && t.docs === docs && !!s2 && s2.record === null && s2.memory === null && s2.words === WORDS,
            { s, s2, took },
          )

          if (want('M5.13')) {
            // A load the page made by itself, come to its globe, left for another page and come back to.
            await t.reload()
            const drawn = await t.wait('the first live picture', (f) => f.first === '1')
            const from = t.docs
            if (drawn) await t.ask(LOSE)
            const again = drawn ? await t.wait('the page to load itself', (f) => t.docs > from, 30000) : null
            const whole = again ? await t.wait('the globe', isGlobe) : null
            const ret = whole ? await t.awayAndBack(whole.href) : null
            const h = ret ? ret.f : null
            row(
              'M5',
              'M5.13',
              'a load the page made by itself, come to its globe, left for another page and come back to, is not told a second time',
              'the document of that load told once; after the return not told, no record in the entry',
              `${again ? `the load by the page itself: ${tells(again)}` : drawn ? 'the page did not load itself in 30 s' : 'no live picture came in 300 s'}; ${ret ? `the return came ${ret.cache ? "out of the browser's cache of pages" : `as a new document${reasons(ret)}`}: ${h ? `${tells(h)}, ${holds(h)}` : 'not to be read'}` : whole === null && again ? 'the globe did not come in 300 s' : 'no return was made'}`,
              !!again && again.marked && !!h && !h.marked && h.record === null,
              { again, ret },
            )
          }
        }
      }
      await t.context.close().catch(() => undefined)
    } finally {
      await cached.close().catch(() => undefined)
      await host.close()
      await new Promise((r) => {
        side.close(r)
        side.closeAllConnections?.()
      })
    }
  }
}

/**
 * In the page, before its own scripts: every picture that is drawn is kept, once, when the browser gives the next frame.
 * A picture is a frame in which the page drew into its canvas. The renderer is handed the camera only when the camera
 * has changed, so what is counted are the calls by which the page draws; each call notes the buffer, the window, the
 * visitor's turn and the time of the page's clock as they are while it draws, and the camera is the one that was handed
 * last. The rows M3 and M6 read these pictures.
 */
const KEEP = () => {
  const P = window.__p
  if (!P || P.frames) return
  P.frames = []
  P.phase = 'load'
  P.drawn = 0
  P.at = null
  const G = window.WebGL2RenderingContext
  if (G) {
    for (const call of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) {
      const draw = G.prototype[call]
      if (typeof draw !== 'function') continue
      G.prototype[call] = function (...a) {
        const canvas = this.canvas
        if (canvas && canvas.isConnected) {
          const look = window.liveLook
          P.drawn++
          P.at = { w: innerWidth, h: innerHeight, bw: this.drawingBufferWidth, bh: this.drawingBufferHeight, turn: look ? look.yaw : null, held: look ? look.held : null, t: performance.now() }
        }
        return draw.apply(this, a)
      }
    }
  }
  let last = 0
  const tick = () => {
    if (P.drawn !== last && P.view && P.at) {
      last = P.drawn
      const pre = document.getElementById('pre')
      const m = P.view
      P.frames.push({
        phase: P.phase,
        pre: pre ? (pre.hidden ? 'hidden' : pre.dataset.pre || 'up') : 'gone',
        w: P.at.w,
        h: P.at.h,
        bw: P.at.bw,
        bh: P.at.bh,
        yaw: (Math.atan2(m[2], m[10]) * 180) / Math.PI,
        turn: P.at.turn,
        held: P.at.held,
        t: P.at.t,
      })
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/**
 * M3. A resize while the view is turned. Every picture the page draws is kept, in the page, from the first: the size of
 * the buffer it was drawn into, the yaw of the camera handed to WebGL, the visitor's turn, whether the loader stood.
 * A. The width of the window goes over the upright branch (src/app/framing.ts, `narrowAspect`) one CSS pixel at a
 * time, there and back: at rest, and with a turn that a press holds. At a device pixel ratio of 1, 1.5, 2 and 3. The
 * size is set by the driver's means for the window of a page (the browser tells the page of a resize); the press is
 * the browser's own mouse. The quality is held at `high` by the page's own query, as a fast device holds it: on a
 * renderer as slow as a tool's the page on automatic goes down to `low` within its first pictures, and the buffer is
 * then the window's own size at every ratio.
 * B. Two windows on automatic, with nothing resized and nothing touched: the page changes the size of its buffer by
 * itself as it finds its quality, and the picture must not step when it does. One window lies just under the branch,
 * at a ratio of 2: its buffer of the middle level, each side rounded, lies over it. The other lies just over the
 * branch, at a ratio of 1.75: its buffer of the first level lies under it. Such a row counts only if a buffer that
 * lies across the branch from its window was drawn into; otherwise it is unknown.
 * The side of the branch a picture stands on is promised to be the page's own: the window's width over its height, and
 * not the buffer's, whose two sides are rounded each for itself and lie across the branch from the window at some
 * widths and levels of the quality. Both kinds of row hold the page to that: a step between two pictures of one window, or of
 * two windows on one side of the branch, is a step the page must not make.
 * Every picture is written to m3-frames.txt beside the table.
 */
async function m3(browser, url) {
  const framing = fs.readFileSync(rel('src', 'app', 'framing.ts'), 'utf8')
  const BRANCH = Number(/narrowAspect: ([\d.]+)/.exec(framing)?.[1])
  const OWN = Number(/narrowYawDeg: ([\d.]+)/.exec(framing)?.[1])
  const live = JSON.parse(fs.readFileSync(rel('config', 'showcase.json'), 'utf8')).live
  const LIMIT = Number(live.orbitYawDeg)
  const CAPS = Object.entries(live.quality).map(([id, q]) => `${id} ${q.pixelRatioCap}`).join(', ')
  if (!(BRANCH > 0 && OWN > 0 && LIMIT > 0)) throw new Error('M3: the branch, its own turn and the limit of a turn are not where the tool reads them')
  // 532 px high: the branch lies at 319.2 px of width.
  const HIGH = 532
  const WIDTHS = [316, 317, 318, 319, 320, 321, 322]
  const TOL = 0.02
  const upright = (w, h) => w / h < BRANCH
  const want = (id) => !onlyRows || onlyRows.includes(id)
  /** The side of the branch a picture is promised to stand on: its window's own. */
  const side = (f) => (upright(f.w, f.h) ? 'upright' : 'wide')
  /** The side its buffer lies on by its own aspect, the two sides rounded each for itself. */
  const drawn = (f) => (upright(f.bw, f.bh) ? 'upright' : 'wide')
  const lines = [
    `M3: every picture drawn, on ${dist}`,
    `the branch: an aspect under ${BRANCH} is upright and adds ${OWN} degrees of its own at the front, less by the square of the turn's share of ${LIMIT} degrees (src/app/framing.ts)`,
    `the buffer is the window times the smaller of the device pixel ratio and the cap of the quality (${CAPS}), each side rounded (src/app/app.ts)`,
    'promised: a picture stands on the side of the branch that its window is on (column page), whatever side its buffer lies on by its own aspect (column buffer)',
    '',
  ]
  const list = (frames) => {
    lines.push('  phase   loader  window    buffer      aspect   buffer    page          turn       yaw      step')
    frames.forEach((f, i) => {
      const before = i > 0 ? frames[i - 1] : null
      lines.push(`  ${f.phase.padEnd(7)} ${String(f.pre).padEnd(7)} ${`${f.w}x${f.h}`.padEnd(9)} ${`${f.bw}x${f.bh}`.padEnd(11)} ${(f.bw / f.bh).toFixed(5)}  ${drawn(f).padEnd(8)}  ${side(f).padEnd(8)} ${deg(f.turn).padStart(8)} ${deg(f.yaw).padStart(9)} ${before ? deg(Math.abs(f.yaw - before.yaw)).padStart(9) : ''}`)
    })
    lines.push('')
  }

  const kept = (page) => page.evaluate(() => window.__p.frames.length)
  const phase = (page, name) => page.evaluate((n) => void (window.__p.phase = n), name)
  const more = (page, n, what) => kept(page).then((from) => until(what, async () => (await kept(page)) >= from + n, 240000, 100))
  /** The window gets that width, and two more pictures are waited for: the first of them may have been begun at the width before. */
  const wide = async (page, w) => {
    await page.setViewportSize({ width: w, height: HIGH })
    await more(page, 2, `two pictures at ${w} px`)
  }
  const sweep = async (page) => {
    for (const w of WIDTHS.slice(1)) await wide(page, w)
    for (const w of WIDTHS.slice(0, -1).reverse()) await wide(page, w)
  }
  const open = async (ratio, width, query, high = HIGH) => {
    const context = await browser.newContext({ viewport: { width, height: high }, deviceScaleFactor: ratio })
    const page = await context.newPage()
    await page.addInitScript(hooks)
    await page.addInitScript(KEEP)
    await page.goto(url + query, { waitUntil: 'commit' })
    const up = await until('the loader to go', async () => {
      const s = await read(page)
      return s.pre === 'gone' && s.live
    }, 400000, 500).then(() => true, () => false)
    return { context, page, up }
  }
  /** What a run of pictures says: the largest step of the camera's yaw between two pictures whose windows are on one side of the branch, and the steps where the window goes over it. */
  const part = (frames, wantHeld) => {
    let same = 0
    const cross = []
    for (let i = 1; i < frames.length; i++) {
      const a = frames[i - 1]
      const b = frames[i]
      const step = Math.abs(b.yaw - a.yaw)
      if (side(a) === side(b)) same = Math.max(same, step)
      else cross.push({ step, from: `${a.w}x${a.h}`, to: `${b.w}x${b.h}`, buffers: `${a.bw}x${a.bh} to ${b.bw}x${b.bh}` })
    }
    const turns = frames.map((f) => f.turn ?? 0)
    const turn = turns[0] ?? 0
    const turnMoved = turns.length ? Math.max(...turns) - Math.min(...turns) : 0
    return { n: frames.length, same, cross, turn, turnMoved, own: OWN * Math.max(0, 1 - (turn / LIMIT) ** 2), heldAll: frames.every((f) => !!f.held === wantHeld) }
  }

  let n = 0
  for (const ratio of [1, 1.5, 2, 3]) {
    const id = `M3.${++n}`
    if (!want(id)) continue
    const promise = `device pixel ratio ${ratio}, the quality held at high: the window's width goes from ${WIDTHS[0]} to ${WIDTHS.at(-1)} px and back at ${HIGH} px high, one pixel at a time, at rest and with a turn held by a press: from one picture to the next the camera's yaw steps only where the window's own aspect goes over ${BRANCH}, and there by the rig's own step alone`
    const { context, page, up } = await open(ratio, WIDTHS[0], '?diag=none&quality=high')
    if (!up) {
      row('M3', id, promise, 'the globe, to be measured', 'the globe did not come in 400 s', null)
      await context.close()
      continue
    }
    let broke = null
    try {
      await sleep(1500)
      await phase(page, 'rest')
      await more(page, 2, 'two pictures at rest')
      await sweep(page)
      say(`  ${id}: swept at rest, ${await kept(page)} pictures so far`)
      // The press: the browser's own mouse goes down on the middle of the canvas, moves 80 px to the right, and stays down.
      await phase(page, 'press')
      await press(page, 80, 0, { lift: false })
      // The turn follows the hand with a little ease: the sweep begins when two pictures in a row have the same turn.
      await until('the turn to stand still', async () => {
        const two = await page.evaluate(() => window.__p.frames.filter((f) => f.phase === 'press').slice(-2).map((f) => f.turn))
        return two.length === 2 && Math.abs(two[0] - two[1]) < 1e-9
      }, 240000, 200)
      await phase(page, 'held')
      await more(page, 2, 'two pictures with the turn held')
      await sweep(page)
      await phase(page, 'lifted')
      await page.mouse.up()
    } catch (e) {
      broke = e.message
    }
    const frames = (await page.evaluate(() => window.__p.frames)).filter((f) => f.phase !== 'load')
    await context.close()
    const rest = part(frames.filter((f) => f.phase === 'rest'), false)
    const held = part(frames.filter((f) => f.phase === 'held'), true)
    const cap = frames.length ? frames[0].bw / frames[0].w : NaN
    const tipped = WIDTHS.filter((w) => upright(w, HIGH) !== upright(Math.max(2, Math.round(w * cap)), Math.max(2, Math.round(HIGH * cap))))
    const tell = (p) =>
      `${p.n} pictures; the largest step between two pictures whose windows are on one side of the branch ${deg(p.same)}; where the window goes over the branch ${p.cross.length ? p.cross.map((c) => `${deg(c.step)} (window ${c.from} to ${c.to}, buffer ${c.buffers})`).join(', ') : 'no crossing seen'}; the visitor's turn ${deg(p.turn)}, changed by ${deg(p.turnMoved)} at most while the width changed`
    const good = (p) => p.n > 0 && p.same <= TOL && p.cross.length === 2 && p.cross.every((c) => Math.abs(c.step - p.own) <= TOL) && p.turnMoved <= 1e-9
    lines.push(`A. device pixel ratio ${ratio}, ?quality=high: the buffer is ${deg(cap, 3)} times the window${tipped.length ? `; at ${tipped.join(', ')} px the rounding puts the buffer across the branch from its window` : ''}`)
    list(frames)
    row(
      'M3',
      id,
      promise,
      `at rest: 0 between two windows on one side of the branch and ${deg(rest.own)} where the window goes over it (between ${WIDTHS.filter((w) => upright(w, HIGH)).at(-1)} and ${WIDTHS.find((w) => !upright(w, HIGH))} px), once on the way up and once on the way back; with the turn held: 0 on one side and ${deg(held.own)} at it (${OWN} less by the square of the turn's share of ${LIMIT}), twice; the turn itself not changed by the resize; within ${TOL} degrees`,
      `${broke ? `THE MEASURE BROKE OFF: ${broke}; ` : ''}the buffer is ${deg(cap, 3)} times the window${tipped.length ? `, and at ${tipped.join(', ')} px the rounding puts the buffer's own aspect on the other side of the branch from its window's` : ', and the rounding puts no buffer across the branch from its window here'}; at rest: ${tell(rest)}; held: ${tell(held)}`,
      broke ? null : good(rest) && good(held) && held.heldAll && Math.abs(held.turn) > 1,
      { ratio, cap, tipped, rest, held, frames },
    )
  }

  // B. Nothing resized, nothing touched: the page finds its quality by itself, and with it the size of its buffer.
  // One window on each side of the branch; the height is the window's own here, not the one of the sweep.
  for (const [W, TALL, RATIO] of [[319, 532, 2], [323, 538, 1.75]]) {
    const id = `M3.${++n}`
    if (!want(id)) continue
    const own = upright(W, TALL) ? 'upright' : 'wide'
    const promise = `a window of ${W}x${TALL}, whose own aspect ${(W / TALL).toFixed(5)} lies ${own === 'upright' ? 'under' : 'over'} the branch, at a device pixel ratio of ${RATIO}, on automatic, nothing resized and nothing touched: the picture does not step while the page finds its quality and changes the size of its buffer by itself`
    const { context, page, up } = await open(RATIO, W, '?diag=none', TALL)
    if (up) await more(page, 16, 'sixteen pictures after the loader').catch(() => undefined)
    const frames = await page.evaluate(() => window.__p.frames)
    await context.close()
    const runs = []
    const steps = []
    frames.forEach((f, i) => {
      const key = `${f.bw}x${f.bh}`
      const run = runs.at(-1)
      if (run && run.key === key && Math.abs(run.yaw - f.yaw) <= TOL) run.n++
      else runs.push({ key, yaw: f.yaw, side: drawn(f), n: 1 })
      if (i > 0 && Math.abs(f.yaw - frames[i - 1].yaw) > TOL) steps.push({ step: Math.abs(f.yaw - frames[i - 1].yaw), from: `${frames[i - 1].bw}x${frames[i - 1].bh}`, to: key, resized: f.w !== frames[i - 1].w || f.h !== frames[i - 1].h, pre: f.pre })
    })
    // The row shows something only where the page drew into a buffer whose own aspect lies across the branch from the window's.
    const across = runs.some((r) => r.side !== own)
    lines.push(`B. device pixel ratio ${RATIO}, on automatic, the window ${W}x${TALL} throughout`)
    list(frames)
    row(
      'M3',
      id,
      promise,
      `the camera's yaw the same in every picture, within ${TOL} degrees: 0 steps; among the pictures some drawn into a buffer whose own aspect lies across the branch from the window's`,
      `${up ? '' : 'the loader did not go in 400 s; '}${frames.length} pictures, the window ${[...new Set(frames.map((f) => `${f.w}x${f.h}`))].join(', ')} (by its own aspect ${own}); the buffer and the yaw in turn: ${runs.map((r) => `${r.key} (by its own aspect ${r.side}) yaw ${deg(r.yaw)}, ${r.n} picture(s)`).join('; ')}; steps: ${steps.length ? steps.map((s) => `${deg(s.step)} degrees from buffer ${s.from} to ${s.to}${s.resized ? '' : ', the window not resized'}, the loader ${s.pre === 'gone' ? 'gone' : 'still there'}`).join('; ') : 'none'}${across ? '' : '; NO BUFFER ACROSS THE BRANCH FROM THE WINDOW WAS DRAWN INTO'}`,
      up && frames.length > 0 && across ? steps.length === 0 : null,
      { ratio: RATIO, window: `${W}x${TALL}`, own, across, runs, steps, frames },
    )
  }
  fs.mkdirSync(out, { recursive: true })
  fs.writeFileSync(path.join(out, 'm3-frames.txt'), lines.join('\n') + '\n')
}

/**
 * M6. What the titles of tests promised a visitor while a model of the page kept the promise: here the page itself is
 * asked, in the browser. One load of the page as a visitor gets it, at 1280 by 720, watched from its first frame, and
 * one load each at three more widths.
 *   M6.1 the lines of the loader's steps (tests/loader.test.ts, 'the lines of the steps')
 *   M6.2 the number beside the line of the first live pictures (the same file, the measuring)
 *   M6.3 a held drag, picture by picture, and the way back to the front (tests/drag-frames.test.ts, each speed)
 *   M6.4 the same travel turns by the same angle on every page from 783 CSS pixels wide (the same file)
 * Not here, because they have rows of their own: a load the page makes by itself and its line (rows M5), a load that is
 * asked for and never begins (M5.8), a width that changes under a held drag (rows M3), a script that does not come (rows
 * M4). And not here at all: how the loader's words fit a page, the size of its type and where a notice lies.
 */
async function m6(browser, url) {
  const src = (...p) => fs.readFileSync(rel(...p), 'utf8')
  const table = /export const STEPS = \{\n([\s\S]*?)\n\} as const/.exec(src('src', 'loader', 'look.ts'))?.[1] ?? ''
  const STEPS = Object.fromEntries([...table.matchAll(/^ *(\w+): '([^']*)',$/gm)].map((m) => [m[1], m[2].replace(/\\u00b7/g, '\u00b7')]))
  const PROBE = Number(/WEIGHTS = \{[^}]*\bprobe: ([\d.]+)/.exec(src('src', 'loader', 'progress.ts'))?.[1])
  if (!STEPS.frames || !STEPS.probe || Object.keys(STEPS).length < 10 || !(PROBE > 0)) throw new Error('M6: the table of the steps and the weights of the number are not where the tool reads them')
  /** The number that stands beside the first live pictures at the least, as it was ruled; the page's own weights give it. */
  const NEAR = 87
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  /** The seasons of the page (config/showcase.json) as a line names them, and what the page works on between them, which no line names (UNNAMED in src/loader/look.ts). */
  const SEASONS = (JSON.parse(src('config', 'showcase.json')).seasons ?? []).map((n) => n.charAt(0).toUpperCase() + n.slice(1))
  const UNNAMED = /export const UNNAMED = '([^']+)'/.exec(src('src', 'loader', 'look.ts'))?.[1] ?? ''
  if (!SEASONS.length || !UNNAMED || SEASONS.some((n) => n.toLowerCase() === UNNAMED.toLowerCase())) throw new Error('M6: the seasons of the page and the name that no step shows are not where the tool reads them')
  /** Every line of the table as the page may show it: with the season it works on where the table has a place for one, or without. Nothing else is taken in that place. */
  const forms = Object.values(STEPS).flatMap((t) =>
    t.includes('%s') ? [new RegExp(`^${esc(t).replace('%s', `(${SEASONS.map(esc).join('|')})`)}$`), new RegExp(`^${esc(t.replace('%s', '').replace(/ \u00b7 $/, '').trim())}$`)] : [new RegExp(`^${esc(t)}$`)],
  )
  const TIME = /second|minute|moment|wait|almost|nearly|soon/i
  const SHOP = /engine|shader|texture|geometry|decod|upload|compil|off screen|frame|file/i
  const GRADE = /\b(high|medium|low|ultra|final|draft|tier|level|quality|grade|fast|slow|weak|strong)\b/i

  /** In the page, before its own scripts: the line of the step and the number beside it, as they stand at every frame the browser gives while the loader is on the page. */
  const WATCH = () => {
    const P = window.__p
    if (!P || P.lines) return
    P.lines = []
    const tick = () => {
      const pre = document.getElementById('pre')
      if (pre && !pre.hidden) {
        const text = (document.getElementById('pre-step')?.textContent ?? '').trim()
        const n = Number(document.getElementById('pre-n')?.textContent ?? '')
        const last = P.lines[P.lines.length - 1]
        if (last && last.text === text) {
          last.frames++
          last.least = Math.min(last.least, n)
          last.most = Math.max(last.most, n)
        } else P.lines.push({ text, frames: 1, least: n, most: n })
      }
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }
  const open = async (size, query) => {
    const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1 })
    const page = await context.newPage()
    await page.addInitScript(hooks)
    await page.addInitScript(KEEP)
    await page.addInitScript(WATCH)
    await page.goto(url + query, { waitUntil: 'commit' })
    const up = await until('the loader to go', async () => {
      const s = await read(page)
      return s.pre === 'gone' && s.live
    }, 400000, 500).then(() => true, () => false)
    return { context, page, up }
  }
  const now = (page) => page.evaluate(() => performance.now())
  const turn = (page) => page.evaluate(() => (window.liveLook ? { yaw: window.liveLook.yaw, held: window.liveLook.held } : null))
  /** The first picture the page drew after that moment of its own clock. */
  const pictureAfter = (page, t, what, ms = 240000) => until(what, () => page.evaluate((from) => window.__p.frames.find((f) => f.t > from) ?? null, t), ms, 50)
  const told = (lines) => lines.map((l) => `"${l.text}" ${l.least === l.most ? l.least : `${l.least} to ${l.most}`}`).join(' | ')

  // The load a visitor gets, at 1280 by 720.
  const A = await open({ width: 1280, height: 720 }, '?diag=none')
  const lines = await A.page.evaluate(() => window.__p.lines)
  {
    const strange = lines.filter((l) => !forms.some((f) => f.test(l.text)))
    const banned = lines.filter((l) => TIME.test(l.text) || SHOP.test(l.text) || GRADE.test(l.text))
    const named = [...new Set(lines.flatMap((l) => forms.map((f) => f.exec(l.text)?.[1]).filter(Boolean)))]
    const unnamed = lines.filter((l) => new RegExp(`\\b${esc(UNNAMED)}\\b`, 'i').test(l.text))
    row(
      'M6',
      'M6.1',
      'the loader names every step in plain words, with the season it works on, and none by a time, by a word of the workshop or by a grade of the device: the line of the step as it stands at every frame of a whole load at 1280 by 720',
      `more than 3 different lines; every one a line of the table in src/loader/look.ts (${Object.keys(STEPS).length} lines), with one of the page's seasons (${SEASONS.join(', ')}) where the table has a place for one and nothing else in that place; no line that names the ${UNNAMED}; a season named at least once; no line with a word of time or nearness, of the workshop, or of a grade`,
      `${A.up ? '' : 'THE LOADER DID NOT GO IN 400 s; '}${lines.length} lines in turn, each with the number beside it: ${told(lines)}; not of the table: ${strange.length ? strange.map((l) => `"${l.text}"`).join(', ') : 'none'}; with a banned word: ${banned.length ? banned.map((l) => `"${l.text}"`).join(', ') : 'none'}; naming the ${UNNAMED}: ${unnamed.length ? unnamed.map((l) => `"${l.text}"`).join(', ') : 'none'}; named: ${named.join(', ') || 'nothing'}`,
      A.up ? lines.length > 3 && strange.length === 0 && banned.length === 0 && unnamed.length === 0 && named.length > 0 : null,
      { lines, named, unnamed },
    )
  }
  {
    // The line of the first live pictures. A load that stays at its first level may never show it: then a second load
    // with the quality held (the page's own query) is watched, in which the page measures nothing and says that line.
    let seen = lines
    let how = 'the load on automatic'
    if (!seen.some((l) => l.text === STEPS.frames)) {
      const B = await open({ width: 640, height: 360 }, '?diag=none&quality=high')
      seen = await B.page.evaluate(() => window.__p.lines)
      how = `a second load at 640 by 360 with the quality held at high (the load on automatic did not show the line: ${told(lines.filter((l) => l.text === STEPS.probe))})`
      await B.context.close()
    }
    const near = seen.filter((l) => l.text === STEPS.frames)
    const measuring = seen.filter((l) => l.text === STEPS.probe || l.text === STEPS.frames)
    row(
      'M6',
      'M6.2',
      `wherever the loader says "${STEPS.frames}" the number beside it is ${NEAR} or more, and that line is seen`,
      `the line seen at least once, and the least number beside it ${NEAR} or more (the page's own weights: the measuring is ${PROBE} of the number, so ${Math.floor(100 * (1 - PROBE) + 1e-9)} stands before it begins)`,
      `${how}: ${near.length ? near.map((l) => `"${l.text}" in ${l.frames} frame(s), the number ${l.least} to ${l.most}`).join('; ') : `"${STEPS.frames}" was not seen`}; the measuring by its names: ${told(measuring) || 'not seen'}`,
      near.length > 0 && near.every((l) => l.least >= NEAR) && Math.floor(100 * (1 - PROBE) + 1e-9) >= NEAR,
      { near, measuring },
    )
  }

  /** A press 200 px right of the middle and a pull to the left, 20 px a move: the visitor's turn after every 100 px. */
  const pull = async (page) => {
    const [cx, cy] = await middle(page)
    const x0 = cx + 200
    const on = await page.evaluate(([x, y]) => document.elementFromPoint(x, y) === document.querySelector('canvas'), [x0, cy])
    const from = await turn(page)
    await page.mouse.move(x0, cy)
    await page.mouse.down()
    const yaws = []
    for (let px = 20; px <= 400; px += 20) {
      await page.mouse.move(x0 - px, cy)
      if (px % 100 === 0) yaws.push(Math.abs((await turn(page))?.yaw ?? NaN))
    }
    await page.mouse.up()
    return { on, from: from ? from.yaw : null, yaws }
  }
  /** The angles ruled for 100, 200, 300 and 400 px on a page from 783 CSS pixels wide (tests/drag-frames.test.ts). */
  const RULED = [7.4537, 14.9074, 22.0235, 27.6483]
  const four = (yaws) => yaws.map((y) => deg(y)).join(', ')
  const pulls = []

  if (A.up) {
    const page = A.page
    await sleep(1500)
    // The picture at rest, before anything is touched: the camera at the front.
    const front = await pictureAfter(page, await now(page), 'a picture at rest')
    // M6.4 first, on the page nobody has touched: its turn is exactly at the front.
    pulls.push({ width: 1280, ...(await pull(page)) })
    await until('the view to come back to the front', () => page.evaluate((y) => Math.abs(window.__p.frames.at(-1).yaw - y) < 0.01 && Math.abs(window.liveLook.yaw) < 0.01, front.yaw), 300000, 200).catch(() => undefined)

    // M6.3: a press at the middle, eight moves of 20 px to the left, the mouse held, then let go.
    const [cx, cy] = await middle(page)
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    const moves = []
    let broke = null
    let held = []
    let back = null
    let lifted = null
    let free = null
    try {
      for (let k = 1; k <= 8; k++) {
        await page.mouse.move(cx - 20 * k, cy)
        const at = await now(page)
        const asked = await turn(page)
        const pic = await pictureAfter(page, at, `a picture after move ${k}`)
        moves.push({ px: 20 * k, asked: asked.yaw, held: asked.held, shown: pic.yaw - front.yaw, ms: pic.t - at })
      }
      let at = await now(page)
      for (let i = 0; i < 3; i++) {
        const pic = await pictureAfter(page, at, 'a picture while the mouse is held')
        held.push({ shown: pic.yaw - front.yaw, held: pic.held })
        at = pic.t
      }
      await page.mouse.up()
      lifted = await now(page)
      free = await turn(page)
      back = await until('the view to come back to the front', () => page.evaluate(([t, y]) => window.__p.frames.find((f) => f.t > t && Math.abs(f.yaw - y) < 0.01) ?? null, [lifted, front.yaw]), 300000, 200).catch(() => null)
    } catch (e) {
      broke = e.message
      await page.mouse.up().catch(() => undefined)
    }
    const shares = moves.map((m) => Math.abs(m.shown) / Math.abs(m.asked))
    const last = moves.at(-1)
    const whole = !!last && held.length === 3 && held.every((h) => h.held && Math.abs(Math.abs(h.shown) - Math.abs(last.asked)) < 0.01)
    const slowest = moves.length ? Math.max(...moves.map((m) => m.ms)) : NaN
    row(
      'M6',
      'M6.3',
      'a held drag with the mouse at 1280 by 720, eight moves of 20 px: the first picture drawn after each move shows at least 90 percent of the turn asked for by then; the whole travel is kept while the mouse is held; and the view comes back to the front when it is let go',
      'after each of the 8 moves the turn of the page itself has grown and the first picture after it shows 0.9 of it or more; 3 more pictures with the mouse held show the whole turn; after the release the camera is within 0.01 degrees of its yaw at rest again (the time a picture takes on this renderer is told, and is no part of the row: 100 ms from a move to its picture is not measured here)',
      `${broke ? `THE MEASURE BROKE OFF: ${broke}; ` : ''}the camera at rest ${deg(front.yaw)}; after each move, the turn asked and the turn the next picture shows: ${moves.map((m) => `${m.px} px ${deg(Math.abs(m.asked))} ${deg(Math.abs(m.shown))}`).join(', ')}; the least share ${shares.length ? deg(Math.min(...shares), 3) : 'none'}; from a move to its picture ${deg(slowest, 0)} ms at the most on this renderer; held: ${held.map((h) => deg(Math.abs(h.shown))).join(', ') || 'no picture'} (${whole ? 'whole' : 'NOT whole'}); let go: held ${free ? free.held : 'unknown'}, ${back ? `back at the front ${deg((back.t - lifted) / 1000, 1)} s after the release (camera ${deg(back.yaw)})` : 'NOT back at the front within 300 s'}`,
      broke ? null : moves.length === 8 && moves.every((m, i) => m.held && Math.abs(m.asked) > (i ? Math.abs(moves[i - 1].asked) : 0)) && shares.every((s) => s >= 0.9) && whole && !!free && free.held === false && !!back,
      { front, moves, held, free, back, lifted },
    )
  } else {
    row('M6', 'M6.3', 'a held drag with the mouse at 1280 by 720', 'the globe, to be measured', 'the loader did not go in 400 s', null)
  }
  await A.context.close()

  for (const width of [783, 1920, 782]) {
    const { context, page, up } = await open({ width, height: 720 }, '?diag=none')
    if (up) {
      await sleep(1500)
      pulls.push({ width, ...(await pull(page)) })
    } else pulls.push({ width, on: false, from: null, yaws: [] })
    await context.close()
  }
  const wide = pulls.filter((p) => p.width >= 783)
  const narrow = pulls.find((p) => p.width === 782)
  const same = (p) => p.on && p.from === 0 && p.yaws.length === 4 && p.yaws.every((y, i) => deg(y) === deg(RULED[i]))
  row(
    'M6',
    'M6.4',
    'pages from 783 CSS pixels wide turn by the same angle for the same travel of the mouse, to the fourth digit, and a narrower page by more: a pull of 400 px on pages 783, 1280 and 1920 px wide, and on one of 782 px',
    `from 783 px wide: ${four(RULED)} degrees at 100, 200, 300 and 400 px, on each page; at 782 px: more than ${deg(RULED[0])} at 100 px`,
    pulls.map((p) => `${p.width} px wide: ${p.yaws.length ? four(p.yaws) : 'the globe did not come'}${p.on ? '' : ' (THE PRESS DID NOT LIE ON THE CANVAS)'}${p.from ? ` (the turn stood at ${deg(p.from)} before the press)` : ''}`).join('; '),
    pulls.every((p) => p.yaws.length === 4) ? wide.length === 3 && wide.every(same) && !!narrow && narrow.on && narrow.yaws[0] > RULED[0] + 0.0005 : null,
    { pulls },
  )
}

/**
 * M7. The hand. Over the picture the pointer is the open hand while a drag can begin and the closed hand while one is
 * held; it is an arrow while the loader stands and on a notice (the owner's ruling on a reader's line: "the pointer stays
 * an arrow over the globe (cursor auto, no grab hand)").
 *
 * A browser draws the pointer that the element under it asks for. The row reads, at a point of the window, which element
 * the browser finds there and the cursor that is computed for it: `default` is the arrow, `grab` the open hand,
 * `grabbing` the closed hand. `auto` leaves the choice to the browser (an arrow over a picture, a text mark over words)
 * and counts as none of the three. The pointer as a screen shows it is not read: this browser has no screen. The mouse
 * is the browser's own. One load, at 960 by 540:
 *   1. the loader stands and nothing of the globe has come (the list of the files is held back);
 *   2. the loader stands over the first picture (the files of one season are held back): at rest and with the mouse pressed;
 *   3. the loader has gone: at rest, with the mouse pressed, after a move of 60 px, after the release;
 *   4. the picture is taken away by the browser's own means and the load that the page then asks for is answered with no
 *      content, so that the page stays with its words: on the still, on the words, and what is computed for the words.
 */
async function m7(browser, url) {
  const source = ['lost.ts', 'mark.ts']
    .map((name) => rel('src', 'app', name))
    .filter((file) => fs.existsSync(file))
    .map((file) => fs.readFileSync(file, 'utf8'))
    .join('\n')
  const number = (name) => Number((new RegExp(`export const ${name} = ([\\d_]+)`).exec(source)?.[1] ?? '0').replaceAll('_', ''))
  const LOAD_MS = number('LOAD_MS') || 10000
  const WAIT_MS = number('WAIT_MS')
  const ANSWER_MS = number('ANSWER_MS')
  const LOSE = () => void document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext()
  /** Whether the notice's sheet in the built page names a button, and the pointer it gives it; the arrow where it names none. */
  const SHEET = fs.readFileSync(path.join(dist, 'index.html'), 'utf8')
  const NAMED = new RegExp(`\\.${SAYS.again}\\{`).test(SHEET)
  const BUTTON = new RegExp(`\\.${SAYS.again}\\{[^}]*cursor:([a-z-]+)`).exec(SHEET)?.[1] ?? 'default'
  /** The element the browser finds at a point of the window, and the pointer computed for it. */
  const AT = ([x, y]) => {
    const e = document.elementFromPoint(x, y)
    if (!e) return { on: 'nothing', cursor: 'none' }
    const kind = typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).join('.') : ''
    return { on: e.id ? '#' + e.id : e.tagName.toLowerCase() + kind, cursor: getComputedStyle(e).cursor }
  }
  const MID = [SIZE.width / 2, SIZE.height / 2]
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1 })
  const page = await context.newPage()
  await page.addInitScript(hooks)
  const list = await holdBack(page, '**/assets/index.json')
  const rest = await holdBack(page, '**/assets/fall/**')
  const seen = []
  const look = async (name, want, point = MID) => {
    const a = await page.evaluate(AT, point)
    const s = await read(page)
    seen.push({ name, want, point, ...a, loader: s.pre, first: s.first, held: s.look ? s.look.held : null, cannot: s.cannot })
    say(`  ${name}: ${a.cursor} on ${a.on} at ${point.join(',')} (${want} expected); loader ${s.pre}, first picture ${s.first || 'no'}, held ${s.look ? s.look.held : 'not read'}`)
  }
  const nav = { asked: 0, at: null }
  let words = null
  let broke = ''
  try {
    await page.goto(url + '?diag=none', { waitUntil: 'commit' })
    await until('the list of the files to be asked for', () => list.asked() > 0)
    await sleep(400)
    await page.mouse.move(...MID)
    await look('the loader stands, nothing of the globe has come', 'default')
    list.release()
    await until('the first picture under the loader', async () => (await read(page)).first === '1' && rest.asked() > 0)
    await sleep(400)
    await look('the loader stands over the first picture', 'default')
    await page.mouse.down()
    await sleep(100)
    await look('the same, the mouse pressed', 'default')
    await page.mouse.up()
    rest.release()
    let goneAt = 0
    await until('the loader to go', async () => {
      const s = await read(page)
      if (s.pre === 'gone' && !goneAt) goneAt = Date.now()
      return goneAt && Date.now() - goneAt > 1500
    })
    await look('the loader has gone', 'grab')
    await page.mouse.down()
    await sleep(100)
    await look('the mouse pressed', 'grabbing')
    const moved = [MID[0] - 60, MID[1]]
    await page.mouse.move(...moved, { steps: 6 })
    await sleep(100)
    await look('moved 60 px to the left, still pressed', 'grabbing', moved)
    await page.mouse.up()
    await sleep(100)
    await look('the mouse lifted', 'grab', moved)
    // The load that the page asks for after the loss is answered with no content: the browser drops it and the page stays.
    await page.route('**/*', async (route) => {
      const r = route.request()
      if (r.isNavigationRequest() && r.frame() === page.mainFrame()) {
        nav.asked++
        if (nav.at === null) nav.at = Date.now()
        return route.fulfill({ status: 204, body: '' })
      }
      return route.continue()
    })
    await page.evaluate(LOSE)
    await until('the page to ask for its load', () => nav.at !== null, WAIT_MS + ANSWER_MS + 20000, 20)
    await until(
      'the words of the page',
      async () => {
        const s = await read(page).catch(() => null)
        return !!s && s.cannot !== null && s.words.length > 0
      },
      LOAD_MS + 10000,
    )
    await sleep(600)
    await page.mouse.move(...MID)
    await look('a notice stands: on the still', 'default')
    words = await page.evaluate((names) => {
      const ui = document.getElementById('ui')
      // The line that is SEEN: the node the sheet names, or the last paragraph with words where a page has no such name.
      // The page's status node, where the words are said to a reader, is not seen and is taken only where nothing else is.
      const texts = (q) => [...ui.querySelectorAll(q)].filter((n) => n.textContent.trim())
      const line = ui ? (ui.querySelector('.' + names.line) ?? texts('p').pop() ?? texts('[role="status"], [role="alert"]')[0] ?? null) : null
      if (!line) return null
      const mid = (el) => {
        const r = el.getBoundingClientRect()
        return [Math.round(r.left + r.width / 2), Math.round(r.top + r.height / 2)]
      }
      const size = (el) => {
        const r = el.getBoundingClientRect()
        return [Math.round(r.width), Math.round(r.height)]
      }
      // The words are the node the sheet names for them, or the line itself; a button beside them is read on its own.
      const e = line.querySelector('.' + names.words) ?? line
      const b = line.querySelector('button')
      return { point: mid(e), size: size(e), text: e.textContent.trim(), cursor: getComputedStyle(e).cursor, button: b ? { point: mid(b), text: b.textContent.trim(), cursor: getComputedStyle(b).cursor } : null }
    }, SAYS)
    if (words) {
      await page.mouse.move(...words.point)
      await look('a notice stands: on its words', 'default', words.point)
      if (words.button) {
        await page.mouse.move(...words.button.point)
        await look('a notice stands: on its button', BUTTON, words.button.point)
      }
    }
    await page.unroute('**/*')
  } catch (e) {
    broke = String(e && e.message ? e.message : e)
  }
  const errors = await read(page)
    .then((s) => s.errors)
    .catch(() => [])
  await context.close()
  const wrong = seen.filter((s) => s.cursor !== s.want)
  const whole = !broke && seen.length === (NAMED ? 10 : 9) && !!words
  /** The words were read where they are seen: their node is larger than a point and its middle lies inside the window. */
  const shown = !!words && words.size[0] > 1 && words.size[1] > 1 && words.point[0] > 0 && words.point[0] < SIZE.width && words.point[1] > 0 && words.point[1] < SIZE.height
  const lacks = NAMED && !!words && !words.button
  row(
    'M7',
    'M7.1',
    "over the picture the pointer is the open hand while a drag can begin and the closed hand while one is held; it is an arrow while the loader stands and on a notice, and on the notice's button the pointer that the notice's sheet gives it",
    `the cursor computed for the element that the browser finds under the pointer: default (the arrow) while the loader stands, at rest and with the mouse pressed; grab (the open hand) when the loader has gone; grabbing (the closed hand) from the press to the release; grab after it; default on the still and on the words of a notice where they are seen (their node larger than a point, its middle inside the window), and default computed for the words themselves; nine readings; and a tenth, on the notice's button, where the sheet of the built page names one (${NAMED ? 'it does' : 'it does not'}): the pointer that sheet gives it (${BUTTON})`,
    `${seen.map((s) => `${s.name}${s.point === MID ? '' : ` (at ${s.point.join(' ')})`}: ${s.cursor} on ${s.on}`).join('; ')}; ${words ? `the words themselves ("${words.text}", ${words.size.join(' by ')} px around ${words.point.join(' ')}${shown ? '' : ': NOT WHERE WORDS ARE SEEN'}): ${words.cursor}` : 'no words were found'}${words?.button ? `; the button itself ("${words.button.text}"): ${words.button.cursor}` : lacks ? '; THE NOTICE HOLDS NO BUTTON' : ''}; the page asked for its load ${nav.asked} time(s) after the loss; errors of the page: ${errors.length ? errors.join(' | ') : 'none'}${broke ? `; THE ROW BROKE OFF: ${broke}` : ''}`,
    wrong.length > 0 || (words && (words.cursor !== 'default' || !shown)) || lacks ? false : whole ? true : null,
    { seen, words, nav, errors, broke, named: NAMED },
  )
}

const ITEMS = { M1: m1, M2: m2, M3: m3, M4: m4, M5: m5, M6: m6, M7: m7, M8: m8, M9: m9 }

const server = await serve({ dist })
const browser = await launch()
let failed = null
try {
  for (const [item, run] of Object.entries(ITEMS)) {
    if (only && !only.includes(item)) continue
    say(`${item} begins on ${dist}`)
    await run(browser, server.url)
  }
} catch (e) {
  failed = e
} finally {
  await browser.close().catch(() => undefined)
  await server.close()
}

const build = fs.existsSync(path.join(dist, 'build.json')) ? JSON.parse(fs.readFileSync(path.join(dist, 'build.json'), 'utf8')) : {}
const lines = [`The promises to a visitor, in a real browser on the built page ${dist} (stamp ${build.engineHash ?? 'none'}), ${new Date().toISOString()}`, '']
for (const r of rows) lines.push(`${r.id}  ${r.ok === null ? 'UNKNOWN' : r.ok ? 'AS EXPECTED' : 'NOT AS EXPECTED'}  ${r.promise}`, `      expected: ${r.expected}`, `      seen:     ${r.seen}`)
const bad = rows.filter((r) => r.ok === false).length
lines.push('', `${rows.length} rows: ${rows.filter((r) => r.ok === true).length} as expected, ${bad} not as expected, ${rows.filter((r) => r.ok === null).length} unknown${failed ? `; THE RUN BROKE OFF: ${failed.message}` : ''}`)
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'table.txt'), lines.join('\n') + '\n')
fs.writeFileSync(path.join(out, 'rows.json'), JSON.stringify(rows, null, 1) + '\n')
console.log('\n' + lines.join('\n'))
if (failed) console.error(failed)
process.exit(failed || bad ? 1 : 0)
