import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { liveRig, roomUnder } from '../src/app/framing'
import { Drag, Look, MotionShake, TOUCH, hearDrag, type Stir } from '../src/app/gestures'
import { Zoom } from '../src/app/zoom'
import { config } from '../src/config'

/**
 * A drag on the live globe, frame by frame (order 669, mend 1). The turn begins with the first frame that is drawn
 * after the first move; nothing waits for the pointer to stop or to slow; while the pointer is down the view shows
 * at least 90 percent of the asked turn within 100 ms at 60 frames a second; the same travel turns by the same angle
 * at every speed; and no way of a drag reaches a change of season.
 *
 * This suite has no browser and no test starts the app. So the page is put together here from the app's own parts
 * (`Look`, `Drag` and the ears of a drag, `hearDrag`, src/app/gestures.ts; `liveRig`, src/app/framing.ts; `Zoom`,
 * src/app/zoom.ts) the way src/app/app.ts puts them together, and the lines of the app that do so are read as they are
 * written, so that an easing or a threshold put between the pointer and the camera there fails here too. The clock is the test's: frames
 * fall every 60th of a second and moves fall where the speed of the hand puts them. The drag is the one a reader of
 * the page made: eight moves of 20 px, 160 px in all, at 100, 1,000 and 4,000 px a second, by mouse and by touch.
 */

const HZ = 60
const MOVES = 8
const STEP_PX = 20
const SPEEDS = [100, 1000, 4000]
const L = config.live
/** The degrees a drag across the whole short side of the page turns the view by (`TURN`, src/app/gestures.ts). */
const TURN = 2 * L.orbitYawDeg * TOUCH.turnShare

type Kind = 'mouse' | 'touch'
const SCREENS: [string, Kind, number, number][] = [
  ['a mouse at 1280 x 720', 'mouse', 1280, 720],
  ['a mouse at 1920 x 1080', 'mouse', 1920, 1080],
  ['a finger at 390 x 844', 'touch', 390, 844],
]

interface Ev {
  type: 'down' | 'move' | 'up'
  pointerType: Kind
  pointerId: number
  isPrimary: boolean
  button: number
  clientX: number
  clientY: number
  /** In ms, as a browser gives it. */
  timeStamp: number
  coalesced?: Ev[]
}

const app = readFileSync('src/app/app.ts', 'utf8')
const gestures = readFileSync('src/app/gestures.ts', 'utf8')
/** The app's ears of a drag, as they are written (`hearDrag`, src/app/gestures.ts). */
const EARS = gestures.slice(gestures.indexOf('export function hearDrag('))

/** A canvas that takes pointer events as a browser hands them over. */
class Canvas extends EventTarget {
  captured: number[] = []
  setPointerCapture(id: number): void {
    this.captured.push(id)
  }
}

/** The live page, as src/app/app.ts puts it together: the canvas's ears for one pointer, and the camera of a frame. */
const page = (width: number, height: number) => {
  const look = new Look()
  const drag = new Drag(look)
  const zoom = new Zoom()
  const aspect = width / height
  const under = roomUnder(height, null, width)
  const stirs: Stir[] = []
  // The ears are the app's own, handed what the app hands them: whether a drag may begin, the short side, the stir.
  const canvas = new Canvas()
  hearDrag(canvas as unknown as HTMLCanvasElement, drag, { open: () => true, short: () => Math.min(width, height), stirred: (s) => stirs.push(s) })
  const hear = (e: Ev): void => {
    const event = Object.assign(new Event(e.type === 'down' ? 'pointerdown' : e.type === 'move' ? 'pointermove' : 'pointerup'), {
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      isPrimary: e.isPrimary,
      button: e.button,
      clientX: e.clientX,
      clientY: e.clientY,
      getCoalescedEvents: () => e.coalesced ?? [],
    })
    Object.defineProperty(event, 'timeStamp', { value: e.timeStamp })
    canvas.dispatchEvent(event)
  }
  const frame = (dt: number) => {
    look.tick(dt)
    zoom.tick(dt, false)
    return zoom.rig(liveRig(aspect, look.yaw, look.pitch, under, null), aspect, height, null)
  }
  return { look, drag, zoom, stirs, hear, frame, perPx: TURN / Math.min(width, height), down: () => look.held }
}

