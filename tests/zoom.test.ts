import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { FRAME, framingOfRig, livePath, livePose, liveRig, roomUnder, standBack, type Shaking } from '../src/app/framing'
import { Drag, Look, hearDrag } from '../src/app/gestures'
import { LIVE, LiveSession, type LiveSim } from '../src/app/session'
import { ZOOM, Zoom, clearOfGlass, glassOn, hearZoom, heldInView, leastClearMm, nearestMm, standsAt, wheelOctaves } from '../src/app/zoom'
import { config } from '../src/config'
import { MOVES, rigOf, type Rig } from '../src/film/moves'
import { beatSeconds } from '../src/film/timeline'
import { NEAR_MM } from '../src/scene/cameras'
import { sphereCentreHeightMm, sphereRadiusMm } from '../src/scene/framing'
import type { GlobePose } from '../src/shake/table'

/**
 * The wheel of the visitor's page (src/app/zoom.ts): the two stops, the glass, the way there, the ways in, and that
 * no page but the visitor's knows it.
 */

const RAD = Math.PI / 180
const L = config.live
const WIDE = rigOf(MOVES.wide)
const CLOSE = rigOf(MOVES.close)
const bar = config.film.beatsPerBar

const screens: [string, number, number][] = [
  ['320 x 568', 320, 568],
  ['360 x 800', 360, 800],
  ['phone', config.formats.phone.width, config.formats.phone.height],
  ['tablet', config.formats.tablet.width, config.formats.tablet.height],
  ['4 to 5', 800, 1000],
  ['square', 1000, 1000],
  ['5 to 4', 1280, 1024],
  ['hd', config.formats.hd.width, config.formats.hd.height],
  ['phone on its side', config.formats.phone.height, config.formats.phone.width],
  ['2560 x 1080', 2560, 1080],
  ['3840 x 2160', 3840, 2160],
]
const yaws = [-L.orbitYawDeg, -L.orbitYawDeg / 2, 0, L.orbitYawDeg / 2, L.orbitYawDeg]
/** The two pages of 16 to 9 the nearest stop is judged at, and the least of a page's height its crown keeps over it there. */
const SIXTEEN_NINE: readonly (readonly [number, number])[] = [[1280, 720], [1920, 1080]]
const CROWN = 0.04
/** The tilt a visitor adds to the camera's own: from the lowest the page lets it be to the highest, and past both. */
const pitches = [L.orbitPitchMinDeg - WIDE.pitchDeg - 5, L.orbitPitchMinDeg - WIDE.pitchDeg, 0, (L.orbitPitchMaxDeg - WIDE.pitchDeg) / 2, L.orbitPitchMaxDeg - WIDE.pitchDeg, L.orbitPitchMaxDeg - WIDE.pitchDeg + 5]
/** Where a pointer can be in the picture, in half heights from its middle: the middle, the edges and the corners, and past them. */
const pointers = (a: number): [number, number][] => [
  [0, 0],
  [-a, -1],
  [a, -1],
  [-a, 1],
  [a, 1],
  [0, 1],
  [0, -1],
  [-a, 0],
  [a, 0],
  [3 * a, -3],
  [-3 * a, 3],
]

const far = (w: number, h: number, yaw = 0, pitch = 0, at: Shaking | null = null, controls: number | null = null): Rig => liveRig(w / h, yaw, pitch, roomUnder(h, controls, w), at)

/** Brings a camera as near as it goes, toward `at`, and gives every rig on the way: two seconds of a wheel, then three of rest. */
function comeNear(zoom: Zoom, rig: Rig, w: number, h: number, at: readonly [number, number] | null, dt = 1 / 30): Rig[] {
  const a = w / h
  const seen: Rig[] = [zoom.rig(rig, a, h)]
  const turning = Math.round(2 / dt)
  const frames = Math.round(5 / dt)
  for (let i = 0; i < frames; i++) {
    // A wheel that keeps turning: every frame asks a little more, as a trackpad does. Six octaves in all, more than any screen has.
    if (i < turning) zoom.ask(6 / turning, at)
    zoom.tick(dt)
    seen.push(zoom.rig(rig, a, h))
  }
  return seen
}

const centreOf = (g: GlobePose): [number, number, number] => {
  const H = sphereCentreHeightMm
  const ay = H * Math.cos(g.tiltZ)
  return [-H * Math.sin(g.tiltZ) + g.x, ay * Math.cos(g.tiltX) + g.y, ay * Math.sin(g.tiltX) + g.z]
}

/** Where a point is in the picture of a rig, in half heights from its middle, right and up. */
function pictured(rig: Rig, p: readonly [number, number, number]): [number, number] {
  const yaw = rig.yawDeg * RAD
  const pitch = rig.pitchDeg * RAD
  const dir = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)] as const
  const rl = Math.hypot(dir[2], dir[0])
  const right = [dir[2] / rl, 0, -dir[0] / rl] as const
  const up = [right[2] * dir[1], right[0] * dir[2] - right[2] * dir[0], -right[0] * dir[1]] as const
  const pos = standsAt(rig)
  const v = [p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]] as const
  const depth = -(v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2])
  const t = Math.tan((rig.fovDeg * RAD) / 2)
  return [(v[0] * right[0] + v[2] * right[2]) / depth / t, (v[0] * up[0] + v[1] * up[1] + v[2] * up[2]) / depth / t]
}

describe('the wheel: where the page opens', () => {
  it('opens at the present framing: with nothing asked the camera is the page own, number for number, on every screen and at every turn', () => {
    for (const [name, w, h] of screens) {
      for (const yaw of yaws) {
        for (const pitch of pitches) {
          for (const controls of [null, Math.round(0.152 * h)]) {
            const zoom = new Zoom()
            const under = roomUnder(h, controls, w)
            expect(zoom.share, name).toBe(0)
            expect(zoom.asked, name).toBe(0)
            zoom.tick(1 / 60)
            const rig = liveRig(w / h, yaw, pitch, under)
            expect(zoom.rig(rig, w / h, h), `${name} ${yaw} ${pitch}`).toBe(rig)
            expect(zoom.pose(rig, w / h, h), `${name} ${yaw} ${pitch}`).toEqual(livePose(w / h, yaw, pitch, under))
          }
        }
      }
    }
  })

  it('is the page own camera through a whole shake while nothing was asked', () => {
    const [w, h] = [config.formats.hd.width, config.formats.hd.height]
    const zoom = new Zoom()
    for (let b = 0; b <= bar; b += 0.05) {
      const at: Shaking = { beat: b, sinceLanding: 1e9 }
      zoom.tick(1 / 60)
      expect(zoom.pose(far(w, h, 0, 0, at), w / h, h, at)).toEqual(livePose(w / h, 0, 0, roomUnder(h, null, w), at))
    }
  })

  it('is there again after a film or the loop was played, and after the still of a lost drawing took the picture', () => {
    const [w, h] = [config.formats.hd.width, config.formats.hd.height]
    const zoom = new Zoom()
    comeNear(zoom, far(w, h), w, h, [0.4, 0.2])
    expect(zoom.share).toBe(1)
    zoom.reset()
    expect(zoom.share).toBe(0)
    expect(zoom.asked).toBe(0)
    const rig = far(w, h)
    expect(zoom.rig(rig, w / h, h)).toBe(rig)
  })
})

