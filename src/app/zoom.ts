import { MOVES, mixRig, poseOfRig, rigOf, type Rig } from '../film/moves'
import { NEAR_MM, type Pose } from '../scene/cameras'
import { sphereCentreHeightMm, sphereRadiusMm } from '../scene/framing'
import { standBack, type Shaking } from './framing'

/**
 * The wheel of a visitor's mouse moves the camera of the live globe nearer and back. Everything of it is here and in
 * the few lines of src/app/app.ts that call it: no camera of a film, of the loop or of a tool knows it, and the
 * config names none of its numbers.
 *
 * The farthest stop is the camera the page has without it (`liveRig`, src/app/framing.ts): the framing the first
 * picture and the still of a lost drawing are made for. The nearest stop is `ZOOM.nearestMm` from the aim, further
 * back on a page that would spread a millimetre over more pixels than that distance was looked at with, and further
 * back on an upright screen until the view holds `leastAcrossMm` of the miniature from side to side. Between the two
 * the camera is mixed as a film mixes two cameras (`mixRig`): the distance by its ratio, the aim and the lens by the
 * share, so the focus goes from the wide camera's to the close camera's with the distance. The visitor's turn and
 * tilt are the far camera's own and stay at every distance. The near camera always stands inside what the far one
 * sees (`heldInView`): the wheel shows nothing of the room that the present framing does not.
 */
/** How far over the middle of the glass the nearest view aims, in mm (`ZOOM.aimHeightMm`). */
const CROWN_MM = 3.3

export const ZOOM = {
  /**
   * The nearest the camera stands from its aim, in mm, on a page `judgedHeightPx` high. The close camera of the judged
   * stills (the config's `macro`) stands at 150, and the harness draws it through its lens with many samples to a
   * pixel. The page draws every frame once and sharp, and enlarged past what the textures of the miniature hold, the
   * shading of its snow breaks up: the page's own view of the normals shows the pattern and its view of the colours
   * does not. The bump of that snow is the height one pixel further (`villageBump`, src/miniature/surface.ts), and
   * spread over too many pixels the slopes of neighbours no longer belong together; where the light grazes, that
   * flips lit and unlit. The pictures of the page, winter, all three qualities, 1080 px high, at the tilt the page
   * opens with: at 240 a hatched patch on the far slope of the snow, at 300 still dark, at 330 faint, at 365 a
   * sliver, at 406 none. So the camera stops at 446, with room to spare: 8.6 px of the page to a millimetre, and on a
   * page of 16 to 9 the glass nearly as high as the page. Tilted down, the far slope of the snow lies open and
   * carries that hatch at every distance, at the page's own framing too (from 12 degrees on at its far left turn):
   * it is the material's, no stop of the wheel mends it, and a nearer camera shows it larger.
   */
  nearestMm: 446,
  /** The height of the page that distance was looked at on. A higher page keeps those pixels to a millimetre: it stops further back. */
  judgedHeightPx: 1080,
  /** The least of the miniature the nearest view holds from side to side, in mm: what stops an upright screen. */
  leastAcrossMm: 64,
  /**
   * Where the nearest view aims when nothing points elsewhere: `crownMm` over the middle of the glass. At `nearestMm` a
   * page of 16 to 9 is as high as the glass and a little more. Aimed at the middle of the glass, the page held the glass
   * whole, with the same narrow air over it as under its lowest point: 12 px at 720 px of height and 18 px at 1080, 1.7
   * hundredths of the page, and a pointer below the middle took even that. The crown read as crowded against the edge
   * of the page. The lowest point of the glass is not seen at all: it stands in the base. So the view aims `crownMm`
   * higher, and the crown keeps the room the page's own framing gives it at the farthest stop: 4.3 hundredths of the
   * page's height, 31 px at 720 and 47 px at 1080. The page ends in the base that much higher, which is the nature of a
   * near view. The village's own height, where the close camera of the film aims, is 13 mm under the middle of the
   * glass: aimed there the page cut 63 px off the top of the glass at 720 px of height and kept the whole foot, which
   * read as a globe that did not fit and not as a view. The controls step back while the view is near
   * (src/ui/index.ts), so nothing lies over the base.
   */
  aimHeightMm: sphereCentreHeightMm + CROWN_MM,
  /** How far over the middle of the glass that is, in mm: what gives the crown its room. */
  crownMm: CROWN_MM,
  /**
   * How far from there the aim follows the pointer, in mm: to a side of the globe's axis, down and up. To a side the
   * page has room for the glass and more. Down it does not follow: an aim that went down would lift the glass in the
   * page and take the room over the crown, wherever the pointer was when the wheel turned. Up it follows a little,
   * which lowers the glass in the page and leaves the crown more.
   */
  reachSideMm: 24,
  reachDownMm: 0,
  reachUpMm: 2,
  /** One notch of a wheel is `notchPx` of its travel and brings the camera this share of an octave nearer. */
  notchPx: 100,
  octavesPerNotch: 0.25,
  /** A wheel that counts in lines: three lines are a notch. */
  linePx: 100 / 3,
  /** The most one event of a wheel may ask, in px of travel: a free spinning wheel sends many. */
  mostPx: 150,
  /** A pinch on a trackpad says its own scale (a wheel with the control key, e to the minus hundredth of its travel); the most of one event. */
  pinchMostPx: 25,
  /** A press of plus or minus, and each repeat while it is held, in octaves. */
  keyOctaves: 0.25,
  keyRepeatOctaves: 0.08,
  /** How fast the camera follows what was asked, per second: critically damped, never past it. */
  rate: 12,
  /** Below this the camera has arrived. */
  arrived: 1e-5,
  /** How long the still of a lost drawing takes from the size of a near view to its own, in ms, and how. */
  homeMs: 600,
  homeEase: 'cubic-bezier(0.22, 1, 0.36, 1)',
}