interface Shown {
  /** The time of the frame, in seconds. */
  t: number
  /** How far the camera of that frame is turned from the camera at rest, in degrees. */
  turn: number
  held: boolean
}
interface Asked {
  /** The time of the move, in seconds. */
  t: number
  /** The turn all moves up to this one ask for, in degrees. */
  turn: number
}

/**
 * One drag to the left of `MOVES` moves of `STEP_PX` at `speed` px a second, held `hold` seconds and let go. Frames
 * fall at every 60th of a second; the press falls `lead` seconds after a frame. `together` hands the moves that fall
 * between two frames over as one event with its coalesced list, as a browser does once a frame; without it each move
 * is heard when it happens. `near` turns the wheel to its nearest stop first.
 */
const dragOn = (kind: Kind, width: number, height: number, speed: number, o: { together?: boolean; lead?: number; hold?: number; near?: boolean; after?: number } = {}) => {
  const p = page(width, height)
  let k = 0
  const frames: Shown[] = []
  const rest = p.frame(0).yawDeg
  if (o.near) {
    p.zoom.ask(100)
    for (let i = 0; i < 240; i++) p.frame(1 / HZ)
    expect(p.zoom.share).toBe(1)
  }
  const restNow = p.frame(0).yawDeg
  expect(restNow).toBe(rest)
  const t0 = 4 / HZ + (o.lead ?? 0.004)
  const base = { pointerType: kind, pointerId: 7, isPrimary: true, button: 0, clientY: height / 2 }
  const x0 = width / 2 + 80
  const events: Ev[] = [{ ...base, type: 'down', clientX: x0, timeStamp: t0 * 1000 }]
  const asked: Asked[] = []
  for (let i = 1; i <= MOVES; i++) {
    const t = t0 + (i * STEP_PX) / speed
    events.push({ ...base, type: 'move', clientX: x0 - i * STEP_PX, timeStamp: t * 1000 })
    asked.push({ t, turn: i * STEP_PX * p.perPx })
  }
  const last = asked[asked.length - 1]!.t
  const upAt = last + (o.hold ?? 1)
  events.push({ ...base, type: 'up', clientX: x0 - MOVES * STEP_PX, timeStamp: upAt * 1000 })
  const end = upAt + (o.after ?? 4)
  let next = 0
  for (k = 1; k / HZ <= end; k++) {
    const t = k / HZ
    const due: Ev[] = []
    while (next < events.length && events[next]!.timeStamp / 1000 <= t) due.push(events[next++]!)
    if (o.together) {
      const moves = due.filter((e) => e.type === 'move')
      for (const e of due.filter((e) => e.type === 'down')) p.hear(e)
      if (moves.length) p.hear({ ...moves[moves.length - 1]!, coalesced: moves })
      for (const e of due.filter((e) => e.type === 'up')) p.hear(e)
    } else for (const e of due) p.hear(e)
    frames.push({ t, turn: p.frame(1 / HZ).yawDeg - rest, held: p.down() })
  }
  return { p, frames, asked, t0, upAt, rest }
}

const EVERY: { name: string; kind: Kind; width: number; height: number; speed: number; together: boolean }[] = []
for (const [name, kind, width, height] of SCREENS) for (const speed of SPEEDS) for (const together of [false, true]) EVERY.push({ name: `${name}, ${speed} px a second${together ? ', moves handed over once a frame' : ''}`, kind, width, height, speed, together })