describe('the wheel: the two stops', () => {
  it('stops nearest at 446 mm on a page of 1080 px, further back than the close camera of the judged stills, and never nearer on any screen', () => {
    expect(ZOOM.nearestMm).toBe(446)
    expect(ZOOM.judgedHeightPx).toBe(1080)
    expect(ZOOM.nearestMm).toBeGreaterThan(CLOSE.distanceMm)
    const hd = config.formats.hd
    expect(nearestMm(WIDE.fovDeg, hd.width / hd.height, hd.height)).toBe(ZOOM.nearestMm)
    for (const [name, w, h] of screens) expect(nearestMm(WIDE.fovDeg, w / h, h), name).toBeGreaterThanOrEqual(ZOOM.nearestMm)
  })

  it('never spreads a millimetre of the miniature over more of the page than the nearest stop was looked at with, on any screen', () => {
    const t = Math.tan((WIDE.fovDeg * RAD) / 2)
    const looked = ZOOM.judgedHeightPx / (2 * t * ZOOM.nearestMm)
    expect(looked).toBeGreaterThan(8.6)
    expect(looked).toBeLessThan(8.63)
    for (const [name, w, h] of screens) expect(h / (2 * t * nearestMm(WIDE.fovDeg, w / h, h)), name).toBeLessThanOrEqual(looked + 1e-9)
    for (const h of [1081, 1200, 1440, 1600, 2160, 4320]) expect(h / (2 * t * nearestMm(WIDE.fovDeg, 16 / 9, h)), String(h)).toBeCloseTo(looked, 9)
  })

  it('stands further back on a page higher than the judged one, by its height: the same pixels to a millimetre', () => {
    expect(nearestMm(WIDE.fovDeg, 16 / 9, 2160)).toBeCloseTo(2 * ZOOM.nearestMm, 9)
    expect(nearestMm(WIDE.fovDeg, 16 / 9, 1440)).toBeCloseTo((ZOOM.nearestMm * 1440) / ZOOM.judgedHeightPx, 9)
    expect(nearestMm(WIDE.fovDeg, 16 / 9, 720)).toBe(ZOOM.nearestMm)
  })

  it('holds the least width of the miniature on an upright screen', () => {
    const t = Math.tan((WIDE.fovDeg * RAD) / 2)
    for (const [name, w, h] of screens) {
      const across = 2 * t * (w / h) * nearestMm(WIDE.fovDeg, w / h, h)
      expect(across, name).toBeGreaterThanOrEqual(ZOOM.leastAcrossMm - 1e-9)
    }
    // The miniature stands inside the glass: the least width is less than the glass is wide.
    expect(ZOOM.leastAcrossMm).toBeLessThan(2 * sphereRadiusMm)
  })

  it('goes from the present framing to the nearest stop and no further, at every yaw and pitch, on every screen, wherever the pointer is', () => {
    for (const [name, w, h] of screens) {
      const a = w / h
      for (const yaw of yaws) {
        for (const pitch of pitches) {
          const rig = far(w, h, yaw, pitch)
          const least = Math.min(rig.distanceMm, nearestMm(rig.fovDeg, a, h))
          // Every screen of the list has room to come nearer but the one 2160 px high: the stop that keeps its pixels to
          // a millimetre lies behind its present framing, and there the wheel moves nothing.
          const room = least < rig.distanceMm
          expect(room, name).toBe(name !== '3840 x 2160')
          for (const at of [null, ...pointers(a)]) {
            const zoom = new Zoom()
            const seen = comeNear(zoom, rig, w, h, at)
            // One check for a whole way: what broke on it, in words.
            const broke: string[] = []
            let before = Infinity
            seen.forEach((r, i) => {
              if (!(r.distanceMm <= rig.distanceMm + 1e-9)) broke.push(`frame ${i}: ${r.distanceMm} mm is past the farthest stop`)
              if (!(r.distanceMm >= least - 1e-9)) broke.push(`frame ${i}: ${r.distanceMm} mm is nearer than the nearest stop`)
              // Nearer at every frame while the wheel asks for nearer: no step back, no swing.
              if (!(r.distanceMm <= before + 1e-9)) broke.push(`frame ${i}: a step back`)
              before = r.distanceMm
              // The turn and the tilt are the visitor's at every distance.
              if (r.yawDeg !== rig.yawDeg || r.pitchDeg !== rig.pitchDeg || r.fovDeg !== rig.fovDeg) broke.push(`frame ${i}: the turn, the tilt or the lens moved`)
            })
            const tag = `${name} yaw ${yaw} pitch ${pitch} pointer ${at}`
            expect(broke, tag).toEqual([])
            expect(zoom.share, tag).toBe(room ? 1 : 0)
            expect(seen[seen.length - 1]!.distanceMm, tag).toBeCloseTo(least, 9)
            if (!room) for (const r of seen) expect(r, tag).toBe(rig)
          }
        }
      }
    }
  })

  it('comes all the way back to the present framing, and its aim with it', () => {
    for (const [name, w, h] of screens) {
      const a = w / h
      const rig = far(w, h, 20, 6)
      const zoom = new Zoom()
      comeNear(zoom, rig, w, h, [a, 1])
      let before = 0
      for (let i = 0; i < 300; i++) {
        if (i < 120) zoom.ask(-0.05, [a, 1])
        zoom.tick(1 / 60)
        const r = zoom.rig(rig, a, h)
        expect(r.distanceMm, name).toBeGreaterThanOrEqual(before - 1e-9)
        expect(r.distanceMm, name).toBeLessThanOrEqual(rig.distanceMm + 1e-9)
        before = r.distanceMm
      }
      expect(zoom.share, name).toBe(0)
      expect(zoom.rig(rig, a, h), name).toBe(rig)
      // What the pointer had pulled the aim to is forgotten at the far stop: the next way in starts from the village.
      zoom.ask(100)
      for (let i = 0; i < 400; i++) zoom.tick(1 / 60)
      const near = zoom.rig(rig, a, h)
      // A page with no room to come nearer has no near view: its camera is the far one.
      if (!(nearestMm(rig.fovDeg, a, h) < rig.distanceMm)) {
        expect(near, name).toBe(rig)
        continue
      }
      expect(near.aimXMm, name).toBe(0)
      expect(near.aimZMm, name).toBe(0)
      // The middle of the glass, or as near to it as the far camera sees (`heldInView`): an upright screen has less room.
      expect(near.aimHeightMm, name).toBe(heldInView(rig, a, near.distanceMm, [0, ZOOM.aimHeightMm, 0])[1])
    }
  })
})