type V3 = [number, number, number]
const RAD = Math.PI / 180
const CLOSE = rigOf(MOVES.close)
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v)

/** The nearest distance of a screen: `ZOOM.nearestMm`, kept to the pixels it was looked at with and to the least width of the view. */
export function nearestMm(fovDeg: number, aspect: number, heightPx: number): number {
  const t = Math.tan((fovDeg * RAD) / 2)
  const sharp = (ZOOM.nearestMm * Math.max(1, heightPx)) / ZOOM.judgedHeightPx
  const across = ZOOM.leastAcrossMm / (2 * t * Math.max(aspect, 1e-3))
  return Math.max(ZOOM.nearestMm, sharp, across)
}

/**
 * What one event of a wheel asks, in octaves nearer (positive) or back. A wheel forward comes nearer, as on a map. A
 * wheel with notches, a free spinning one and a trackpad all say a travel, in pixels, lines or pages: the same travel
 * asks the same. With the control key the travel is a pinch's own scale.
 */
export function wheelOctaves(deltaY: number, deltaMode: number, pinch: boolean, pagePx: number): number {
  const px = deltaMode === 1 ? deltaY * ZOOM.linePx : deltaMode === 2 ? deltaY * pagePx : deltaY
  if (!Number.isFinite(px) || px === 0) return 0
  if (pinch) return -clamp(px, -ZOOM.pinchMostPx, ZOOM.pinchMostPx) / 100 / Math.LN2
  return (-clamp(px, -ZOOM.mostPx, ZOOM.mostPx) / ZOOM.notchPx) * ZOOM.octavesPerNotch
}

const axes = (rig: Rig): { dir: V3; right: V3; up: V3; pos: V3 } => {
  const yaw = rig.yawDeg * RAD
  const pitch = rig.pitchDeg * RAD
  const dir: V3 = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)]
  const rl = Math.hypot(dir[2], dir[0])
  const right: V3 = [dir[2] / rl, 0, -dir[0] / rl]
  const up: V3 = [right[2] * dir[1], right[0] * dir[2] - right[2] * dir[0], -right[0] * dir[1]]
  const pos: V3 = [(rig.aimXMm ?? 0) + dir[0] * rig.distanceMm, rig.aimHeightMm + dir[1] * rig.distanceMm, (rig.aimZMm ?? 0) + dir[2] * rig.distanceMm]
  return { dir, right, up, pos }
}

