import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FRAME, liveRig, roomUnder } from '../src/app/framing'
import { Drag, Look, MotionShake, TOUCH, gainOn, hearDrag, showHand, soften, wayToStop, type Stir } from '../src/app/gestures'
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
/** The degrees a drag across `TOUCH.refPx` CSS pixels turns the view by at its whole gain, on every page from 783 CSS pixels wide (`TURN`, src/app/gestures.ts). */
const TURN = 2 * L.orbitYawDeg * TOUCH.turnShare
/**
 * The law of a narrow page (Order 689, B9), written out here and not taken from the code under test. The way of the pointer
 * from the front to the stop of the turn is the smaller of the way counted in `TOUCH.refPx` (one and a half limits at the
 * whole gain, 704.3 px) and 0.9 of the page's width, and every pixel turns by `FACTOR` times what it turns by on a wide page.
 */
const FULL_WAY = (1.5 * L.orbitYawDeg * TOUCH.refPx) / TURN
const WAY = (width: number): number => Math.min(FULL_WAY, 0.9 * width)
const FACTOR = (width: number): number => FULL_WAY / WAY(width)
/** The turn of the visitor `px` CSS pixels from the front on a page that wide: whole for the first third of the way, up to
 * half the limit; from there the gain falls in a straight line over the way and is nothing at the stop. */
const TURNED = (width: number, px: number): number => {
  const whole = WAY(width) / 3
  if (px <= whole) return (px / whole) * (L.orbitYawDeg / 2)
  const s = Math.min(1, (px - whole) / (2 * whole))
  return (L.orbitYawDeg / 2) * (1 + s * (2 - s))
}
/** What a frame shows of a turn `look` of the visitor: its yaw, less its yaw at rest. An upright page (aspect under
 * `FRAME.narrowAspect`) stands `FRAME.narrowYawDeg` round the globe at the front and gives that up by the square of the
 * turn's share of its limit, so that its view runs from one limit of the kit to the other as the turn does. */
const SHOWN = (aspect: number, look: number): number => {
  const share = look / L.orbitYawDeg
  return look - (aspect < FRAME.narrowAspect ? FRAME.narrowYawDeg * share * share : 0)
}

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

/** The live page, as src/app/app.ts puts it together: the canvas's ears for one pointer, and the camera of a frame. `wide`
 * is what the page says of its width when a press asks; `turnOf` is what a frame shows of a held drag of so many pixels to
 * the left. */