describe('the wheel: the glass', () => {
  it('never stands inside the glass and never cuts it with the near plane, at every yaw and pitch, on every screen, wherever the pointer pulled the aim', () => {
    let least = Infinity
    for (const [name, w, h] of screens) {
      const a = w / h
      for (const yaw of yaws) {
        for (const pitch of pitches) {
          const rig = far(w, h, yaw, pitch)
          const need = leastClearMm(rig.fovDeg, a)
          for (const at of [null, ...pointers(a)]) {
            let clear = Infinity
            for (const r of comeNear(new Zoom(), rig, w, h, at)) clear = Math.min(clear, clearOfGlass(r))
            least = Math.min(least, clear)
            expect(clear, `${name} yaw ${yaw} pitch ${pitch} pointer ${at}`).toBeGreaterThanOrEqual(need)
          }
        }
      }
    }
    // By a wide margin: more than twice the reach of the near plane.
    expect(least).toBeGreaterThan(2 * NEAR_MM)
  })

  it('never sees past the present framing: the camera stands inside what the far camera sees, at every yaw and pitch, on every screen, however the pointer pulled the aim', () => {
    // Two cameras that look the same way through the same lens: the one that stands inside the view of the other sees
    // nothing the other does not. So no edge of the room that the present framing leaves out can come into the picture.
    const inside = (farRig: Rig, r: Rig, a: number): number => {
      const yaw = farRig.yawDeg * RAD
      const pitch = farRig.pitchDeg * RAD
      const dir = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)] as const
      const rl = Math.hypot(dir[2], dir[0])
      const right = [dir[2] / rl, 0, -dir[0] / rl] as const
      const up = [right[2] * dir[1], right[0] * dir[2] - right[2] * dir[0], -right[0] * dir[1]] as const
      const [p, q] = [standsAt(r), standsAt(farRig)]
      const v = [p[0] - q[0], p[1] - q[1], p[2] - q[2]] as const
      const before = -(v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2])
      const t = Math.tan((farRig.fovDeg * RAD) / 2)
      // How far the camera is past the far view's edge, in mm: nothing or less when it is inside.
      return Math.max(Math.abs(v[0] * up[0] + v[1] * up[1] + v[2] * up[2]) - before * t, Math.abs(v[0] * right[0] + v[2] * right[2]) - before * t * a, -before)
    }
    let pulled = 0
    for (const [name, w, h] of screens) {
      const a = w / h
      for (const yaw of yaws) {
        for (const pitch of pitches) {
          const rig = far(w, h, yaw, pitch)
          for (const at of [null, ...pointers(a)]) {
            const zoom = new Zoom()
            let worst = -Infinity
            for (const r of comeNear(zoom, rig, w, h, at)) worst = Math.max(worst, inside(rig, r, a))
            // Back half the way and in again toward the same place, three times: the pointer pulls the aim as far as it goes.
            for (let again = 0; again < 3 && at; again++) {
              zoom.ask(-zoom.span / 2)
              for (let i = 0; i < 90; i++) {
                zoom.tick(1 / 30)
                worst = Math.max(worst, inside(rig, zoom.rig(rig, a, h), a))
              }
              for (const r of comeNear(zoom, rig, w, h, at)) worst = Math.max(worst, inside(rig, r, a))
            }
            expect(worst, `${name} yaw ${yaw} pitch ${pitch} pointer ${at}`).toBeLessThan(1e-9)
            // And at another turn and tilt than the one the aim was pulled at.
            for (const [y2, p2] of [[-yaw, pitches[1]!], [yaw, pitches[4]!], [0, 0]] as const) {
              const other = far(w, h, y2, p2)
              expect(inside(other, zoom.rig(other, a, h), a), `${name} pulled at yaw ${yaw} pitch ${pitch} pointer ${at}, seen at ${y2} ${p2}`).toBeLessThan(1e-9)
            }
          }
          // Without the hold the aim would leave the far view somewhere: the check is not empty.
          const raw: [number, number, number] = [0, ZOOM.aimHeightMm + ZOOM.reachUpMm, 0]
          const least = Math.min(rig.distanceMm, nearestMm(rig.fovDeg, a, h))
          const held = heldInView(rig, a, least, raw)
          if (Math.hypot(held[0] - raw[0], held[1] - raw[1], held[2] - raw[2]) > 1e-6) pulled++
        }
      }
    }
    expect(pulled).toBeGreaterThan(0)
  })

  it('leaves an aim alone that the far camera sees, and brings one that it does not back along the line to its own', () => {
    const [w, h] = [config.formats.hd.width, config.formats.hd.height]
    const rig = far(w, h)
    const least = nearestMm(rig.fovDeg, w / h, h)
    // The village, where the nearest view aims by itself, is well inside on a page of 1080.
    expect(heldInView(rig, w / h, least, [0, ZOOM.aimHeightMm, 0])).toEqual([0, ZOOM.aimHeightMm, 0])
    const high = heldInView(rig, w / h, least, [0, ZOOM.aimHeightMm + 60, 0])
    expect(high[0]).toBe(0)
    expect(high[2]).toBe(0)
    expect(high[1]).toBeGreaterThan(ZOOM.aimHeightMm)
    expect(high[1]).toBeLessThan(ZOOM.aimHeightMm + 60)
    // A screen with no room between its stops keeps the far camera's own aim.
    expect(heldInView(rig, w / h, rig.distanceMm, [10, 90, -5])).toEqual([0, rig.aimHeightMm, 0])
  })

  it('needs as much room as the far corner of the near plane reaches', () => {
    const t = Math.tan((16 * RAD) / 2)
    expect(leastClearMm(16, 16 / 9)).toBeCloseTo(NEAR_MM * Math.hypot(1, t, (t * 16) / 9), 12)
    expect(leastClearMm(16, 16 / 9)).toBeGreaterThan(NEAR_MM)
  })

  it('keeps the middle of the picture inside the glass and on the miniature: the globe is never lost', () => {
    const inner = sphereRadiusMm - config.globe.glassThicknessMm
    for (const [name, w, h] of screens) {
      const a = w / h
      for (const yaw of yaws) {
        for (const pitch of pitches) {
          const rig = far(w, h, yaw, pitch)
          const low = Math.min(rig.aimHeightMm, ZOOM.aimHeightMm - ZOOM.reachDownMm) - 1e-9
          const high = Math.max(rig.aimHeightMm, ZOOM.aimHeightMm + ZOOM.reachUpMm) + 1e-9
          for (const at of pointers(a)) {
            const broke: string[] = []
            comeNear(new Zoom(), rig, w, h, at).forEach((r, i) => {
              const aim = [r.aimXMm ?? 0, r.aimHeightMm, r.aimZMm ?? 0] as const
              if (!(Math.hypot(aim[0], aim[1] - sphereCentreHeightMm, aim[2]) < inner)) broke.push(`frame ${i}: the aim ${aim} is not inside the glass`)
              if (!(Math.hypot(aim[0], aim[2]) <= ZOOM.reachSideMm + 1e-9)) broke.push(`frame ${i}: the aim ${aim} is too far to a side`)
              if (!(aim[1] >= low && aim[1] <= high)) broke.push(`frame ${i}: the aim ${aim} is too low or too high`)
            })
            expect(broke, `${name} yaw ${yaw} pitch ${pitch} pointer ${at}`).toEqual([])
          }
        }
      }
    }
  })

  it('stays clear of the glass through every shake a visitor can begin while near, the lift, the strokes, the landing and the way home', () => {
    const step = 0.05
    const moments: { beat: number; at: Shaking }[] = []
    for (let b = 0; b < bar; b += step) moments.push({ beat: b, at: { beat: b, sinceLanding: 1e9 } })
    for (let b = bar; b <= bar + FRAME.homeBars * bar + 0.5; b += step) moments.push({ beat: b, at: { beat: null, sinceLanding: (b - bar) * beatSeconds } })
    // Where the middle of the glass is at each of those moments, on every path a shake of the page can take.
    const centres: [number, number, number][][] = []
    for (let n = 0; n < FRAME.shakePaths; n++) {
      const shake = livePath(n)
      centres.push(moments.map((m) => centreOf(shake.poseAt(m.beat))))
    }
    let least = Infinity
    let back = 0
    for (const [name, w, h] of [screens[2]!, screens[3]!, screens[7]!]) {
      const a = w / h
      for (const yaw of [-L.orbitYawDeg, 0, L.orbitYawDeg]) {
        for (const pitch of [pitches[1]!, 0, pitches[4]!]) {
          const owns = moments.map((m) => far(w, h, yaw, pitch, m.at))
          for (const at of [null, [-a, -1], [a, 1]] as ([number, number] | null)[]) {
            const zoom = new Zoom()
            comeNear(zoom, far(w, h, yaw, pitch), w, h, at)
            expect(zoom.share).toBe(1)
            const tag = `${name} yaw ${yaw} pitch ${pitch} pointer ${at}`
            // The camera of every moment: it does not depend on the path the globe takes.
            const rigs = moments.map((m, i) => zoom.rig(owns[i]!, a, h, m.at))
            const broke: string[] = []
            rigs.forEach((r, i) => {
              const m = moments[i]!
              const own = owns[i]!
              // Where the page own camera stands all the way back, the camera is that one: the shake is seen whole.
              if (standBack(m.at) >= 1) {
                back++
                if (r !== own) broke.push(`beat ${m.beat}: not the page own camera`)
              }
              if (!(r.distanceMm <= own.distanceMm + 1e-9)) broke.push(`beat ${m.beat}: past the page own camera`)
              const need = leastClearMm(r.fovDeg, a)
              centres.forEach((path, n) => {
                const clear = clearOfGlass(r, path[i]!)
                least = Math.min(least, clear)
                if (!(clear >= need)) broke.push(`beat ${m.beat} path ${n}: ${clear} mm from the glass`)
              })
            })
            expect(broke, tag).toEqual([])
            // The distance the visitor chose is there again when the globe has come home.
            const rest = far(w, h, yaw, pitch)
            expect(zoom.rig(rest, a, h, { beat: null, sinceLanding: 1e9 }).distanceMm, tag).toBeCloseTo(Math.min(rest.distanceMm, nearestMm(rest.fovDeg, a, h)), 9)
          }
        }
      }
    }
    expect(back).toBeGreaterThan(0)
    expect(least).toBeGreaterThan(2 * NEAR_MM)
  })
})

/**
 * A shake begun while the view is near. The camera goes back to the page's own with the lift, so the shake is seen
 * whole, and what the visitor asked of the wheel is kept through it. One bar after the landing (`FRAME.homeBars`) the
 * camera stands at the asked stop again. The way home runs on the page's clock, which a frame moves by a quarter of a
 * second at most (`LIVE.maxFrameSeconds`): where a frame takes long to draw, the way home takes as many frames, and
 * more seconds.
 */