/** Where a rig stands, in mm. */
export const standsAt = (rig: Rig): V3 => axes(rig).pos

/** How far a rig stands from the glass of a globe whose middle is at `centre`, in mm: under `NEAR_MM` the near plane could cut it. */
export function clearOfGlass(rig: Rig, centre: readonly [number, number, number] = [0, sphereCentreHeightMm, 0]): number {
  const p = standsAt(rig)
  return Math.hypot(p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]) - sphereRadiusMm
}

/** The least a rig must stand from the glass for its near plane to stay before it in every corner of a frame of this shape. */
export function leastClearMm(fovDeg: number, aspect: number): number {
  const t = Math.tan((fovDeg * RAD) / 2)
  return NEAR_MM * Math.hypot(1, t, t * aspect)
}

/** The glass on a page of `width` by `height`, as `framingOfRig` (src/app/framing.ts) says it, for a rig that may aim beside the axis. */
export function glassOn(rig: Rig, width: number, height: number): { cx: number; cy: number; r: number } {
  const { dir, right, up, pos } = axes(rig)
  const f = height / 2 / Math.tan((rig.fovDeg * RAD) / 2)
  const v: V3 = [-pos[0], sphereCentreHeightMm - pos[1], -pos[2]]
  const depth = -(v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2])
  const d = Math.hypot(v[0], v[1], v[2])
  return {
    cx: width / 2 + (f * (v[0] * right[0] + v[2] * right[2])) / depth,
    cy: height / 2 - (f * (v[0] * up[0] + v[1] * up[1] + v[2] * up[2])) / depth,
    r: (f * sphereRadiusMm) / Math.sqrt(d * d - sphereRadiusMm * sphereRadiusMm),
  }
}

/**
 * The aim of the nearest view, held where its camera stands inside what the far camera sees. The two look the same way
 * through the same lens, so the near one then sees nothing the far one does not: nothing of the room that the present
 * framing leaves out comes into the picture, however often the pointer pulled the aim and however little room a screen
 * has between its two stops. An aim that asks for more comes back toward the far camera's own, along the line between
 * the two. `distanceMm` is where the nearest view stands from its aim.
 */
export function heldInView(far: Rig, aspect: number, distanceMm: number, aim: readonly [number, number, number]): V3 {
  const { dir, right, up } = axes(far)
  const home: V3 = [far.aimXMm ?? 0, far.aimHeightMm, far.aimZMm ?? 0]
  const d: V3 = [aim[0] - home[0], aim[1] - home[1], aim[2] - home[2]]
  const t = Math.tan((far.fovDeg * RAD) / 2)
  // How far the near camera stands before the far one, less what its aim takes of that, times the lens: the half
  // height of the far view where the near camera stands. Its place across and up must lie within it.
  const room = Math.max(0, far.distanceMm - distanceMm) * t
  const back = (d[0] * dir[0] + d[1] * dir[1] + d[2] * dir[2]) * t
  const across = Math.abs(d[0] * right[0] + d[1] * right[1] + d[2] * right[2]) / Math.max(aspect, 1e-3) + back
  const upward = Math.abs(d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) + back
  const most = Math.max(across, upward)
  if (!(most > room)) return [aim[0], aim[1], aim[2]]
  const held = room / most
  return [home[0] + d[0] * held, home[1] + d[1] * held, home[2] + d[2] * held]
}