const page = (width: number, height: number, wide: () => number = () => width) => {
  const look = new Look()
  const drag = new Drag(look)
  const zoom = new Zoom()
  const aspect = width / height
  const under = roomUnder(height, null, width)
  const stirs: Stir[] = []
  // The ears are the app's own, handed what the app hands them: whether a drag may begin, the stir, and the width of the
  // page in CSS pixels, which shortens the way to the stop on a page narrower than that way (Order 689, B9).
  const canvas = new Canvas()
  hearDrag(canvas as unknown as HTMLCanvasElement, drag, { open: () => true, stirred: (s) => stirs.push(s), wide })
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
    // The side of the upright branch is the page's own, by its size in CSS pixels (Order 693, M3), written out here.
    return zoom.rig(liveRig(aspect, look.yaw, look.pitch, under, null, width / height < FRAME.narrowAspect), aspect, height, null)
  }
  return { look, drag, zoom, stirs, hear, frame, turnOf: (px: number): number => SHOWN(aspect, TURNED(width, px)), down: () => look.held }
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
    asked.push({ t, turn: p.turnOf(i * STEP_PX) })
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
    expect(app).toContain("  const hand = hearDrag(canvas, drag, { open: () => !gone && playing === 'live', stirred: stir, wide: () => app.clientWidth || window.innerWidth })\n")
    expect(EARS).toContain('    if (!ways.open() || !e.isPrimary || e.button !== 0) return\n    pointer = e.pointerId\n    canvas.setPointerCapture(e.pointerId)\n    drag.down(e.clientX, e.clientY, e.timeStamp / 1000, TOUCH.refPx, ways.wide?.() ?? 0)\n')
    expect(EARS).toContain("    if (e.pointerId !== pointer) return\n    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []\n    for (const c of events.length ? events : [e]) {\n      const s = drag.move(c.clientX, c.clientY, c.timeStamp / 1000)\n      if (s) ways.stirred(s)\n    }\n")
    // The camera of a frame: the turn as the pointer left it, whole, with nothing between the two.
    expect(app).toContain('      look.tick(dt)\n')
    expect(app).toContain('      zoom.tick(dt, session.reduced)\n      pose = zoom.pose(liveRig(aspect, look.yaw, look.pitch, under(dt), moment, upright()), aspect, app.clientHeight || window.innerHeight, moment)\n')
    // The side of the upright branch is the page's own, by its size in CSS pixels, in every camera the app asks for: the
    // buffer's rounded sides do not say it (Order 693, M3).
    expect(app).toContain("  const upright = (): boolean =>\n    playing === 'live' ? uprightOf(app.clientWidth || window.innerWidth, app.clientHeight || window.innerHeight) : painter.width / Math.max(1, painter.height) < FRAME.narrowAspect\n")
    const cameras = app.split('\n').filter((l) => l.includes('liveRig('))
    expect(cameras).toHaveLength(5)
    for (const l of cameras) expect(l).toMatch(/liveRig\(.*, upright\(\)\)/)
    // Nothing else in the app writes the turn but the start of a film or of the loop, which puts it to the front.
    const writes = app.split('\n').filter((l) => /\blook\.(yaw|pitch)\s*=[^=]/.test(l))
    expect(writes.map((l) => l.trim())).toEqual(['look.yaw = 0', 'look.pitch = 0'])
  })

  it('turns by the same degrees for a pixel on every page from 783 CSS pixels wide and by more on a narrower one, in the measure of its width alone, with no threshold: one pixel turns the view', () => {
    for (const [name, , width, height] of [...SCREENS, ['a mouse at 800 x 500', 'mouse', 800, 500] as const]) {
      const p = page(width, height)
      const rest = p.frame(0).yawDeg
      const base = { pointerType: 'mouse' as Kind, pointerId: 1, isPrimary: true, button: 0, clientY: 10 }
      p.hear({ ...base, type: 'down', clientX: 500, timeStamp: 1000 })
      expect(p.frame(1 / HZ).yawDeg, name).toBe(rest)
      p.hear({ ...base, type: 'move', clientX: 499, timeStamp: 1001 })
      // The turn of the visitor as the pointer left it, and what the frame shows of it.
      expect(p.look.yaw, name).toBeCloseTo((TURN / TOUCH.refPx) * FACTOR(width), 12)
      expect(p.frame(1 / HZ).yawDeg - rest, name).toBeCloseTo(SHOWN(width / height, p.look.yaw), 12)
      expect(p.frame(1 / HZ).yawDeg - rest, name).toBeGreaterThan(0.99 * p.look.yaw)
      // The height of the page is not in it, and its width only where 0.9 of it is shorter than the way to the stop.
      expect(gainOn(width), name).toBeCloseTo(FACTOR(width), 12)
      if (width >= 783) expect(gainOn(width), name).toBe(1)
      else expect(gainOn(width), name).toBeCloseTo(FULL_WAY / (0.9 * width), 12)
    }
    expect(gainOn(390)).toBeCloseTo(2.0067, 4)
    // Before Order 689 the reader's 160 px were 17.89 degrees by mouse at 1280 x 720 and 33.03 by touch at 390 x 844:
    // the smaller the page, the further the same way of the hand turned the view. Since part C they are 11.93 on every
    // page from 783 px wide; on a page 390 px wide they are 23.34 since B9, by the same law with its stop after 351 px.
    expect((160 * TURN) / TOUCH.refPx).toBeCloseTo(11.93, 2)
    expect(TURNED(390, 160)).toBeCloseTo(23.34, 2)
    expect(TOUCH.refPx).toBe(1080)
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

    it(`${c.name}: in a model of the page put together from the app’s own classes, with frames stepped at ${HZ} a second by this file’s clock, the yaw of the frame’s camera has 90 percent of the asked turn in the first frame after each move, so within 100 ms of that clock: an angle is reckoned, no picture is drawn and no time of a browser is measured`, () => {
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

    it(`${c.name}: in the same model the camera’s yaw keeps the whole travel in every frame while the pointer is held; after the release it is read only that no frame passes twice the orbit’s limit and that the last frame, 6 s later on the model’s clock, is within 0.01 degrees of the front: the way back between the two is not followed`, () => {
      const { p, frames, asked, upAt } = dragOn(c.kind, c.width, c.height, c.speed, { together: c.together, hold: 1.5, after: 6 })
      // What a frame shows of the whole travel: 11.93 degrees on a page from 783 CSS pixels wide, as before B9, and on a
      // narrower one what the same law gives with its shorter way.
      const whole = p.turnOf(MOVES * STEP_PX)
      if (c.width >= 783) expect(whole).toBeCloseTo((MOVES * STEP_PX * TURN) / TOUCH.refPx, 9)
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

describe('the soft stop of the view (Order 689, C)', () => {
  const LIM = L.orbitYawDeg
  const PER = TURN / TOUCH.refPx
  /** A held drag of `px` to the left in moves of `step` px on a page of that size; the angle after each move. */
  const pull = (width: number, height: number, px: number, step: number, p = page(width, height), from = width - 10) => {
    const base = { pointerType: 'mouse' as Kind, pointerId: 5, isPrimary: true, button: 0, clientY: height / 2 }
    if (!p.look.held) p.hear({ ...base, type: 'down', clientX: from, timeStamp: 1000 })
    const yaws: number[] = []
    for (let gone = step; gone <= px + 1e-9; gone += step) {
      p.hear({ ...base, type: 'move', clientX: from - gone, timeStamp: 1000 + gone })
      yaws.push(p.look.yaw)
    }
    return { p, yaws, base, at: from - px }
  }

  it('the way from the front to the stop is 704 CSS pixels on every page from 783 wide, no shorter on a small page of that width, and 0.9 of the width on a narrower one; the stop is never passed', () => {
    expect(wayToStop()).toBeCloseTo(704.35, 2)
    expect(FULL_WAY).toBeCloseTo(wayToStop(), 9)
    /** The pixel of a held drag at which the turn comes to its stop, to a billionth of a degree; from the next one on it is the stop itself. */
    const stopAfter = (w: number, h: number): number => {
      const { yaws } = pull(w, h, 1400, 1)
      for (const y of yaws) expect(y).toBeLessThanOrEqual(LIM)
      const at = yaws.findIndex((y) => y > LIM - 1e-9) + 1
      for (const y of yaws.slice(at)) expect(y).toBe(LIM)
      return at
    }
    // From 783 CSS pixels wide: 705, the first whole pixel past 704.35, on a small page as on a large one, as before B9.
    for (const [w, h] of [[1280, 720], [1920, 1080], [800, 500], [783, 1400], [1080, 1920]] as const) expect(stopAfter(w, h), `${w} x ${h}`).toBe(Math.ceil(wayToStop()))
    // Narrower (Order 689, B9): 0.9 of the width, 351 px at 390 wide.
    for (const [w, h, way] of [[390, 844, 351], [430, 932, 387], [320, 568, 288], [768, 1024, 692], [782, 1000, 704]] as const) {
      expect(stopAfter(w, h), `${w} x ${h}`).toBe(way)
      expect(Math.ceil(0.9 * w - 1e-9), `${w}`).toBe(way)
    }
    // Before Order 689 the stop came after 0.43 of the short side: 470 px at 1080, 313 at 720, 217 at 500 and 170 at 390.
    expect((LIM * 500) / TURN).toBeCloseTo(217.39, 2)
  })

  it('the gain is whole to half the limit, then falls evenly with the way of the pointer and is nothing at the stop', () => {
    const { yaws } = pull(1280, 720, 800, 1)
    const gain = yaws.map((y, i) => y - (i ? yaws[i - 1]! : 0))
    const wholeWay = (TOUCH.wholeShare * LIM) / PER
    gain.forEach((g, i) => {
      const px = i + 1
      if (px <= Math.floor(wholeWay)) expect(g, `pixel ${px}`).toBeCloseTo(PER, 9)
      else if (px > Math.ceil(wayToStop())) expect(g, `pixel ${px}`).toBe(0)
      // Past the whole part no pixel turns more than the one before it: no step, no jump, softly to the stop.
      if (i && px > Math.ceil(wholeWay)) expect(g, `pixel ${px}`).toBeLessThanOrEqual(gain[i - 1]! + 1e-12)
    })
    // Half way down the tail the gain is half.
    const mid = Math.round(wholeWay + (wayToStop() - wholeWay) / 2)
    expect(gain[mid]! / PER).toBeCloseTo(0.5, 2)
    // What a drag at 1,500 px a second shows in its frames of 25 px: a turn of 0.47 s to the stop, not a jump.
    expect(wayToStop() / 1500).toBeGreaterThan(0.45)
    expect(yaws[299]).toBeCloseTo(22.04, 1)
    expect(yaws[549]).toBeCloseTo(33.1, 1)
  })

  it('the same way of the pointer gives the same angle however its moves fall', () => {
    for (const px of [100, 235, 400, 600, 704, 900]) {
      const fine = pull(1280, 720, px, 1).p.look.yaw
      for (const step of [px, px / 2, px / 4, 12.5, 25, 50, 100]) {
        if (px % step) continue
        expect(pull(800, 500, px, step).p.look.yaw, `${px} px in moves of ${step}`).toBeCloseTo(fine, 9)
      }
      expect(fine).toBeCloseTo(soften(0, px * PER, LIM), 9)
    }
  })

  it('the way back is whole at once, also after the pointer went far past the place of the stop: no dead way', () => {
    for (const past of [0, 300, 3000]) {
      const { p, base, at } = pull(1280, 720, Math.ceil(wayToStop()) + past, 1)
      expect(p.look.yaw).toBe(LIM)
      // One pixel back turns the view by the whole gain at once, and so does every pixel after it, through the front.
      let yaw = p.look.yaw
      for (let back = 1; back <= 600; back++) {
        p.hear({ ...base, type: 'move', clientX: at + back, timeStamp: 9000 + back })
        expect(yaw - p.look.yaw, `${past} px past the stop, pixel ${back} of the way back`).toBeCloseTo(PER, 9)
        yaw = p.look.yaw
      }
      expect(yaw).toBeCloseTo(LIM - 600 * PER, 9)
      expect(yaw).toBeLessThan(0)
    }
  })

  it('the pitch comes to its two limits in the same way, and the view stays inside the kit\'s limits at every angle', () => {
    const front = liveRig(16 / 9, 0, 0, 0, null)
    const up = L.orbitPitchMaxDeg - front.pitchDeg
    const down = front.pitchDeg - L.orbitPitchMinDeg
    expect(up).toBeGreaterThan(0)
    expect(down).toBeGreaterThan(0)
    const look = new Look()
    let last = 0
    for (let i = 0; i < 2000; i++) {
      look.turn(0, PER, 1 / 120)
      expect(look.pitch).toBeLessThanOrEqual(up)
      expect(look.pitch - last).toBeLessThanOrEqual(PER + 1e-12)
      if (look.pitch <= TOUCH.wholeShare * up) expect(look.pitch - last).toBeCloseTo(PER, 9)
      last = look.pitch
    }
    expect(look.pitch).toBe(up)
    look.turn(0, -PER, 1 / 120)
    expect(up - look.pitch).toBeCloseTo(PER, 9)
    for (let i = 0; i < 4000; i++) {
      look.turn(0, -PER, 1 / 120)
      expect(look.pitch).toBeGreaterThanOrEqual(-down)
    }
    expect(look.pitch).toBe(-down)
    const rig = liveRig(16 / 9, look.yaw, look.pitch, 0, null)
    expect(rig.pitchDeg).toBeCloseTo(L.orbitPitchMinDeg, 9)
  })
})

describe('the way of a drag on a narrow page (Order 689, B9)', () => {
  const LIM = L.orbitYawDeg
  const PER = TURN / TOUCH.refPx
  /** A held drag to the left on a page of that size, one pixel a move; the turn after every pixel. */
  const pull = (width: number, height: number, px: number, p = page(width, height)) => {
    const base = { pointerType: 'touch' as Kind, pointerId: 6, isPrimary: true, button: 0, clientY: height / 2 }
    p.hear({ ...base, type: 'down', clientX: width - 10, timeStamp: 1000 })
    const yaws: number[] = []
    for (let gone = 1; gone <= px; gone++) {
      p.hear({ ...base, type: 'move', clientX: width - 10 - gone, timeStamp: 1000 + gone })
      yaws.push(p.look.yaw)
    }
    return { p, yaws }
  }

  it('on a page 390 CSS pixels wide the stop comes after 351 px, by the same soft law scaled to that way, and half the page turns 27.2 degrees', () => {
    const { yaws } = pull(390, 844, 500)
    const gain = yaws.map((y, i) => y - (i ? yaws[i - 1]! : 0))
    const whole = 52.5 / 351
    expect(WAY(390)).toBeCloseTo(351, 9)
    // Near the front 52.5 degrees divided by the way, 0.1496 degrees a pixel: whole up to 17.5 degrees, after 117 px.
    expect(PER * FACTOR(390)).toBeCloseTo(whole, 12)
    expect(whole).toBeCloseTo(0.1496, 4)
    for (let px = 1; px <= 117; px++) expect(gain[px - 1], `pixel ${px}`).toBeCloseTo(whole, 9)
    expect(yaws[116]).toBeCloseTo(17.5, 9)
    // From there the gain falls in a straight line over the pointer's way: each pixel turns by less than the one before
    // it, by what the line gives in its middle, and by nothing past the stop.
    for (let px = 118; px <= 351; px++) {
      expect(gain[px - 1]!, `pixel ${px}`).toBeLessThan(gain[px - 2]!)
      expect(gain[px - 1]! / whole, `pixel ${px}`).toBeCloseTo(1 - (px - 0.5 - 117) / 234, 9)
    }
    for (let px = 353; px <= 500; px++) expect(gain[px - 1], `pixel ${px}`).toBe(0)
    expect(yaws[349]).toBeLessThan(LIM - 1e-4)
    expect(yaws[350]).toBeCloseTo(LIM, 9)
    expect(yaws[351]).toBe(LIM)
    // A swipe of half the page.
    expect(yaws[194]).toBeCloseTo(27.2, 1)
    expect(yaws[194]).toBeCloseTo(17.5 * (1 + (1 / 3) * (2 - 1 / 3)), 9)
    // The same way gives the same angle however its moves fall.
    for (const px of [117, 195, 234, 351])
      for (const step of [3, 9, 13, 39, 117]) {
        if (px % step) continue
        const p = page(390, 844)
        const base = { pointerType: 'touch' as Kind, pointerId: 6, isPrimary: true, button: 0, clientY: 400 }
        p.hear({ ...base, type: 'down', clientX: 380, timeStamp: 1000 })
        for (let gone = step; gone <= px; gone += step) p.hear({ ...base, type: 'move', clientX: 380 - gone, timeStamp: 1000 + gone })
        expect(p.look.yaw, `${px} px in moves of ${step}`).toBeCloseTo(yaws[px - 1]!, 9)
        expect(p.look.yaw, `${px} px`).toBeCloseTo(TURNED(390, px), 9)
        expect(p.look.yaw, `${px} px`).toBeCloseTo(soften(0, px * PER * FACTOR(390), LIM), 9)
      }
  })

  it('the numbers at 430 and at 768 wide, and half the width of a narrow page turns 27.2 degrees at every such width', () => {
    for (const [w, h] of [[320, 568], [390, 844], [430, 932], [768, 1024]] as const) {
      const { yaws } = pull(w, h, w)
      const way = 0.9 * w
      // Whole for the first third of the way, to 17.5 degrees; half the page; the stop after 0.9 of the width.
      expect(yaws[0], `${w}`).toBeCloseTo(52.5 / way, 9)
      expect(yaws[Math.floor(way / 3) - 1], `${w}`).toBeCloseTo((Math.floor(way / 3) * 52.5) / way, 9)
      expect(yaws[w / 2 - 1], `${w}`).toBeCloseTo(17.5 * (1 + (1 / 3) * (2 - 1 / 3)), 9)
      expect(yaws[w / 2 - 1], `${w}`).toBeCloseTo(27.2, 1)
      expect(yaws[Math.ceil(way - 1e-9)], `${w}`).toBe(LIM)
    }
    // 390 wide: the way 351 px and every pixel 2.0067 times a wide page's. 430: 387 px, 1.8200 times, 0.136 degrees a
    // pixel near the front, whole for 129 px. 768: 691.2 px, 1.0190 times, 0.076 degrees a pixel, whole for 230.4 px.
    expect(gainOn(390)).toBeCloseTo(2.0067, 4)
    expect(gainOn(430)).toBeCloseTo(1.82, 4)
    expect(gainOn(768)).toBeCloseTo(1.019, 4)
    expect(52.5 / (0.9 * 430)).toBeCloseTo(0.136, 3)
    expect(52.5 / (0.9 * 768)).toBeCloseTo(0.076, 3)
    expect((0.9 * 430) / 3).toBeCloseTo(129, 9)
    expect((0.9 * 768) / 3).toBeCloseTo(230.4, 9)
  })

  it('on pages from 783 CSS pixels wide the factor is 1 and under that the narrow law’s; the app’s ears and a drag of the same class that is told no width give the same turn after each of 240 moves on five such pages, bit for bit, and four angles equal the ones read once on the live page at 100, 200, 300 and 400 px: both ways run through the classes of today, the code of before is not run in this test', () => {
    for (const w of [783, 784, 800, 1080, 1280, 1920, 2560, 3840]) expect(gainOn(w), `${w}`).toBe(1)
    for (const w of [782, 768, 430, 390, 320]) expect(gainOn(w), `${w}`).toBeCloseTo(FULL_WAY / (0.9 * w), 12)
    expect(gainOn(782)).toBeGreaterThan(1)
    // No width, or none that is a width, is counted as a wide page.
    for (const w of [0, -390, Number.NaN, Number.POSITIVE_INFINITY]) expect(gainOn(w), `${w}`).toBe(1)
    // The same moves heard by the app's ears on such a page, and handed to a drag that is told no width at all, the way
    // every drag was counted before B9: the same turn after every move, bit for bit, on both axes.
    for (const [w, h] of [[1280, 720], [1920, 1080], [800, 500], [783, 1400], [1080, 1920]] as const) {
      const p = page(w, h)
      const look = new Look()
      const bare = new Drag(look)
      const base = { pointerType: 'mouse' as Kind, pointerId: 9, isPrimary: true, button: 0 }
      p.hear({ ...base, type: 'down', clientX: w - 10, clientY: 300, timeStamp: 1000 })
      bare.down(w - 10, 300, 1000 / 1000, TOUCH.refPx)
      for (let i = 1; i <= 240; i++) {
        const x = w - 10 - i * 3.7
        const y = 300 + 40 * Math.sin(i / 9)
        p.hear({ ...base, type: 'move', clientX: x, clientY: y, timeStamp: 1000 + i * 8 })
        bare.move(x, y, (1000 + i * 8) / 1000)
        expect(p.look.yaw, `${w} x ${h}, move ${i}`).toBe(look.yaw)
        expect(p.look.pitch, `${w} x ${h}, move ${i}`).toBe(look.pitch)
      }
      expect(p.look.yaw, `${w} x ${h}`).toBe(LIM)
    }
    // And the angles the order's own check read on the page that is live, at 100, 200, 300 and 400 px.
    const { yaws } = pull(1280, 720, 800)
    expect([yaws[99], yaws[199], yaws[299], yaws[399]].map((y) => Number(y!.toFixed(4)))).toEqual([7.4537, 14.9074, 22.0235, 27.6483])
    expect(yaws[799]).toBe(LIM)
  })

  it('one factor for both axes, taken at the press and held to the release: the model’s width getter answers 844 in place of 390 in the middle of a drag, is asked once in that drag, and the turn goes on by the same degrees a pixel; no window is resized, no aspect changes and no frame is made in this test (a resize of the real window, at rest and in a held drag, is measured in a browser by the rows M3 of tools/promises.mjs)', () => {
    let width = 390
    let asked = 0
    const p = page(390, 844, () => {
      asked++
      return width
    })
    const whole = 52.5 / 351
    const base = { pointerType: 'touch' as Kind, pointerId: 2, isPrimary: true, button: 0 }
    p.hear({ ...base, type: 'down', clientX: 380, clientY: 400, timeStamp: 1000 })
    expect(asked).toBe(1)
    // One pixel to the left and one down: the same degrees on both axes.
    p.hear({ ...base, type: 'move', clientX: 379, clientY: 401, timeStamp: 1001 })
    expect(p.look.yaw).toBeCloseTo(whole, 12)
    expect(Math.abs(p.look.pitch)).toBeCloseTo(whole, 12)
    for (let i = 2; i <= 50; i++) p.hear({ ...base, type: 'move', clientX: 380 - i, clientY: 401, timeStamp: 1000 + i })
    expect(p.look.yaw).toBeCloseTo(50 * whole, 9)
    // From here on the getter answers 844, as a phone turned on its side would say: the factor of the press is held, and the
    // turn goes on by the same degrees a pixel. The page of this model keeps its aspect and its camera is not asked.
    width = 844
    for (let i = 51; i <= 100; i++) {
      p.hear({ ...base, type: 'move', clientX: 380 - i, clientY: 401, timeStamp: 1000 + i })
      expect(p.look.yaw, `pixel ${i}`).toBeCloseTo(i * whole, 9)
    }
    expect(asked).toBe(1)
    p.hear({ ...base, type: 'up', clientX: 280, clientY: 401, timeStamp: 1200 })
    expect(p.look.held).toBe(false)
    // The next press takes the width as it is then: from 783 px wide a pixel turns as on every such page.
    p.hear({ ...base, type: 'down', clientX: 800, clientY: 200, timeStamp: 1300 })
    expect(asked).toBe(2)
    const was = p.look.yaw
    p.hear({ ...base, type: 'move', clientX: 799, clientY: 200, timeStamp: 1301 })
    expect(p.look.yaw - was).toBeCloseTo(PER, 12)
  })
})

describe('an upright page at both stops of the turn (Order 689, B9)', () => {
  const LIM = L.orbitYawDeg
  type Row = { look: number; view: number }
  /** `px` pixels of a held drag from `from` towards one side, one pixel a move (`side` 1: to the left, the side an upright
   * page leans to; -1: to the right); after every pixel the turn of the visitor and the yaw of the frame. */
  const sweep = (p: ReturnType<typeof page>, from: number, px: number, side: 1 | -1, t0: number): Row[] => {
    const base = { pointerType: 'touch' as Kind, pointerId: 4, isPrimary: true, button: 0, clientY: 400 }
    if (!p.look.held) p.hear({ ...base, type: 'down', clientX: from, timeStamp: t0 })
    const rows: Row[] = []
    for (let i = 1; i <= px; i++) {
      p.hear({ ...base, type: 'move', clientX: from - side * i, timeStamp: t0 + i })
      rows.push({ look: p.look.yaw, view: p.frame(0).yawDeg })
    }
    return rows
  }
  /** Pixel for pixel the view goes with the turn, by between 0.93 and 1.07 of it, and stands only where the turn stands.
   * Gives back what every pixel turned the view by. */
  const goesWith = (rows: Row[], from: Row, side: 1 | -1, name: string): number[] => {
    let was = from
    return rows.map((r) => {
      const turn = side * (r.look - was.look)
      const seen = side * (r.view - was.view)
      if (turn > 1e-9) {
        expect(seen / turn, `${name}, at a turn of ${r.look}`).toBeGreaterThan(0.93)
        expect(seen / turn, `${name}, at a turn of ${r.look}`).toBeLessThan(1.07)
      } else expect(Math.abs(seen), `${name}, at a turn of ${r.look}`).toBeLessThanOrEqual(1e-9)
      was = r
      return seen
    })
  }

  for (const [w, h] of [[390, 844], [430, 932], [320, 568], [1080, 1920]] as const)
    for (const side of [1, -1] as const)
      it(`${w} x ${h}, ${side > 0 ? 'the side the page leans to' : 'the other side'}: the view itself comes to rest softly at the kit's limit, never stands while the turn still moves, and the first 5 px back change it`, () => {
        const other = -side as 1 | -1
        expect(w / h).toBeLessThan(FRAME.narrowAspect)
        const p = page(w, h)
        const rest = p.frame(0).yawDeg
        expect(rest).toBe(FRAME.narrowYawDeg)
        const way = Math.ceil(WAY(w) - 1e-9)
        const whole = (TURN / TOUCH.refPx) * FACTOR(w)
        const out = sweep(p, 2000, way + 200, side, 1000)
        // Never past the kit's limit, and at it where the turn is at its stop: after the same way on both sides.
        for (const r of out) expect(Math.abs(r.view)).toBeLessThanOrEqual(LIM)
        expect(out.findIndex((r) => side * r.view > LIM - 1e-9) + 1).toBe(way)
        for (const r of out.slice(way)) expect([r.look, r.view]).toEqual([side * LIM, side * LIM])
        // No stretch of the pointer's way in which the view stands while the turn still moves.
        const steps = goesWith(out, { look: 0, view: rest }, side, 'the way out')
        // Softly: past the whole part no pixel turns the view by more than the one before it, and the last pixel before
        // the stop turns it by less than a hundredth of what the first did.
        for (let i = Math.ceil(WAY(w) / 3) + 1; i < steps.length; i++) expect(steps[i]!, `pixel ${i + 1}`).toBeLessThanOrEqual(steps[i - 1]! + 1e-12)
        expect(steps[way - 2]!).toBeGreaterThan(0)
        expect(steps[way - 2]!).toBeLessThan(steps[0]! / 100)
        // The first 5 px back change the view, each by the whole gain at once, though the pointer went 200 px past the stop.
        const turned = 2000 - side * (way + 200)
        const back = sweep(p, turned, 5, other, 5000)
        for (const seen of goesWith(back, { look: side * LIM, view: side * LIM }, other, 'the first 5 px back')) expect(seen).toBeGreaterThan(0.93 * whole)
        expect(Math.abs(side * LIM - back[4]!.look)).toBeCloseTo(5 * whole, 9)
        if (w === 390) expect(Math.abs(side * LIM - back[4]!.view)).toBeCloseTo(side > 0 ? 0.6971 : 0.7986, 4)
        // And so does every pixel of the way through the front to the other stop, where the view is at the kit's other limit.
        goesWith(sweep(p, turned + side * 5, 2 * way, other, 6000), back[4]!, other, 'the way to the other stop')
        expect([p.look.yaw, p.frame(0).yawDeg]).toEqual([other * LIM, other * LIM])
      })

  it('the yaw of an upright page as built: the turn, and of the page\'s own 1.2 degrees what the square of the turn\'s share of its limit leaves; on the shorter way the law before B9 would have stood for 61 px short of one stop and 8 px of the way back, and short of the kit\'s limit at the other', () => {
    const built = (look: number, aspect = 390 / 844): number => liveRig(aspect, look, 0, 0, null).yawDeg
    expect(built(0, 16 / 9)).toBe(0)
    expect(built(20, 16 / 9)).toBe(20)
    expect(built(0)).toBe(FRAME.narrowYawDeg)
    expect(built(LIM)).toBe(LIM)
    expect(built(-LIM)).toBe(-LIM)
    expect(built(LIM / 2)).toBeCloseTo(LIM / 2 + 0.75 * FRAME.narrowYawDeg, 12)
    expect(built(-LIM / 2)).toBeCloseTo(-LIM / 2 + 0.75 * FRAME.narrowYawDeg, 12)
    for (let look = -LIM; look <= LIM; look += 0.25) expect(built(look) - FRAME.narrowYawDeg, `${look}`).toBeCloseTo(SHOWN(390 / 844, look), 12)
    // Never past the kit's limit, also for a turn that the look cannot have.
    for (const look of [-500, -36, 36, 500]) expect(Math.abs(built(look)), `${look}`).toBe(LIM)
    // What the order foresaw of the law before B9 (the page's own yaw added whole, then held at the limit), counted on
    // the way of 351 px: the detector of this suite finds the stretch in which that view would have stood.
    const before = (look: number): number => Math.max(-LIM, Math.min(LIM, FRAME.narrowYawDeg + look))
    let out = 0
    for (let px = 1; px <= 351; px++) if (before(TURNED(390, px)) === before(TURNED(390, px - 1))) out++
    expect(out).toBe(61)
    let back = 0
    for (let px = 1; px <= 351; px++) if (before(LIM - (px * 52.5) / 351) === LIM) back++
    expect(back).toBe(8)
    expect(before(-LIM)).toBeCloseTo(-33.8, 9)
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

  it('the five speeds of a hand stir nothing on any page; a clearly quick hand feeds the liquid and still turns the view, and its pushes never add up to more than the hold has to give', () => {
    /** A straight drag of `px` to the left at `speed` px a second, in moves 120 times a second, on a page of that size. */
    const straight = (width: number, height: number, speed: number, px: number) => {
      const p = page(width, height)
      const base = { pointerType: 'mouse' as Kind, pointerId: 3, isPrimary: true, button: 0, clientY: height / 2 }
      p.hear({ ...base, type: 'down', clientX: width - 10, timeStamp: 1000 })
      const step = speed / 120
      for (let i = 1; i * step <= px; i++) p.hear({ ...base, type: 'move', clientX: width - 10 - i * step, timeStamp: 1000 + (i * 1000) / 120 })
      return p
    }
    for (const [name, , width, height] of [...SCREENS, ['a mouse at 800 x 500', 'mouse', 800, 500] as const]) {
      // 300, 800, 1500, 3000 and 6000 CSS pixels a second, across 900 px: the view alone (Order 689, C, point 4).
      const turns = [300, 800, 1500, 3000, 6000].map((speed) => {
        const p = straight(width, height, speed, 900)
        expect(p.stirs, `${name} at ${speed}`).toEqual([])
        return p.look.yaw
      })
      for (const yaw of turns) expect(yaw, name).toBeCloseTo(turns[0]!, 9)
      expect(turns[0], name).toBe(L.orbitYawDeg)
      // The bar of a stir is the same number of CSS pixels a second on every page, and no page lowers it.
      expect(TOUCH.stirAbove * TOUCH.refPx).toBe(7560)
      const quick = straight(width, height, 12000, 900)
      const slow = straight(width, height, 300, 900)
      expect(quick.stirs.length, name).toBeGreaterThan(0)
      const given = quick.stirs.reduce((a, s) => a + s.strength, 0)
      expect(given, name).toBeLessThanOrEqual(TOUCH.stirMost + 1e-9)
      expect(quick.look.yaw, name).toBeCloseTo(slow.look.yaw, 9)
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

describe('the pointer over the picture (Order 693, M7)', () => {
  /** A canvas with the one style that the hand writes, the ears of the drag set before the hand, as the app sets them. */
  const stage = (can: () => boolean) => {
    const look = new Look()
    const drag = new Drag(look)
    const canvas = Object.assign(new Canvas(), { style: { cursor: '' } })
    const ears = hearDrag(canvas as unknown as HTMLCanvasElement, drag, { open: can, stirred: () => undefined, wide: () => 1280 })
    const point = showHand(canvas as unknown as HTMLCanvasElement, look, can)
    const hear = (type: string, more: object = {}): void => {
      const event = Object.assign(new Event(type), { pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, clientX: 400, clientY: 300, getCoalescedEvents: () => [], ...more })
      Object.defineProperty(event, 'timeStamp', { value: 1000 })
      canvas.dispatchEvent(event)
    }
    return { look, canvas, ears, point, hear }
  }

  it('is the open hand where a press would begin a drag, the closed hand from the press to its end, and the open hand again after a release, a cancelled press and a lost capture: the style of a model canvas is read after the real ears of the drag and the real function of the hand heard the events; no pointer is drawn in this test', () => {
    const s = stage(() => true)
    expect(s.canvas.style.cursor).toBe('grab')
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      s.hear('pointerdown')
      expect(s.look.held, end).toBe(true)
      expect(s.canvas.style.cursor, end).toBe('grabbing')
      s.hear('pointermove', { clientX: 380 })
      expect(s.canvas.style.cursor, end).toBe('grabbing')
      s.hear(end)
      expect(s.look.held, end).toBe(false)
      expect(s.canvas.style.cursor, end).toBe('grab')
    }
    // A press that begins no drag (another button, a second finger) leaves the open hand.
    s.hear('pointerdown', { button: 2 })
    expect(s.canvas.style.cursor).toBe('grab')
    s.hear('pointerdown', { isPrimary: false, pointerId: 2 })
    expect(s.canvas.style.cursor).toBe('grab')
    // Two fingers drop a held drag without an end of the first press: the hand opens when it is asked again.
    s.hear('pointerdown')
    expect(s.canvas.style.cursor).toBe('grabbing')
    s.ears.drop()
    s.point()
    expect(s.canvas.style.cursor).toBe('grab')
  })

  it('writes nothing of its own where a press begins no drag, so that the sheet of the page says the pointer, and follows when it is asked again: a model canvas and the real function; which moments of the page those are (the loader stands, a film plays, the picture is gone) is a line of the app, read in the next test', () => {
    let can = false
    const s = stage(() => can)
    expect(s.canvas.style.cursor).toBe('')
    s.hear('pointerdown')
    expect(s.look.held).toBe(false)
    expect(s.canvas.style.cursor).toBe('')
    s.hear('pointerup')
    can = true
    // Nobody has asked since: the style is as it was.
    expect(s.canvas.style.cursor).toBe('')
    s.point()
    expect(s.canvas.style.cursor).toBe('grab')
    s.hear('pointerdown')
    expect(s.canvas.style.cursor).toBe('grabbing')
    can = false
    s.point()
    expect(s.canvas.style.cursor).toBe('')
  })

  it('is set in the app after the ears of the drag and of the two fingers, with the conditions of the wheel, and is asked again with every new word to the interface; the sheet of the page gives all of the page the arrow, which what lies in it takes over: lines of the source and of index.html are read here, the pointer of a real browser is read by the row M7.1 of tools/promises.mjs', () => {
    const at = (text: string): number => {
      const i = app.indexOf(text)
      expect(i, text).toBeGreaterThan(-1)
      return i
    }
    const ears = at('  const hand = hearDrag(canvas, drag, {')
    const fingers = at('  hearZoom(zoom, canvas, window, {')
    const hand = at("  fns.add(showHand(canvas, look, () => !gone && playing === 'live' && ready && open))\n")
    expect(ears).toBeLessThan(fingers)
    expect(fingers).toBeLessThan(hand)
    expect(app).toContain("    open: () => !gone && playing === 'live' && ready && open,\n")
    expect(app).toContain('    for (const fn of [...fns]) fn(s)\n')
    const html = readFileSync('index.html', 'utf8')
    expect(html).toMatch(/\n      #app \{\n[^}]*\n        cursor: default;\n      \}/)
    // No other rule of the page's own sheet names a pointer: the canvas, the still and the words of a notice take the arrow over.
    expect(html.slice(0, html.indexOf('</style>')).match(/cursor:/g)).toHaveLength(1)
  })
})