describe('the wheel: a shake begun at a near stop', () => {
  class Sim implements LiveSim {
    step = 0
    advanceTo(step: number): void {
      this.step = Math.max(this.step, step)
    }
    reset(): void {
      this.step = 0
    }
  }
  const same = (a: Rig, b: Rig): number => Math.max(Math.abs(a.distanceMm - b.distanceMm), Math.abs(a.aimHeightMm - b.aimHeightMm), Math.abs((a.aimXMm ?? 0) - (b.aimXMm ?? 0)), Math.abs((a.aimZMm ?? 0) - (b.aimZMm ?? 0)), Math.abs((a.apertureMm ?? 0) - (b.apertureMm ?? 0)), Math.abs((a.focusShiftMm ?? 0) - (b.focusShiftMm ?? 0)))
  const HOME_S = FRAME.homeBars * bar * beatSeconds

  /** The page's frame, as src/app/app.ts runs it: the session, the wheel, the camera. */
  function play(w: number, h: number, notches: number, frameSeconds: number, at: readonly [number, number] | null) {
    const a = w / h
    const session = new LiveSession(new Sim(), config.seasons[2]!)
    const zoom = new Zoom()
    const frame = (): Rig => {
      session.tick(frameSeconds)
      const moment = session.moment(1, 1)
      zoom.tick(frameSeconds)
      return zoom.rig(liveRig(a, 0, 0, roomUnder(h, null, w), moment), a, h, moment)
    }
    // The page at rest, then the wheel: a notch at a time, and the camera comes to its stop.
    frame()
    for (let n = 0; n < notches; n++) zoom.ask(ZOOM.octavesPerNotch, at)
    let stop = frame()
    for (let i = 0; i < Math.ceil(3 / frameSeconds); i++) stop = frame()
    const asked = { want: zoom.asked, share: zoom.share }
    const own = liveRig(a, 0, 0, roomUnder(h, null, w))
    // The press.
    expect(session.shake()).not.toBeNull()
    const shaken: Rig[] = []
    let frames = 0
    while (session.shaking && frames++ < 100000) shaken.push(frame())
    expect(session.shaking).toBeNull()
    // The landing, and the way home, frame by frame, to two bars after it.
    const home: { rig: Rig; since: number }[] = []
    for (let i = 0; i < Math.ceil((2 * HOME_S) / Math.min(frameSeconds, LIVE.maxFrameSeconds)) + 2; i++) {
      const rig = frame()
      home.push({ rig, since: session.moment(1, 1).sinceLanding })
    }
    return { zoom, stop, asked, own, shaken, home }
  }

  const cases: [string, number, number, number, readonly [number, number] | null][] = [
    ['1280 x 720, the nearest stop', 1280, 720, 40, null],
    ['1920 x 1080, the nearest stop', 1920, 1080, 40, null],
    ['1280 x 720, one notch in', 1280, 720, 1, null],
    ['1280 x 720, two notches in, toward a corner', 1280, 720, 2, [1.2, 0.6]],
    ['phone, the nearest stop', config.formats.phone.width, config.formats.phone.height, 40, null],
  ]

  it('goes back to the page’s own camera for the shake and keeps what the wheel asked', () => {
    for (const [name, w, h, notches, at] of cases) {
      const p = play(w, h, notches, 1 / 60, at)
      expect(p.stop.distanceMm, name).toBeLessThan(p.own.distanceMm - 1)
      // All the way back while the globe is in the hand.
      expect(Math.max(...p.shaken.map((r) => r.distanceMm)), name).toBeGreaterThan(p.own.distanceMm - 1e-6)
      expect(p.zoom.asked, name).toBe(p.asked.want)
      expect(p.zoom.share, name).toBe(p.asked.share)
    }
  })

  it('is back at the asked stop one bar after the landing, to the last digit, and stays: at sixty frames a second', () => {
    for (const [name, w, h, notches, at] of cases) {
      const p = play(w, h, notches, 1 / 60, at)
      // At the landing the camera is still the page's own, with no step, and from there it only comes nearer.
      expect(p.home[0]!.rig.distanceMm, name).toBeGreaterThan(p.stop.distanceMm + (p.own.distanceMm - p.stop.distanceMm) * 0.99)
      for (let i = 1; i < p.home.length; i++) expect(p.home[i]!.rig.distanceMm, `${name} frame ${i}`).toBeLessThanOrEqual(p.home[i - 1]!.rig.distanceMm + 1e-9)
      const settled = p.home.filter((f) => f.since >= HOME_S)
      expect(settled.length, name).toBeGreaterThan(30)
      for (const f of settled) expect(same(f.rig, p.stop), `${name} at ${f.since} s after the landing`).toBeLessThan(1e-9)
      // The count of frames it took is the bar's, at this frame rate.
      const took = p.home.findIndex((f) => same(f.rig, p.stop) < 1e-9)
      expect(took, name).toBeGreaterThan(0)
      expect(took, name).toBeLessThanOrEqual(Math.ceil(HOME_S * 60) + 1)
      expect(p.home[took]!.since, name).toBeLessThanOrEqual(HOME_S + 1 / 60 + 1e-9)
    }
  })

  it('is back at the asked stop where a frame takes seconds to draw: by the page’s clock, a quarter of a second a frame', () => {
    for (const [name, w, h, notches, at] of cases) {
      const p = play(w, h, notches, 3, at)
      for (let i = 1; i < p.home.length; i++) expect(p.home[i]!.rig.distanceMm, `${name} frame ${i}`).toBeLessThanOrEqual(p.home[i - 1]!.rig.distanceMm + 1e-9)
      const took = p.home.findIndex((f) => same(f.rig, p.stop) < 1e-9)
      // As many frames as the bar has quarters of a second, and one more at most: no frame is lost, and none is waited for.
      expect(took, name).toBeGreaterThan(0)
      expect(took, name).toBeLessThanOrEqual(Math.ceil(HOME_S / LIVE.maxFrameSeconds) + 1)
      for (const f of p.home.slice(took)) expect(same(f.rig, p.stop), name).toBeLessThan(1e-9)
    }
  })
})