export class Zoom {
  /** The share of the way from the farthest stop (0) to the nearest (1) the camera has come. */
  share = 0
  private want = 0
  private speed = 0
  /** Where the nearest view aims, in mm from the village's middle: across, up and along. */
  private off: V3 = [0, 0, 0]
  /** The point the camera goes toward while it comes nearer: what was under the pointer when it was asked. */
  private pull: V3 | null = null
  private far: Rig | null = null
  private near: Rig | null = null
  /** The rig of the last picture. */
  seen: Rig | null = null
  /** The octaves between the two stops on the screen of the last picture: 0 where it has no room to come nearer. */
  span = 0

  /** Where the camera is asked to be, as a share. */
  get asked(): number {
    return this.want
  }

  /** The page opens at the farthest stop, and a film or the loop that the menu plays leaves it there. */
  reset(): void {
    this.share = 0
    this.want = 0
    this.speed = 0
    this.off = [0, 0, 0]
    this.pull = null
  }

  /**
   * Asks the camera `octaves` nearer, or back. `at` is where the pointer is, from the middle of the picture in half
   * heights, right and up: a camera that comes nearer goes toward what is under it, so that it stays under it. A key
   * points nowhere and a camera that goes back points nowhere: it goes straight, toward the whole globe.
   */
  ask(octaves: number, at: readonly [number, number] | null = null): void {
    if (!(this.span > 0) || !Number.isFinite(octaves) || octaves === 0) return
    this.want = clamp(this.want + octaves / this.span, 0, 1)
    this.pull = octaves > 0 && at ? this.under(at[0], at[1]) : null
  }

  /** The point under the pointer: where its ray meets the upright plane through the globe's axis that faces the camera. */
  private under(x: number, y: number): V3 | null {
    const rig = this.seen
    if (!rig || !Number.isFinite(x) || !Number.isFinite(y)) return null
    const { dir, right, up, pos } = axes(rig)
    const t = Math.tan((rig.fovDeg * RAD) / 2)
    const ray: V3 = [-dir[0] + t * (x * right[0] + y * up[0]), -dir[1] + t * (x * right[1] + y * up[1]), -dir[2] + t * (x * right[2] + y * up[2])]
    const rl = Math.hypot(dir[0], dir[2])
    const n: V3 = [dir[0] / rl, 0, dir[2] / rl]
    const toward = ray[0] * n[0] + ray[2] * n[2]
    if (!(toward < 0)) return null
    const s = -(pos[0] * n[0] + pos[2] * n[2]) / toward
    return s > 0 ? [pos[0] + s * ray[0], pos[1] + s * ray[1], pos[2] + s * ray[2]] : null
  }

  /**
   * One frame of `dt` seconds. The camera follows what was asked as a critically damped spring does, by its exact
   * step, so it starts and stops without a step at any frame rate; it never runs on after the wheel has turned back
   * and never passes where it was asked to be, so it is never beyond a stop. With reduced motion (`still`) it is where
   * it was asked to be at once: the picture moves with the wheel and not after it.
   */
  tick(dt: number, still = false): void {
    const from = this.share
    const y = from - this.want
    if (still || (Math.abs(y) < ZOOM.arrived && Math.abs(this.speed) < ZOOM.arrived * ZOOM.rate)) {
      this.share = this.want
      this.speed = 0
    } else if (dt > 0) {
      const w = ZOOM.rate
      let v = y * this.speed > 0 ? 0 : this.speed
      let a = v + w * y
      if (y * a <= 0) {
        a = 0
        v = -w * y
      }
      const e = Math.exp(-w * dt)
      this.share = clamp(this.want + (y + a * dt) * e, 0, 1)
      this.speed = (v - w * a * dt) * e
    }
    if (this.share > from) this.keep(from)
    else if (this.share === 0 && this.want === 0) {
      this.off = [0, 0, 0]
      this.pull = null
    }
  }

