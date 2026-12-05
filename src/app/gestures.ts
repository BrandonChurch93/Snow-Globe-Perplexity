import { config } from '../config'
import { MOVES, rigOf } from '../film/moves'

const L = config.live
const FRONT = rigOf(MOVES.wide)

export const TOUCH = {
  turnShare: 1.15,
  /** The length, in CSS pixels, that the turn and every bar of speed of a drag are counted in, on every page (Order 689, C):
   * the short side of a page of 1920 by 1080. A small page stirs at no slower a hand than a large one, and it turns the view
   * no further for the same way of the pointer unless it is narrower than the way to the stop (`wayShare`). */
  refPx: 1080,
  /** The most of a page's width that the way from the front to the stop of the turn takes (Order 689, B9). On a page where
   * the way counted in `refPx` is longer than this share of its width, a drag turns by more for each pixel (`gainOn`), so that
   * the stop lies within a thumb's reach on a phone as it lies within a mouse's on a desk. */
  wayShare: 0.9,
  /** The share of the way from the front to a limit of the view that a drag turns at its whole gain. From there the gain
   * falls in a straight line over the pointer's way, to nothing at the limit. */
  wholeShare: 0.5,
  lookBelow: 1.1,
  stirAbove: 7,
  fullAt: 12,
  stirLeastShare: 0.07,
  stirLeastPx: 28,
  stirSpan: 0.3,
  stirMost: 1,
  stirRestSeconds: 1.2,
  smoothSeconds: 0.05,
  returnRate: 3.2,
  stirRate: 9,
  leastStrength: 0.35,
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)
/** The degrees a drag across `refPx` turns the view by at its whole gain, at every speed of the hand and on every page. */
const TURN = 2 * L.orbitYawDeg * TOUCH.turnShare
/**
 * Where a turn of `step` degrees at the whole gain leaves an angle `at` on the side whose limit is `lim`, all three counted
 * from the front towards that side. Up to `wholeShare` of the limit the angle takes the step whole. Past it the gain falls
 * in a straight line over the pointer's way and is nothing at the limit, so the view comes to its stop softly and never
 * passes it. It is a closed form of the way gone, not a sum of the moves: the same way of the pointer gives the same
 * angle however its moves fall, at every speed of the hand. A step the other way is whole again at once, since it is
 * counted towards the other limit.
 */
export const soften = (at: number, step: number, lim: number): number => {
  const whole = TOUCH.wholeShare * lim
  const tail = lim - whole
  let a = at
  let left = step
  if (a < whole) {
    if (left <= whole - a) return a + left
    left -= whole - a
    a = whole
  }
  if (!(tail > 0)) return lim
  const gone = 1 - Math.sqrt(Math.max(0, 1 - (a - whole) / tail))
  const now = Math.min(1, gone + left / (2 * tail))
  return whole + tail * now * (2 - now)
}
/** The way of the pointer, in CSS pixels, from the front to the stop of the turn: the whole part, and a tail twice as long as
 * the angle it covers would take at the whole gain. */
export const wayToStop = (lim: number = L.orbitYawDeg): number => ((TOUCH.wholeShare + 2 * (1 - TOUCH.wholeShare)) * lim * TOUCH.refPx) / TURN
/**
 * The factor a drag turns by on a page `wide` CSS pixels wide (Order 689, B9). The way from the front to the stop of the
 * turn is the smaller of `wayToStop()` and `wayShare` of the page's width, and the soft law is the same one scaled to that
 * way: every pixel counts as this many. It is exactly 1 on a page where that share is no shorter than the way (from 783 CSS
 * pixels wide) and where no width is given, so such a page turns as it did, to the last digit.
 */
export const gainOn = (wide: number): number => {
  const full = wayToStop()
  const way = TOUCH.wayShare * wide
  return way > 0 && way < full ? full / way : 1
}
/** The most a view carries on with when it is let go, in degrees a second: what a drag at `lookBelow` gives it. A quicker
 * hand turns the view as far as a slow one while it holds, and lets it go no harder than that. */
const CARRY = TOUCH.lookBelow * TURN

export class Look {
  yaw = 0
  pitch = 0
  private vy = 0
  private vp = 0
  held = false

  private get lowest(): number {
    return L.orbitPitchMinDeg - FRONT.pitchDeg
  }
  private get highest(): number {
    return L.orbitPitchMaxDeg - FRONT.pitchDeg
  }