describe('the wheel: the way there', () => {
  const run = (zoom: Zoom, seconds: number, hz: number): number[] => {
    const out: number[] = []
    const n = Math.round(seconds * hz)
    for (let i = 0; i < n; i++) {
      zoom.tick(1 / hz)
      out.push(zoom.share)
    }
    return out
  }
  const ready = (): Zoom => {
    const zoom = new Zoom()
    const hd = config.formats.hd
    zoom.rig(far(hd.width, hd.height), hd.width / hd.height, hd.height)
    return zoom
  }

  it('starts and stops without a step: from rest the first frame moves little, and the last ones less', () => {
    const zoom = ready()
    zoom.ask(zoom.span)
    expect(zoom.asked).toBe(1)
    const seen = run(zoom, 1.5, 60)
    expect(seen[0]!).toBeGreaterThan(0)
    expect(seen[0]!).toBeLessThan(0.02)
    let fastest = 0
    for (let i = 1; i < seen.length; i++) {
      const moved = seen[i]! - seen[i - 1]!
      expect(moved).toBeGreaterThanOrEqual(0)
      fastest = Math.max(fastest, moved)
      // No frame moves more than a little more than the one before it: the speed has no step in it.
      const prior = i > 1 ? seen[i - 1]! - seen[i - 2]! : seen[0]!
      expect(moved - prior).toBeLessThan(0.03)
    }
    expect(fastest).toBeLessThan(0.08)
    expect(seen[seen.length - 1]!).toBe(1)
    // Most of the way in half a second, there within a second and a half.
    expect(seen[29]!).toBeGreaterThan(0.95)
  })

  it('never passes what was asked and never passes a stop, at any frame rate, with any pattern of frames', () => {
    for (const hz of [24, 30, 60, 90, 120, 144, 240]) {
      const zoom = ready()
      zoom.ask(0.7)
      const want = zoom.asked
      for (const s of run(zoom, 2, hz)) {
        expect(s).toBeGreaterThanOrEqual(0)
        expect(s).toBeLessThanOrEqual(want)
      }
      expect(zoom.share).toBe(want)
    }
    // Uneven frames, long ones among them, and a wheel that turns back and forth.
    let seed = 7
    const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647
    const zoom = ready()
    for (let i = 0; i < 4000; i++) {
      if (rnd() < 0.3) zoom.ask((rnd() - 0.5) * 2)
      const before = zoom.share
      const want = zoom.asked
      zoom.tick(rnd() < 0.05 ? rnd() * 3 : rnd() / 30)
      expect(zoom.share).toBeGreaterThanOrEqual(0)
      expect(zoom.share).toBeLessThanOrEqual(1)
      // Between where it was and where it is asked to be: never past it, never away from it.
      expect(zoom.share).toBeGreaterThanOrEqual(Math.min(before, want) - 1e-12)
      expect(zoom.share).toBeLessThanOrEqual(Math.max(before, want) + 1e-12)
    }
  })

  it('is the same way at every frame rate: the place after a time does not depend on how many frames it took', () => {
    const at = (hz: number, seconds: number): number => {
      const zoom = ready()
      zoom.ask(1)
      run(zoom, seconds, hz)
      return zoom.share
    }
    // Times that are whole frames at every rate.
    for (const seconds of [0.1, 0.3, 0.5]) {
      const ref = at(60, seconds)
      for (const hz of [30, 120, 240]) expect(at(hz, seconds)).toBeCloseTo(ref, 9)
    }
  })

  it('does not run on when the wheel turns back in the middle of the way', () => {
    const zoom = ready()
    zoom.ask(zoom.span)
    run(zoom, 0.15, 60)
    const turned = zoom.share
    zoom.ask(-10)
    expect(zoom.asked).toBe(0)
    const back = run(zoom, 1.5, 60)
    expect(back[0]!).toBeLessThanOrEqual(turned)
    for (let i = 1; i < back.length; i++) expect(back[i]!).toBeLessThanOrEqual(back[i - 1]!)
    expect(zoom.share).toBe(0)
  })

  it('with reduced motion is where the wheel asks at once: nothing follows after the wheel has stopped', () => {
    const zoom = ready()
    zoom.ask(0.5)
    zoom.tick(1 / 60, true)
    expect(zoom.share).toBe(zoom.asked)
    const there = zoom.share
    zoom.tick(1 / 60, true)
    expect(zoom.share).toBe(there)
    zoom.ask(-100)
    zoom.tick(1 / 60, true)
    expect(zoom.share).toBe(0)
  })

  it('goes toward what is under the pointer from side to side: that point keeps its place across the picture while the aim has room, and up and down the way ends where the crown keeps its room', () => {
    const hd = config.formats.hd
    const a = hd.width / hd.height
    for (const yaw of [-20, 0, 20]) {
      const rig = far(hd.width, hd.height, yaw, 3)
      // A point of the miniature near the village, on the upright plane through the axis that faces the camera.
      const y = yaw * RAD
      const point: [number, number, number] = [10 * Math.cos(y), ZOOM.aimHeightMm + 6, -10 * Math.sin(y)]
      const zoom = new Zoom()
      const first = zoom.rig(rig, a, hd.height)
      const where = pictured(first, point)
      for (let i = 0; i < 300; i++) {
        if (i < 150) zoom.ask(0.05, where)
        zoom.tick(1 / 60)
        const now = pictured(zoom.rig(rig, a, hd.height), point)
        // Across, the point stays under the pointer. The tilt of the camera lets the height of the aim move it by less
        // than a thousandth of the half height: half a pixel on this page.
        expect(Math.abs(now[0] - where[0]), `yaw ${yaw} frame ${i}`).toBeLessThan(0.001)
      }
      expect(zoom.share).toBe(1)
      // Up the aim follows the pointer a little and down not at all: wherever the pointer was, the nearest view keeps
      // the crown of the glass its room under the top edge of the page.
      const last = zoom.rig(rig, a, hd.height)
      expect(ZOOM.reachDownMm).toBe(0)
      expect(last.aimHeightMm).toBeGreaterThanOrEqual(ZOOM.aimHeightMm - ZOOM.reachDownMm - 1e-9)
      expect(last.aimHeightMm).toBeLessThanOrEqual(ZOOM.aimHeightMm + ZOOM.reachUpMm + 1e-9)
      const glass = glassOn(last, hd.width, hd.height)
      expect((glass.cy - glass.r) / hd.height, `yaw ${yaw}: the room over the crown`).toBeGreaterThanOrEqual(CROWN)
    }
  })

  it('with a key, which points nowhere, goes straight to its aim over the middle of the glass, and the crown has its room in a page of 16 to 9', () => {
    const hd = config.formats.hd
    const zoom = new Zoom()
    const rig = far(hd.width, hd.height)
    zoom.rig(rig, hd.width / hd.height, hd.height)
    zoom.ask(100)
    for (let i = 0; i < 300; i++) zoom.tick(1 / 60)
    const near = zoom.rig(rig, hd.width / hd.height, hd.height)
    expect(ZOOM.aimHeightMm).toBe(sphereCentreHeightMm + ZOOM.crownMm)
    expect(ZOOM.crownMm).toBeGreaterThan(0)
    expect(near.aimHeightMm).toBe(ZOOM.aimHeightMm)
    expect(near.aimXMm).toBe(0)
    expect(near.aimZMm).toBe(0)
    expect(near.distanceMm).toBe(ZOOM.nearestMm)
    for (const [w, h] of SIXTEEN_NINE) {
      const key = new Zoom()
      const from = far(w, h)
      key.rig(from, w / h, h)
      key.ask(100)
      for (let i = 0; i < 300; i++) key.tick(1 / 60)
      const glass = glassOn(key.rig(from, w / h, h), w, h)
      // The glass is nearly as high as the page. Its crown keeps the room the page gives it at the farthest stop, and
      // its lowest point, which stands in the base and is not seen, lies a hundredth of the page under the edge at most.
      expect((glass.cy - glass.r) / h, `${w} x ${h}`).toBeGreaterThanOrEqual(CROWN)
      expect((glass.cy - glass.r) / h, `${w} x ${h}`).toBeLessThan(0.05)
      expect((glass.cy + glass.r - h) / h, `${w} x ${h}`).toBeLessThan(0.01)
      expect((2 * glass.r) / h, `${w} x ${h}`).toBeGreaterThan(0.95)
    }
  })

  // Aimed at the middle of the glass the nearest stop left the crown 12 px at 720 px of height and 18 px at 1080, and a
  // pointer below the middle took even that: the crown read as crowded against the edge of the page.
  it('keeps the crown of the glass clear room at the nearest stop at 1280 x 720 and at 1920 x 1080, at every turn and tilt, wherever the pointer was', () => {
    let least = Infinity
    let leastOnWay = Infinity
    for (const [w, h] of SIXTEEN_NINE) {
      const a = w / h
      // What the page's own framing leaves over the crown at the farthest stop: the nearest stop is not far under it.
      const own = glassOn(far(w, h), w, h)
      const ownRoom = (own.cy - own.r) / h
      for (const yaw of yaws) {
        for (const pitch of pitches) {
          const rig = far(w, h, yaw, pitch)
          for (const at of [null, ...pointers(a)]) {
            const zoom = new Zoom()
            const seen = comeNear(zoom, rig, w, h, at)
            expect(zoom.share).toBe(1)
            const glass = glassOn(seen.at(-1)!, w, h)
            const room = (glass.cy - glass.r) / h
            least = Math.min(least, room)
            expect(room, `${w} x ${h} yaw ${yaw} pitch ${pitch} pointer ${at}`).toBeGreaterThanOrEqual(CROWN)
            // On the way there from the farthest stop the distance goes by its ratio and the aim by the share, and the
            // crown comes nearer the edge than at either stop, most in a view tilted as far as the page lets it be.
            for (const r of seen) {
              const g = glassOn(r, w, h)
              leastOnWay = Math.min(leastOnWay, (g.cy - g.r) / h)
            }
          }
        }
      }
      expect(ownRoom, `${w} x ${h}: the page’s own`).toBeGreaterThan(CROWN)
      expect(ownRoom - CROWN, `${w} x ${h}: the page’s own`).toBeLessThan(0.006)
    }
    expect(least).toBeGreaterThanOrEqual(CROWN)
    expect(least).toBeLessThan(0.05)
    // Never as near the edge as the nearest stop stood before, 1.7 hundredths: 2.7 at the least, at the highest tilt.
    expect(leastOnWay).toBeGreaterThanOrEqual(0.025)
  })
})

describe('the wheel: the focus', () => {
  it('is the wide camera lens at the far stop and the close camera lens at the nearest, and goes from one to the other with the distance', () => {
    const hd = config.formats.hd
    const rig = far(hd.width, hd.height)
    expect(rig.apertureMm).toBe(WIDE.apertureMm)
    expect(rig.focusShiftMm).toBe(WIDE.focusShiftMm)
    const zoom = new Zoom()
    const seen = comeNear(zoom, rig, hd.width, hd.height, null)
    let aperture = rig.apertureMm
    let shift = rig.focusShiftMm
    for (const r of seen) {
      expect(r.apertureMm).toBeGreaterThanOrEqual(aperture - 1e-12)
      expect(r.focusShiftMm).toBeGreaterThanOrEqual(shift - 1e-12)
      aperture = r.apertureMm
      shift = r.focusShiftMm
      // The focus lies on the miniature, a little before the aim or a little behind it, and always before the lens.
      expect(r.distanceMm + r.focusShiftMm).toBeGreaterThan(NEAR_MM)
      expect(Math.abs(r.focusShiftMm)).toBeLessThanOrEqual(Math.max(Math.abs(WIDE.focusShiftMm), Math.abs(CLOSE.focusShiftMm)))
    }
    const last = seen[seen.length - 1]!
    expect(last.apertureMm).toBe(CLOSE.apertureMm)
    expect(last.focusShiftMm).toBe(CLOSE.focusShiftMm)
    expect(last.distanceMm).toBe(ZOOM.nearestMm)
    expect(last.aimHeightMm).toBe(ZOOM.aimHeightMm)
  })
})