  /** Moves the aim of the nearest view so that the point the camera goes toward stays where it is in the picture. */
  private keep(from: number): void {
    const far = this.far
    const near = this.near
    const to = this.pull
    if (!far || !near || !to || !(this.span > 0)) return
    const k = Math.pow(near.distanceMm / far.distanceMm, this.share - from)
    const home: V3 = [far.aimXMm ?? 0, far.aimHeightMm, far.aimZMm ?? 0]
    // The aim the last picture had, which `heldInView` may have brought back from what was asked.
    const aim: V3 = [near.aimXMm ?? 0, near.aimHeightMm, near.aimZMm ?? 0]
    const next: V3 = [0, 0, 0]
    for (let i = 0; i < 3; i++) {
      const was = home[i]! + (aim[i]! - home[i]!) * from
      next[i] = home[i]! + (to[i]! + (was - to[i]!) * k - home[i]!) / this.share
    }
    const side = Math.hypot(next[0], next[2])
    const held = side > ZOOM.reachSideMm ? ZOOM.reachSideMm / side : 1
    this.off = [next[0] * held, clamp(next[1] - ZOOM.aimHeightMm, -ZOOM.reachDownMm, ZOOM.reachUpMm), next[2] * held]
  }

  /**
   * The camera of this frame. `far` is the page's own (`liveRig`), with the visitor's turn and tilt and the shake's
   * standing back in it. For a shake the camera goes all the way back to it with the lift and comes home after the
   * landing as that camera does (`standBack`): the shake is seen whole, by its own camera, and the distance the
   * visitor chose is there again when the globe has landed.
   */
  rig(far: Rig, aspect: number, heightPx: number, at: Shaking | null = null): Rig {
    const distanceMm = Math.min(far.distanceMm, nearestMm(far.fovDeg, aspect, heightPx))
    const aim = heldInView(far, aspect, distanceMm, [this.off[0], ZOOM.aimHeightMm + this.off[1], this.off[2]])
    const near: Rig = {
      ...far,
      distanceMm,
      aimHeightMm: aim[1],
      aimXMm: aim[0],
      aimZMm: aim[2],
      apertureMm: CLOSE.apertureMm,
      focusShiftMm: CLOSE.focusShiftMm,
    }
    this.far = far
    this.near = near
    this.span = Math.log2(far.distanceMm / near.distanceMm)
    const share = this.span > 0 && this.share > 0 ? this.share * (1 - clamp(standBack(at), 0, 1)) : 0
    this.seen = share > 0 ? mixRig(far, near, share) : far
    return this.seen
  }

  pose(far: Rig, aspect: number, heightPx: number, at: Shaking | null = null): Pose {
    return poseOfRig(this.rig(far, aspect, heightPx, at))
  }

  /**
   * The drawing is lost while the view is near. The still that takes its place is made for the farthest stop, and the
   * page that is loaded again opens there. So the still is laid where it belongs, and its layer begins enlarged about
   * the glass, as large as the near view held it, and comes to its own size: one move back, not a jump between two
   * sizes. With reduced motion it stands at its own size at once. `own` says where the still holds the glass; it is
   * asked only when there is a way to go. What comes back settles when the still has come to its place, and is null
   * where nothing moves: the page is not loaded again before then (`hold`, src/app/lost.ts). A load in the middle
   * of the way would leave the still at one size and open the page at another. It is the move's own end and not a
   * count of its length: a browser that is busy with the lost context starts the move late.
   */
  home(layer: HTMLElement | null, own: () => { cx: number; cy: number; r: number }, width: number, height: number, still: boolean): PromiseLike<unknown> | null {
    const from = this.seen && this.share > 0 ? glassOn(this.seen, width, height) : null
    this.reset()
    if (!layer || !from || still || typeof layer.animate !== 'function') return null
    const to = own()
    const s = from.r / to.r
    if (!(s > 1.01) || !Number.isFinite(s)) return null
    layer.style.transformOrigin = '0 0'
    const move = layer.animate([{ transform: `matrix(${s},0,0,${s},${from.cx - s * to.cx},${from.cy - s * to.cy})` }, { transform: 'matrix(1,0,0,1,0,0)' }], { duration: ZOOM.homeMs, easing: ZOOM.homeEase }) as Animation | undefined
    return new Promise<void>((come) => {
      if (move) move.onfinish = move.oncancel = (): void => come()
    })
  }
}