describe('a drag on the live globe, in frames', () => {
  it('is put together here as the app puts it together', () => {
    // The ears of the canvas.
    expect(app).toContain("  const hand = hearDrag(canvas, drag, { open: () => !gone && playing === 'live', short: () => Math.min(app.clientWidth, app.clientHeight), stirred: stir })\n")
    expect(EARS).toContain('    if (!ways.open() || !e.isPrimary || e.button !== 0) return\n    pointer = e.pointerId\n    canvas.setPointerCapture(e.pointerId)\n    drag.down(e.clientX, e.clientY, e.timeStamp / 1000, ways.short())\n')
    expect(EARS).toContain("    if (e.pointerId !== pointer) return\n    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []\n    for (const c of events.length ? events : [e]) {\n      const s = drag.move(c.clientX, c.clientY, c.timeStamp / 1000)\n      if (s) ways.stirred(s)\n    }\n")
    // The camera of a frame: the turn as the pointer left it, whole, with nothing between the two.
    expect(app).toContain('      look.tick(dt)\n')
    expect(app).toContain('      zoom.tick(dt, session.reduced)\n      pose = zoom.pose(liveRig(aspect, look.yaw, look.pitch, under(dt), moment), aspect, app.clientHeight || window.innerHeight, moment)\n')
    // Nothing else in the app writes the turn but the start of a film or of the loop, which puts it to the front.
    const writes = app.split('\n').filter((l) => /\blook\.(yaw|pitch)\s*=[^=]/.test(l))
    expect(writes.map((l) => l.trim())).toEqual(['look.yaw = 0', 'look.pitch = 0'])
  })

  it('turns by the degrees the short side of the page gives, with no threshold: one pixel turns the view', () => {
    for (const [name, , width, height] of SCREENS) {
      const p = page(width, height)
      const rest = p.frame(0).yawDeg
      const base = { pointerType: 'mouse' as Kind, pointerId: 1, isPrimary: true, button: 0, clientY: 10 }
      p.hear({ ...base, type: 'down', clientX: 500, timeStamp: 1000 })
      expect(p.frame(1 / HZ).yawDeg, name).toBe(rest)
      p.hear({ ...base, type: 'move', clientX: 499, timeStamp: 1001 })
      expect(p.frame(1 / HZ).yawDeg - rest, name).toBeCloseTo(TURN / Math.min(width, height), 12)
    }
    // What the reader of the page measured for 160 px: 17.89 degrees by mouse at 1280 x 720 and 33.03 by touch at 390 x 844.
    expect((160 * TURN) / 720).toBeCloseTo(17.89, 2)
    expect((160 * TURN) / 390).toBeCloseTo(33.03, 2)
  })

  for (const c of EVERY) {
    it(`${c.name}: the turn begins with the first frame after the first move and is whole in every frame while the pointer is down`, () => {
      const { frames, asked, upAt } = dragOn(c.kind, c.width, c.height, c.speed, { together: c.together })
      // The whole drag lies inside the orbit, so that what is asked can be shown.
      expect(asked[asked.length - 1]!.turn).toBeLessThan(L.orbitYawDeg - 1.5)
      const first = frames.find((f) => f.t >= asked[0]!.t)!
      // No frame before the first move shows a turn, and the first frame after it shows all that was asked by then.
      for (const f of frames) if (f.t < asked[0]!.t) expect(f.turn, `frame at ${f.t}`).toBe(0)
      expect(first.t - asked[0]!.t).toBeLessThanOrEqual(1 / HZ + 1e-9)
      expect(first.turn).toBeGreaterThan(0)
      // Every frame while the pointer is down shows the turn of every move heard before it: nothing waits for the
      // pointer to stop or to slow, and nothing of a quick drag is left out.
      for (const f of frames) {
        if (f.t > upAt || f.t < asked[0]!.t) continue
        const heard = asked.filter((a) => a.t <= f.t)
        expect(f.turn, `frame at ${f.t}`).toBeCloseTo(heard[heard.length - 1]!.turn, 9)
      }
    })

    it(`${c.name}: the view shows 90 percent of the asked turn within 100 ms, and here within one frame`, () => {
      const { frames, asked } = dragOn(c.kind, c.width, c.height, c.speed, { together: c.together })
      let latest = 0
      for (const a of asked) {
        const f = frames.find((x) => x.t >= a.t && x.turn >= 0.9 * a.turn)
        expect(f, `the move at ${a.t}`).toBeDefined()
        latest = Math.max(latest, f!.t - a.t)
      }
      expect(latest).toBeLessThanOrEqual(0.1)
      expect(latest).toBeLessThanOrEqual(1 / HZ + 1e-9)
    })

    it(`${c.name}: the whole travel is kept, held while the pointer is down, and the view comes back to the front when it is let go`, () => {
      const { p, frames, asked, upAt } = dragOn(c.kind, c.width, c.height, c.speed, { together: c.together, hold: 1.5, after: 6 })
      const whole = (MOVES * STEP_PX * TURN) / Math.min(c.width, c.height)
      const last = asked[asked.length - 1]!.t
      const held = frames.filter((f) => f.t >= last && f.t < upAt)
      expect(held.length).toBeGreaterThan(80)
      for (const f of held) expect(f.turn, `frame at ${f.t}`).toBeCloseTo(whole, 9)
      // Let go, it never turns further than the orbit allows, and it ends at the front.
      for (const f of frames) expect(Math.abs(f.turn), `frame at ${f.t}`).toBeLessThanOrEqual(2 * L.orbitYawDeg)
      expect(Math.abs(frames[frames.length - 1]!.turn)).toBeLessThan(0.01)
      expect(p.look.held).toBe(false)
    })
  }

  it('turns by the same angle at the nearest stop of the wheel: the turn is the far camera\'s own', () => {
    for (const [name, kind, width, height] of SCREENS)
      for (const speed of SPEEDS) {
        const far = dragOn(kind, width, height, speed)
        const near = dragOn(kind, width, height, speed, { near: true })
        expect(near.p.zoom.share, name).toBe(1)
        const at = (r: typeof far, t: number): number => r.frames.find((f) => f.t >= t)!.turn
        for (const a of far.asked) expect(at(near, a.t), `${name} at ${speed}`).toBeCloseTo(at(far, a.t), 9)
      }
  })
})