describe('the wheel: what a wheel says', () => {
  it('a wheel forward comes nearer, and the same travel asks the same in pixels, in lines and in pages', () => {
    expect(wheelOctaves(-100, 0, false, 800)).toBeCloseTo(ZOOM.octavesPerNotch, 12)
    expect(wheelOctaves(100, 0, false, 800)).toBeCloseTo(-ZOOM.octavesPerNotch, 12)
    // Three lines are a notch.
    expect(wheelOctaves(-3, 1, false, 800)).toBeCloseTo(wheelOctaves(-100, 0, false, 800), 12)
    // A page is the height of the page, held to the most one event may ask.
    expect(wheelOctaves(-1, 2, false, 100)).toBeCloseTo(wheelOctaves(-100, 0, false, 800), 12)
    expect(wheelOctaves(-1, 2, false, 800)).toBeCloseTo(wheelOctaves(-ZOOM.mostPx, 0, false, 800), 12)
  })

  it('a trackpad that sends many small travels asks what a notch asks for the same sum', () => {
    let sum = 0
    for (let i = 0; i < 25; i++) sum += wheelOctaves(-4, 0, false, 800)
    expect(sum).toBeCloseTo(wheelOctaves(-100, 0, false, 800), 12)
    expect(wheelOctaves(-0.5, 0, false, 800)).toBeGreaterThan(0)
  })

  it('holds one event to its most, so a free spinning wheel or a fast notch does not throw the camera', () => {
    expect(wheelOctaves(-10000, 0, false, 800)).toBeCloseTo((ZOOM.mostPx / ZOOM.notchPx) * ZOOM.octavesPerNotch, 12)
    expect(wheelOctaves(10000, 0, false, 800)).toBeCloseTo((-ZOOM.mostPx / ZOOM.notchPx) * ZOOM.octavesPerNotch, 12)
    expect(wheelOctaves(-400, 1, false, 800)).toBeCloseTo(wheelOctaves(-10000, 0, false, 800), 12)
  })

  it('a pinch on a trackpad, a wheel with the control key, says its own scale', () => {
    // Fingers that move apart send a travel under zero, and the scale is e to the minus hundredth of it.
    expect(wheelOctaves(-10, 0, true, 800)).toBeCloseTo(Math.log2(Math.exp(0.1)), 12)
    expect(wheelOctaves(10, 0, true, 800)).toBeCloseTo(-Math.log2(Math.exp(0.1)), 12)
    expect(wheelOctaves(-1000, 0, true, 800)).toBeCloseTo(Math.log2(Math.exp(ZOOM.pinchMostPx / 100)), 12)
  })

  it('asks nothing of a travel that is no number', () => {
    expect(wheelOctaves(NaN, 0, false, 800)).toBe(0)
    expect(wheelOctaves(Infinity, 0, false, 800)).toBe(0)
    expect(wheelOctaves(0, 0, false, 800)).toBe(0)
    const zoom = new Zoom()
    const hd = config.formats.hd
    zoom.rig(far(hd.width, hd.height), hd.width / hd.height, hd.height)
    zoom.ask(NaN)
    zoom.ask(0)
    expect(zoom.asked).toBe(0)
  })

  it('asks nothing where the page has no room to come nearer, and before the first picture', () => {
    const zoom = new Zoom()
    zoom.ask(1)
    expect(zoom.asked).toBe(0)
    zoom.tick(1 / 60)
    expect(zoom.share).toBe(0)
  })
})