export interface ZoomEars {
  /** Whether the live globe is on show and drawn: only then does the wheel move anything. */
  open(): boolean
  /** A second finger is on the glass: what the first was doing, a turn or a stir, is over. */
  twoFingers(): void
}

/**
 * The ways in. The wheel over the canvas, and with the control key the pinch of a trackpad, which a browser sends as
 * such a wheel: there the page's own zoom is held off, and only there. Two fingers on the canvas. Plus and minus,
 * which no control of the page uses; with the control, command or alt key they are the browser's own and are left to it.
 */
export function hearZoom(zoom: Zoom, canvas: HTMLElement, page: Window, ears: ZoomEars): void {
  const at = (x: number, y: number): [number, number] => {
    const r = canvas.getBoundingClientRect()
    const half = Math.max(1, r.height) / 2
    return [(x - r.left - r.width / 2) / half, (r.top + r.height / 2 - y) / half]
  }

  canvas.addEventListener(
    'wheel',
    (e) => {
      // A travel that is mostly sideways is the browser's: a trackpad goes back and forth through the history with it.
      if (!ears.open() || e.deltaY === 0 || (!e.ctrlKey && Math.abs(e.deltaX) > Math.abs(e.deltaY))) return
      e.preventDefault()
      zoom.ask(wheelOctaves(e.deltaY, e.deltaMode, e.ctrlKey, page.innerHeight), at(e.clientX, e.clientY))
    },
    { passive: false },
  )

  const fingers = new Map<number, [number, number]>()
  let apart = 0
  const pair = (): [[number, number], [number, number]] | null => {
    const [a, b] = [...fingers.values()]
    return fingers.size === 2 && a && b ? [a, b] : null
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'touch') return
    fingers.set(e.pointerId, [e.clientX, e.clientY])
    const two = pair()
    apart = two && ears.open() ? Math.hypot(two[0][0] - two[1][0], two[0][1] - two[1][1]) : 0
    if (apart > 0) ears.twoFingers()
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId)) return
    fingers.set(e.pointerId, [e.clientX, e.clientY])
    const two = pair()
    if (!two || !(apart > 0) || !ears.open()) return
    const now = Math.hypot(two[0][0] - two[1][0], two[0][1] - two[1][1])
    if (!(now > 0)) return
    zoom.ask(Math.log2(now / apart), at((two[0][0] + two[1][0]) / 2, (two[0][1] + two[1][1]) / 2))
    apart = now
  })
  const lifted = (e: PointerEvent): void => {
    if (!fingers.delete(e.pointerId)) return
    apart = 0
  }
  canvas.addEventListener('pointerup', lifted)
  canvas.addEventListener('pointercancel', lifted)
  // A finger whose capture is lost is forgotten as on its lifting, as the drag drops it (src/app/gestures.ts,
  // `hearDrag`). Its lifting may then be told to something else and never to the canvas: a finger that stayed in the
  // count would make the next finger alone a second one, which zooms and turns nothing.
  canvas.addEventListener('lostpointercapture', lifted)
  // A capture that goes elsewhere before the browser has given it to the canvas is told to the canvas neither as a loss
  // nor as a lifting (measured in a real browser, tools/promises.mjs, M2). The lifting is told to what took the finger,
  // and so to the page: it is heard there as well, before anything else in the page can keep it.
  page.addEventListener('pointerup', lifted, true)
  page.addEventListener('pointercancel', lifted, true)

  page.addEventListener('keydown', (e) => {
    if (!ears.open() || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return
    const t = e.target
    if (t instanceof HTMLElement && (t.isContentEditable || t.matches('input, textarea, select'))) return
    const by = e.key === '+' || e.key === '=' ? 1 : e.key === '-' || e.key === '_' ? -1 : 0
    if (by !== 0) zoom.ask(by * (e.repeat ? ZOOM.keyRepeatOctaves : ZOOM.keyOctaves))
  })
}