  /** Turns the view by a step of the pointer, given in degrees at the whole gain: whole near the front, softly to the
   * limit on the side the step goes to (`soften`), whole again at once the other way. */
  turn(dYaw: number, dPitch: number, dt: number): void {
    const y = dYaw >= 0 ? soften(this.yaw, dYaw, L.orbitYawDeg) : -soften(-this.yaw, -dYaw, L.orbitYawDeg)
    const p = dPitch >= 0 ? soften(this.pitch, dPitch, this.highest) : -soften(-this.pitch, -dPitch, -this.lowest)
    if (dt > 0) {
      const w = Math.min(1, dt / TOUCH.smoothSeconds)
      this.vy = clamp(this.vy + ((y - this.yaw) / dt - this.vy) * w, -CARRY, CARRY)
      this.vp = clamp(this.vp + ((p - this.pitch) / dt - this.vp) * w, -CARRY, CARRY)
    }
    this.yaw = y
    this.pitch = p
  }

  tick(dt: number): void {
    if (!(dt > 0)) return
    if (this.held) {
      const fade = Math.exp(-dt / TOUCH.smoothSeconds)
      this.vy *= fade
      this.vp *= fade
      return
    }
    const w = TOUCH.returnRate
    const e = Math.exp(-w * dt)
    const a = this.vy + w * this.yaw
    const b = this.vp + w * this.pitch
    this.yaw = clamp((this.yaw + a * dt) * e, -L.orbitYawDeg, L.orbitYawDeg)
    this.vy = (this.vy - w * a * dt) * e
    this.pitch = clamp((this.pitch + b * dt) * e, this.lowest, this.highest)
    this.vp = (this.vp - w * b * dt) * e
  }
}

export interface Stir {
  x: number
  y: number
  strength: number
  force: number
  begins: boolean
}

const noRun = (): { len: number; dx: number; dy: number; peak: number; begun: boolean } => ({ len: 0, dx: 0, dy: 0, peak: 0, begun: false })

/** A held drag turns the view at every speed of the hand: the same angle for the same way of the pointer, from the
 * first pixel, and the same on every page from 783 CSS pixels wide, since the way is counted in `ref`, which the page hands
 * over as `refPx` whatever its own size. On a narrower page every pixel turns by more, by one factor for both axes
 * (`gainOn`), which is taken at the press and held to the release: a page that changes its size in the middle of a drag
 * does not jump. The speed of the hand is counted in `ref` alone, on every page. Only a hand that is clearly quick (above
 * `stirAbove` lengths of `ref` a second: 7,560 CSS pixels a second on a page) feeds the liquid as well, on top of the turn
 * and never instead of it: each move gives a small push along the way the pointer went, as large as the share of `ref` it
 * crossed. A full stir (`stirRate`) is a drag across `stirSpan` of `ref` at full speed; a hold has `stirMost` stirs to give
 * and earns one back in `stirRestSeconds`. Below `lookBelow` a run of stirring is over. */
export class Drag {
  private x = 0
  private y = 0
  private t = 0
  private ref = 1
  private gain = 1
  private speed = 0
  private fed = 0
  private run = noRun()
  active = false
  travelled = 0

  constructor(private readonly look: Look) {}

  /** `wide` is the width of the page in CSS pixels at this press; without it the drag is counted in `ref` alone. */
  down(x: number, y: number, t: number, ref: number, wide = 0): void {
    this.x = x
    this.y = y
    this.t = t
    this.ref = Math.max(1, ref)
    this.gain = gainOn(wide)
    this.speed = 0
    this.fed = 0
    this.travelled = 0
    this.run = noRun()
    this.active = true
    this.look.held = true
  }

  move(x: number, y: number, t: number): Stir | null {
    if (!this.active) return null
    const dx = x - this.x
    const dy = y - this.y
    const dt = Math.max(1e-3, t - this.t)
    this.x = x
    this.y = y
    this.t = t
    const d = Math.hypot(dx, dy)
    this.travelled += d
    const now = d / dt / this.ref
    this.speed += (now - this.speed) * Math.min(1, dt / TOUCH.smoothSeconds)
    this.fed = Math.max(0, this.fed - (dt * TOUCH.stirMost) / TOUCH.stirRestSeconds)
    const perPx = (TURN / this.ref) * this.gain
    this.look.turn(-dx * perPx, dy * perPx, dt)
    if (this.speed < TOUCH.stirAbove) {
      if (this.speed < TOUCH.lookBelow) this.run = noRun()
      return null
    }
    const r = this.run
    r.len += d
    r.dx += dx
    r.dy += dy
    r.peak = Math.max(r.peak, now, this.speed)
    if (!r.begun && r.len < Math.max(TOUCH.stirLeastPx, TOUCH.stirLeastShare * this.ref)) return null
    const l = Math.hypot(r.dx, r.dy)
    if (!(l > 0)) return null
    const hard = (v: number): number => TOUCH.leastStrength + (1 - TOUCH.leastStrength) * clamp((v - TOUCH.stirAbove) / (TOUCH.fullAt - TOUCH.stirAbove), 0, 1)
    const strength = Math.min((hard(this.speed) * l) / this.ref / TOUCH.stirSpan, TOUCH.stirMost - this.fed)
    const push: Stir = { x: r.dx / l, y: r.dy / l, strength, force: hard(r.peak), begins: !r.begun }
    r.begun = true
    r.dx = 0
    r.dy = 0
    if (!(strength > 0)) return null
    this.fed += strength
    return push
  }