describe('the wheel: the ways in', () => {
  class Node extends EventTarget {
    box = { left: 0, top: 0, width: 1920, height: 1080 }
    innerHeight = 1080
    getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
      return this.box
    }
  }
  const send = (to: Node, type: string, with_: Record<string, unknown> = {}): Event => {
    const e = Object.assign(new Event(type, { cancelable: true }), with_)
    to.dispatchEvent(e)
    return e
  }
  const page = (open = true) => {
    vi.stubGlobal('HTMLElement', class {})
    const canvas = new Node()
    const win = new Node()
    const zoom = new Zoom()
    const hd = config.formats.hd
    zoom.rig(far(hd.width, hd.height), hd.width / hd.height, hd.height)
    const state = { open, two: 0 }
    hearZoom(zoom, canvas as unknown as HTMLElement, win as unknown as Window, { open: () => state.open, twoFingers: () => void state.two++ })
    return { canvas, win, zoom, state }
  }

  it('takes the wheel over the canvas when the live globe is on show, and leaves it alone before', () => {
    const { canvas, zoom, state } = page(false)
    const early = send(canvas, 'wheel', { deltaY: -100, deltaX: 0, deltaMode: 0, ctrlKey: false, clientX: 960, clientY: 540 })
    expect(early.defaultPrevented).toBe(false)
    expect(zoom.asked).toBe(0)
    state.open = true
    const e = send(canvas, 'wheel', { deltaY: -100, deltaX: 0, deltaMode: 0, ctrlKey: false, clientX: 960, clientY: 540 })
    expect(e.defaultPrevented).toBe(true)
    expect(zoom.asked).toBeCloseTo(ZOOM.octavesPerNotch / zoom.span, 12)
    send(canvas, 'wheel', { deltaY: 100, deltaX: 0, deltaMode: 0, ctrlKey: false, clientX: 960, clientY: 540 })
    expect(zoom.asked).toBeCloseTo(0, 12)
  })

  it('leaves a travel that is mostly sideways to the browser', () => {
    const { canvas, zoom } = page()
    const e = send(canvas, 'wheel', { deltaY: -10, deltaX: 80, deltaMode: 0, ctrlKey: false, clientX: 10, clientY: 10 })
    expect(e.defaultPrevented).toBe(false)
    expect(zoom.asked).toBe(0)
    const flat = send(canvas, 'wheel', { deltaY: 0, deltaX: 80, deltaMode: 0, ctrlKey: false, clientX: 10, clientY: 10 })
    expect(flat.defaultPrevented).toBe(false)
  })

  it('takes the pinch of a trackpad over the canvas, a wheel with the control key, so the page does not zoom there', () => {
    const { canvas, zoom } = page()
    const e = send(canvas, 'wheel', { deltaY: -10, deltaX: 30, deltaMode: 0, ctrlKey: true, clientX: 960, clientY: 540 })
    expect(e.defaultPrevented).toBe(true)
    expect(zoom.asked).toBeCloseTo(Math.log2(Math.exp(0.1)) / zoom.span, 12)
  })

  it('hears plus and minus, and leaves them to the browser with the control, the command or the alt key', () => {
    const { win, zoom } = page()
    for (const key of ['+', '=']) {
      const before = zoom.asked
      const e = send(win, 'keydown', { key, ctrlKey: false, metaKey: false, altKey: false, repeat: false })
      expect(zoom.asked - before).toBeCloseTo(ZOOM.keyOctaves / zoom.span, 12)
      // The key is not taken from anything else that hears it.
      expect(e.defaultPrevented).toBe(false)
    }
    for (const key of ['-', '_']) {
      const before = zoom.asked
      send(win, 'keydown', { key, ctrlKey: false, metaKey: false, altKey: false, repeat: false })
      expect(zoom.asked - before).toBeCloseTo(-ZOOM.keyOctaves / zoom.span, 12)
    }
    const held = zoom.asked
    send(win, 'keydown', { key: '+', ctrlKey: false, metaKey: false, altKey: false, repeat: true })
    expect(zoom.asked - held).toBeCloseTo(ZOOM.keyRepeatOctaves / zoom.span, 12)
    const at = zoom.asked
    for (const mod of ['ctrlKey', 'metaKey', 'altKey']) {
      for (const key of ['+', '=', '-', '_', '0']) {
        const e = send(win, 'keydown', { key, ctrlKey: false, metaKey: false, altKey: false, repeat: false, [mod]: true })
        expect(e.defaultPrevented).toBe(false)
        expect(zoom.asked).toBe(at)
      }
    }
    for (const key of ['m', 's', ' ', 'Enter', 'Escape', 'ArrowLeft', 'ArrowRight', '0', '1']) {
      send(win, 'keydown', { key, ctrlKey: false, metaKey: false, altKey: false, repeat: false })
      expect(zoom.asked).toBe(at)
    }
  })

  it('hears no key before the live globe is on show', () => {
    const { win, zoom } = page(false)
    send(win, 'keydown', { key: '+', ctrlKey: false, metaKey: false, altKey: false, repeat: false })
    expect(zoom.asked).toBe(0)
  })

  it('two fingers that move apart come nearer, end what the first finger was doing, and one finger alone asks nothing', () => {
    const { canvas, zoom, state } = page()
    send(canvas, 'pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 900, clientY: 540 })
    send(canvas, 'pointermove', { pointerType: 'touch', pointerId: 1, clientX: 800, clientY: 540 })
    expect(zoom.asked).toBe(0)
    expect(state.two).toBe(0)
    send(canvas, 'pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 1000, clientY: 540 })
    expect(state.two).toBe(1)
    expect(zoom.asked).toBe(0)
    send(canvas, 'pointermove', { pointerType: 'touch', pointerId: 2, clientX: 1050, clientY: 540 })
    // From 200 px apart to 250: nearer by the octaves of five to four, which the page has room for.
    expect(Math.log2(250 / 200)).toBeLessThan(zoom.span)
    expect(zoom.asked).toBeCloseTo(Math.log2(250 / 200) / zoom.span, 12)
    send(canvas, 'pointermove', { pointerType: 'touch', pointerId: 1, clientX: 850, clientY: 540 })
    expect(zoom.asked).toBeCloseTo(0, 12)
    // One finger lifts: the one that stays moves the camera no more, and turns nothing.
    send(canvas, 'pointerup', { pointerType: 'touch', pointerId: 2, clientX: 1050, clientY: 540 })
    const at = zoom.asked
    send(canvas, 'pointermove', { pointerType: 'touch', pointerId: 1, clientX: 300, clientY: 100 })
    expect(zoom.asked).toBe(at)
    expect(state.two).toBe(1)
    // A second finger again takes it up from where the two are now.
    send(canvas, 'pointerdown', { pointerType: 'touch', pointerId: 3, clientX: 300, clientY: 300 })
    expect(state.two).toBe(2)
    send(canvas, 'pointermove', { pointerType: 'touch', pointerId: 3, clientX: 300, clientY: 350 })
    expect(zoom.asked).toBeCloseTo(at + Math.log2(250 / 200) / zoom.span, 12)
    send(canvas, 'pointercancel', { pointerType: 'touch', pointerId: 3 })
    send(canvas, 'pointercancel', { pointerType: 'touch', pointerId: 1 })
  })

  it('a mouse and a pen are no fingers, and fingers before the live globe is on show ask nothing', () => {
    const { canvas, zoom, state } = page()
    send(canvas, 'pointerdown', { pointerType: 'mouse', pointerId: 1, clientX: 900, clientY: 540 })
    send(canvas, 'pointerdown', { pointerType: 'pen', pointerId: 2, clientX: 1000, clientY: 540 })
    send(canvas, 'pointermove', { pointerType: 'pen', pointerId: 2, clientX: 1500, clientY: 540 })
    expect(zoom.asked).toBe(0)
    expect(state.two).toBe(0)
    const shut = page(false)
    send(shut.canvas, 'pointerdown', { pointerType: 'touch', pointerId: 1, clientX: 900, clientY: 540 })
    send(shut.canvas, 'pointerdown', { pointerType: 'touch', pointerId: 2, clientX: 1000, clientY: 540 })
    send(shut.canvas, 'pointermove', { pointerType: 'touch', pointerId: 2, clientX: 1500, clientY: 540 })
    expect(shut.zoom.asked).toBe(0)
    expect(shut.state.two).toBe(0)
  })

  // A finger whose capture is lost (Order 693, M2). The canvas is wired as the app wires it (src/app/app.ts): the drag
  // and the wheel hear the same canvas, the drag first, and a second finger ends what the first was doing.
  class Glass extends Node {
    captured: number[] = []
    setPointerCapture(id: number): void {
      this.captured.push(id)
    }
  }
  const wired = () => {
    vi.stubGlobal('HTMLElement', class {})
    const canvas = new Glass()
    const win = new Node()
    const look = new Look()
    const drag = new Drag(look)
    const zoom = new Zoom()
    const hd = config.formats.hd
    zoom.rig(far(hd.width, hd.height), hd.width / hd.height, hd.height)
    const state = { two: 0 }
    const hand = hearDrag(canvas as unknown as HTMLElement, drag, { open: () => true, stirred: () => undefined, wide: () => hd.width })
    hearZoom(zoom, canvas as unknown as HTMLElement, win as unknown as Window, {
      open: () => true,
      twoFingers: () => {
        state.two++
        hand.drop()
      },
    })
    return { canvas, win, look, drag, zoom, state }
  }
  /** A finger as a browser sends it, at a time in milliseconds. The first finger down is the primary pointer. */
  const finger = (to: Node, type: string, id: number, x: number, y: number, at: number, primary = true): void => {
    const e = Object.assign(new Event(type, { cancelable: true }), { pointerType: 'touch', pointerId: id, isPrimary: primary, button: 0, clientX: x, clientY: y })
    Object.defineProperty(e, 'timeStamp', { value: at })
    to.dispatchEvent(e)
  }

  it('forgets a finger whose capture is lost, with no lifting heard: the next finger alone is one finger, it turns the view and asks the wheel nothing', () => {
    const { canvas, look, drag, zoom, state } = wired()
    finger(canvas, 'pointerdown', 1, 900, 540, 1000)
    expect(canvas.captured).toEqual([1])
    expect(drag.active).toBe(true)
    // The capture goes elsewhere, and the canvas hears no lifting of that finger, now or later.
    finger(canvas, 'lostpointercapture', 1, 900, 540, 1100)
    expect(drag.active).toBe(false)
    expect(look.yaw).toBe(0)
    // The next finger comes down alone and moves 300 px to the left.
    finger(canvas, 'pointerdown', 2, 1000, 540, 2000)
    finger(canvas, 'pointermove', 2, 700, 540, 2100)
    expect({ second: state.two, dragging: drag.active, held: look.held, turned: look.yaw !== 0, asked: zoom.asked }).toEqual({ second: 0, dragging: true, held: true, turned: true, asked: 0 })
    finger(canvas, 'pointerup', 2, 700, 540, 2200)
    expect(look.held).toBe(false)
    // A lifting of the lost finger that is heard after all changes nothing, and neither does a loss told twice.
    finger(canvas, 'pointerup', 1, 900, 540, 2300)
    finger(canvas, 'lostpointercapture', 1, 900, 540, 2400)
    finger(canvas, 'pointerdown', 3, 1000, 540, 3000)
    expect(state.two).toBe(0)
    expect(zoom.asked).toBe(0)
  })

  it('ends the two fingers when the capture of one of them is lost, as when it lifts, and the lifting a browser sends before the loss is heard once', () => {
    const { canvas, look, zoom, state } = wired()
    finger(canvas, 'pointerdown', 1, 900, 540, 1000)
    finger(canvas, 'pointerdown', 2, 1100, 540, 1050, false)
    expect(state.two).toBe(1)
    finger(canvas, 'pointermove', 2, 1150, 540, 1100, false)
    const near = zoom.asked
    expect(near).toBeCloseTo(Math.log2(250 / 200) / zoom.span, 12)
    // The second finger's capture is lost: the one that stays moves the camera no more, and turns nothing.
    finger(canvas, 'lostpointercapture', 2, 1150, 540, 1200, false)
    finger(canvas, 'pointermove', 1, 300, 100, 1300)
    expect(zoom.asked).toBe(near)
    expect(look.yaw).toBe(0)
    // A browser tells a lifted finger's loss of capture after its lifting: the finger is forgotten at the lifting.
    finger(canvas, 'pointerup', 1, 300, 100, 1400)
    finger(canvas, 'lostpointercapture', 1, 300, 100, 1400)
    finger(canvas, 'pointerdown', 4, 500, 500, 2000)
    finger(canvas, 'pointermove', 4, 300, 500, 2100)
    expect(state.two).toBe(1)
    expect(zoom.asked).toBe(near)
    expect(look.yaw).not.toBe(0)
  })

  it('forgets a finger whose lifting is told to the page and not to the canvas: a capture that went elsewhere before the canvas was given it', () => {
    // Measured in a real browser (tools/promises.mjs, M2): the canvas is then told of the finger's coming down and of
    // nothing more, neither a loss nor a lifting. The lifting is told to what took the finger, and so to the window.
    const { canvas, win, look, zoom, state } = wired()
    finger(canvas, 'pointerdown', 1, 900, 540, 1000)
    finger(win, 'pointerup', 1, 900, 540, 1100)
    finger(canvas, 'pointerdown', 2, 1000, 540, 2000)
    finger(canvas, 'pointermove', 2, 700, 540, 2100)
    expect({ second: state.two, held: look.held, turned: look.yaw !== 0, asked: zoom.asked }).toEqual({ second: 0, held: true, turned: true, asked: 0 })
    finger(canvas, 'pointerup', 2, 700, 540, 2200)
    // A cancel told to the page does the same, and the lifting of a finger the canvas never knew does nothing.
    finger(canvas, 'pointerdown', 3, 900, 540, 3000)
    finger(win, 'pointercancel', 3, 900, 540, 3100)
    finger(win, 'pointerup', 9, 900, 540, 3200)
    finger(canvas, 'pointerdown', 4, 1000, 540, 4000)
    expect(state.two).toBe(0)
    expect(zoom.asked).toBe(0)
  })
})

describe('the wheel: the still of a lost drawing', () => {
  const hd = config.formats.hd
  const a = hd.width / hd.height
  const layer = () => {
    const animate = vi.fn()
    return { animate, el: { style: {} as Record<string, string>, animate } as unknown as HTMLElement }
  }

  it('says where the glass is in the picture as the page own framing says it', () => {
    for (const [name, w, h] of screens) {
      for (const yaw of [-L.orbitYawDeg, 0, L.orbitYawDeg]) {
        const rig = far(w, h, yaw, 4)
        const own = framingOfRig(rig, w, h).globe
        const mine = glassOn(rig, w, h)
        expect(mine.cx, name).toBeCloseTo(own.cx, 6)
        expect(mine.cy, name).toBeCloseTo(own.cy, 6)
        expect(mine.r, name).toBeCloseTo(own.r, 6)
      }
    }
  })

  it('begins the still as large as the near view held the glass, about the glass, and brings it to its own size in one move', () => {
    const zoom = new Zoom()
    const rig = far(hd.width, hd.height)
    const seen = comeNear(zoom, rig, hd.width, hd.height, [0.3, 0.1])
    const near = glassOn(seen[seen.length - 1]!, hd.width, hd.height)
    const own = framingOfRig(rig, hd.width, hd.height).globe
    const l = layer()
    zoom.home(l.el, () => own, hd.width, hd.height, false)
    expect(l.animate).toHaveBeenCalledTimes(1)
    const [frames, timing] = l.animate.mock.calls[0]! as [{ transform: string }[], { duration: number; easing: string }]
    expect(frames).toHaveLength(2)
    const m = /^matrix\(([^)]+)\)$/.exec(frames[0]!.transform)![1]!.split(',').map(Number)
    const s = near.r / own.r
    expect(s).toBeGreaterThan(1.5)
    expect(m[0]).toBeCloseTo(s, 9)
    expect(m[3]).toBeCloseTo(s, 9)
    expect(m[1]).toBe(0)
    expect(m[2]).toBe(0)
    // The middle of the glass of the still lies where the near view had it.
    expect(s * own.cx + m[4]!).toBeCloseTo(near.cx, 6)
    expect(s * own.cy + m[5]!).toBeCloseTo(near.cy, 6)
    expect(frames[1]!.transform).toBe('matrix(1,0,0,1,0,0)')
    expect(timing.duration).toBe(ZOOM.homeMs)
    expect(l.el.style.transformOrigin).toBe('0 0')
    // The page that is loaded again opens at the present framing: the camera is there already.
    expect(zoom.share).toBe(0)
    expect(zoom.asked).toBe(0)
  })

  it('lays the still at its own size at once with reduced motion, and when the view was not near', () => {
    const zoom = new Zoom()
    const rig = far(hd.width, hd.height)
    comeNear(zoom, rig, hd.width, hd.height, null)
    const own = framingOfRig(rig, hd.width, hd.height).globe
    // Where the still holds the glass is asked only when there is a way to go.
    const asked = vi.fn(() => own)
    const still = layer()
    zoom.home(still.el, asked, hd.width, hd.height, true)
    expect(still.animate).not.toHaveBeenCalled()
    expect(zoom.share).toBe(0)
    const far_ = layer()
    const fresh = new Zoom()
    fresh.rig(rig, a, hd.height)
    fresh.home(far_.el, asked, hd.width, hd.height, false)
    expect(far_.animate).not.toHaveBeenCalled()
    fresh.home(null, asked, hd.width, hd.height, false)
    expect(asked).not.toHaveBeenCalled()
  })

  it('moves nothing when the drawing is lost in the middle of a shake, where the camera is the page own', () => {
    const zoom = new Zoom()
    const rig = far(hd.width, hd.height)
    comeNear(zoom, rig, hd.width, hd.height, null)
    // The middle of the bar: the camera has gone all the way back with the lift.
    const at: Shaking = { beat: bar / 2, sinceLanding: 1e9 }
    expect(standBack(at)).toBe(1)
    const own = far(hd.width, hd.height, 0, 0, at)
    expect(zoom.rig(own, a, hd.height, at)).toBe(own)
    const l = layer()
    zoom.home(l.el, () => framingOfRig(rig, hd.width, hd.height).globe, hd.width, hd.height, false)
    expect(l.animate).not.toHaveBeenCalled()
    expect(zoom.share).toBe(0)
  })
})