describe('a drag never changes the season', () => {
  /** The lines of the app between two of its own lines. */
  const between = (from: string, to: string, app_ = app): string => {
    const a = app_.indexOf(from)
    const b = app_.indexOf(to, a)
    expect(a, from).toBeGreaterThan(-1)
    expect(b, to).toBeGreaterThan(a)
    return app_.slice(a, b + to.length)
  }

  it('no ear of the canvas for a drag, and nothing a stir does, reaches a shake or the session', () => {
    const ears = between('export function hearDrag(', "  canvas.addEventListener('lostpointercapture', release)", gestures)
    // The app keeps no ear of its own for a pointer on the canvas beside them.
    expect(app).not.toMatch(/canvas\.addEventListener\('pointer/)
    expect(ears).toContain('drag.down(')
    expect(ears).toContain('drag.move(')
    expect(ears).toContain('drag.up()')
    expect(ears).not.toMatch(/\bshake\(|\bsession\b|goTo\(|setSeason\(/)
    const stir = between('  const stir = (s: Stir | null): void => {', '\n  }\n')
    expect(stir).toContain('sim.stir?.(')
    expect(stir).not.toMatch(/\bshake\(|\bsession\b|goTo\(|setSeason\(/)
  })

  it('the pointer of a drag is the canvas\'s until it is let go, and a control answers a click alone: a drag that ends over a season mark presses nothing', () => {
    expect(EARS).toContain('    canvas.setPointerCapture(e.pointerId)\n')
    const ui = readFileSync('src/ui/index.ts', 'utf8')
    expect(ui).toContain("  shake.addEventListener('click', pressShake)\n")
    expect(ui).toContain("  markOf.forEach((b, i) => b.addEventListener('click', () => go(seasons[i])))\n")
    expect(ui).not.toMatch(/(shake|markOf|\bb)\.addEventListener\('pointer(up|down|move)'/)
  })

  it('a quick drag feeds the liquid and still turns the view; its pushes never add up to more than the hold has to give', () => {
    for (const [name, kind, width, height] of SCREENS) {
      const quick = dragOn(kind, width, height, 4000)
      const slow = dragOn(kind, width, height, 100)
      expect(slow.p.stirs, name).toEqual([])
      const given = quick.p.stirs.reduce((a, s) => a + s.strength, 0)
      expect(given, name).toBeLessThanOrEqual(TOUCH.stirMost + 1e-9)
      expect(quick.frames.find((f) => f.t >= quick.asked[MOVES - 1]!.t)!.turn, name).toBeCloseTo(slow.frames.find((f) => f.t >= slow.asked[MOVES - 1]!.t)!.turn, 9)
    }
  })

  it('the device counts as shaken only by two hard jolts close together: the hand that drags is not one', () => {
    const m = new MotionShake()
    // A phone moved by a dragging finger: a few m/s2 over gravity, many times.
    for (let i = 0; i < 200; i++) expect(m.feed(0.8 * Math.sin(i), 9.81 + 2.5 * Math.cos(i * 0.7), 1.1, i / 60, true)).toBe(false)
    // One hard jolt alone is none either.
    expect(m.feed(0, 9.81 + 30, 0, 10, true)).toBe(false)
    expect(m.feed(0, 9.81 + 30, 0, 10 + MotionShake.withinSeconds + 0.1, true)).toBe(false)
  })
})