  up(): void {
    this.active = false
    this.look.held = false
    this.run = noRun()
  }
}

/** What a drag is given of the page: whether it may begin, where a stir of the liquid goes, and how wide the page is in
 * CSS pixels at the press. The turn and every bar of speed are counted in `TOUCH.refPx` on every page; the width does one
 * thing alone, it shortens the way to the stop on a page narrower than that way (`gainOn`, Order 689, B9). */
export interface DragWays {
  open(): boolean
  stirred(s: Stir): void
  wide?(): number
}

/**
 * The ways in of a drag: one pointer held on the canvas turns the view, and a quick one stirs the liquid as well
 * (`stirred`). A drag is given nothing of the sound and starts none, at any speed, on any page (Order 689, A). `drop`
 * ends a drag that something else takes over: a second finger, a page that leaves.
 */
export function hearDrag(canvas: Pick<HTMLElement, 'addEventListener' | 'setPointerCapture'>, drag: Drag, ways: DragWays): { drop(): void } {
  let pointer = -1
  const drop = (): void => {
    pointer = -1
    drag.up()
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!ways.open() || !e.isPrimary || e.button !== 0) return
    pointer = e.pointerId
    canvas.setPointerCapture(e.pointerId)
    drag.down(e.clientX, e.clientY, e.timeStamp / 1000, TOUCH.refPx, ways.wide?.() ?? 0)
  })
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== pointer) return
    const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
    for (const c of events.length ? events : [e]) {
      const s = drag.move(c.clientX, c.clientY, c.timeStamp / 1000)
      if (s) ways.stirred(s)
    }
  })
  const release = (e: PointerEvent): void => {
    if (e.pointerId === pointer) drop()
  }
  canvas.addEventListener('pointerup', release)
  canvas.addEventListener('pointercancel', release)
  canvas.addEventListener('lostpointercapture', release)
  return { drop }
}

/**
 * The pointer over the picture says what a press there would do (Order 693, M7): the open hand where a drag can begin
 * and the closed hand while one is held. Where a press begins none it writes nothing of its own, so that the sheet of
 * the page says the pointer: an arrow while the loader stands, while a film plays and on a notice (index.html, the one
 * declaration in the rule of #app, which everything in the page takes over; no comment stands beside it there, the
 * source of the page has a bar on its bytes). It is asked again at every press and every end of a press that the
 * canvas hears, after the ears of the drag and of the two fingers, which the page sets before it, and by the page
 * whenever it tells its interface something new. Returns the asking.
 */
export function showHand(canvas: Pick<HTMLElement, 'addEventListener'> & { style: { cursor: string } }, look: { readonly held: boolean }, can: () => boolean): () => void {
  let shown = ''
  const point = (): void => {
    const hand = !can() ? '' : look.held ? 'grabbing' : 'grab'
    if (hand === shown) return
    shown = hand
    canvas.style.cursor = hand
  }
  for (const type of ['pointerdown', 'pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, point)
  point()
  return point
}

export function stirAxis(s: Pick<Stir, 'x' | 'y' | 'strength'>, yawDeg: number): [number, number, number] {
  const yaw = (yawDeg * Math.PI) / 180
  const rate = s.strength * TOUCH.stirRate
  return [s.y * Math.cos(yaw) * rate, s.x * rate, -s.y * Math.sin(yaw) * rate]
}

export class MotionShake {
  private last = -Infinity
  private hits = 0
  static readonly threshold = 13
  static readonly withinSeconds = 0.7

  feed(ax: number, ay: number, az: number, t: number, gravity: boolean): boolean {
    const a = Math.hypot(ax, ay, az)
    const over = gravity ? Math.abs(a - 9.81) > MotionShake.threshold * 0.8 : a > MotionShake.threshold
    if (!over) return false
    if (t - this.last > MotionShake.withinSeconds) this.hits = 0
    if (t - this.last < 0.08) return false
    this.last = t
    this.hits++
    if (this.hits < 2) return false
    this.hits = 0
    return true
  }
}