describe('the wheel: only the visitor page knows it', () => {
  const root = path.resolve(__dirname, '..')
  const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')
  const all = (dir: string): string[] =>
    fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(path.join(dir, e.name)) : /\.(ts|tsx|mts|js|mjs)$/.test(e.name) ? [path.join(dir, e.name)] : []))
  const imports = (file: string): string[] => {
    const out: string[] = []
    const text = read(file)
    for (const m of text.matchAll(/(?:from\s*|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g)) {
      const spec = m[1]!
      if (!spec.startsWith('.')) continue
      const base = path.join(path.dirname(file), spec.replace(/\?.*$/, ''))
      const hit = [base, `${base}.ts`, `${base}.tsx`, path.join(base, 'index.ts')].find((f) => fs.existsSync(path.join(root, f)) && fs.statSync(path.join(root, f)).isFile())
      if (hit) out.push(path.normalize(hit))
    }
    return out
  }
  const reach = (from: string[]): Set<string> => {
    const seen = new Set<string>()
    const walk = (f: string): void => {
      if (seen.has(f)) return
      seen.add(f)
      for (const next of imports(f)) walk(next)
    }
    for (const f of from) walk(f)
    return seen
  }
  const zoomFile = path.normalize('src/app/zoom.ts')
  const appFile = path.normalize('src/app/app.ts')

  it('is imported by the visitor app and by nothing else under src or tools', () => {
    const users = [...all('src'), ...all('tools')].filter((f) => f !== zoomFile && imports(f).includes(zoomFile))
    expect(users).toEqual([appFile])
  })

  it('is out of reach of the capture page, the film, the loop and every camera the harness draws with', () => {
    const roots = [...all('src/capture'), ...all('src/film'), ...all('src/scene'), ...all('src/core'), ...all('src/shake'), ...all('src/particles'), ...all('src/globe'), ...all('src/seasons')]
    const seen = reach(roots)
    expect(seen.has(zoomFile)).toBe(false)
    expect(seen.has(appFile)).toBe(false)
    // The players of a film and of the loop inside the visitor page, and the frame that paints, do not know it either.
    for (const f of ['src/app/players.ts', 'src/app/painter.ts', 'src/app/session.ts', 'src/app/framing.ts', 'src/app/gestures.ts', 'src/app/lost.ts', 'src/app/overlay.ts']) {
      expect(reach([path.normalize(f)]).has(zoomFile), f).toBe(false)
    }
  })

  it('the capture page is set up without the app: the app starts on the visitor branch of src/main.ts alone', () => {
    const main = read('src/main.ts')
    const fork = main.indexOf('if (capture) {')
    const other = main.indexOf('} else {', fork)
    expect(fork).toBeGreaterThan(0)
    expect(other).toBeGreaterThan(fork)
    const captureBranch = main.slice(fork, other)
    expect(captureBranch).toContain('createShowcase(')
    expect(captureBranch).not.toContain('startApp(')
    expect(main.slice(other)).toContain('startApp(')
    expect(main.match(/startApp\(/g)).toHaveLength(1)
  })

  it('the wheel is heard in two places only: the controls that wake, as before, and the visitor zoom', () => {
    const hearers = all('src').filter((f) => /addEventListener\(\s*['"]wheel['"]/.test(read(f)))
    expect(hearers.sort()).toEqual([zoomFile, path.normalize('src/ui/index.ts')].sort())
  })

  it('a film or the loop played in the visitor page leaves the camera to its player: the wheel is shut and the share is none', () => {
    const app = read('src/app/app.ts')
    // The ways in are open on the live globe alone, once it is drawn and while the drawing is there.
    expect(app).toContain("open: () => !gone && playing === 'live' && ready")
    // Every start of a player, the live one too, begins at the far stop.
    const start = app.slice(app.indexOf('const start = '), app.indexOf('const frame = '))
    expect(start).toContain('zoom.reset()')
    // The camera of the wheel is asked for in the live branch of the frame alone.
    expect(app.match(/zoom\.pose\(/g)).toHaveLength(1)
    const live = app.slice(app.indexOf('moment = session.moment(mix, seed)'))
    expect(live.indexOf('zoom.pose(')).toBeGreaterThan(0)
    expect(live.indexOf('zoom.pose(')).toBeLessThan(live.indexOf('painter.paint(pose, moment)'))
  })

  it('names no number of the config and nothing of the browser the page must not name', () => {
    const text = read('src/app/zoom.ts')
    expect(text).not.toMatch(/from '\.\.\/config'/)
    expect(text).not.toMatch(/fullscreen|pointer ?lock|requestPointerLock|localStorage|sessionStorage|indexedDB/i)
    expect(JSON.stringify(config)).not.toMatch(/"zoom|wheel|pinch/i)
  })
})
