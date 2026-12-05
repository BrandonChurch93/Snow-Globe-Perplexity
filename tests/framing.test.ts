import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { FRAME, edges, framingOfRig, livePath, liveRig, roomUnder, shakeReach, standBack, tableReach, uprightOf, type Shaking } from '../src/app/framing'
import { config } from '../src/config'
import { levels } from '../src/core/quality'
import { poseOfRig, reachOf, rigOf, type Rig } from '../src/film/moves'
import { beatSeconds } from '../src/film/timeline'
import { lensPlace } from '../src/globe/lens'
import { Backdrop } from '../src/scene/backdrop'
import { farApertureMm, farFromMm, poseById, sphereCentreMm } from '../src/scene/cameras'
import { framingOf, globeTopMm, sphereCentreHeightMm, sphereRadiusMm } from '../src/scene/framing'
import { anchors, centreHeightMm, shapePoints, shapes, type Role } from '../src/scene/layout'
import { SLAB_SHAPE } from '../src/scene/surface'
import { REST_POSE, type GlobePose } from '../src/shake/table'

const hd = config.formats.hd
const RAD = Math.PI / 180

type V3 = [number, number, number]

function viewOf(id: string) {
  const pose = poseById(id)
  const eye: V3 = [pose.position.x, pose.position.y, pose.position.z]
  const fwd = pose.aim.clone().sub(pose.position).normalize()
  const right = fwd.clone().cross(new THREE.Vector3(0, 1, 0)).normalize()
  const up = right.clone().cross(fwd)
  const f = hd.height / 2 / Math.tan((pose.fovDeg * RAD) / 2)
  const centre: V3 = [0, sphereCentreMm, 0]
  const project = (p: V3) => {
    const v = { x: p[0] - eye[0], y: p[1] - eye[1], z: p[2] - eye[2] }
    const z = v.x * fwd.x + v.y * fwd.y + v.z * fwd.z
    return {
      x: (hd.width / 2 + (f * (v.x * right.x + v.y * right.y + v.z * right.z)) / z) / hd.width,
      y: (hd.height / 2 - (f * (v.x * up.x + v.y * up.y + v.z * up.z)) / z) / hd.height,
      z,
    }
  }
  const inside = (p: readonly number[]) => {
    const r = lensPlace([p[0]!, p[1]! + centreHeightMm, p[2]!], eye, centre)
    return { ...project(r.apparent), seen: r.seen }
  }
  const box = (roles: Role[]) => {
    const b = { left: Infinity, right: -Infinity, top: Infinity, foot: -Infinity }
    for (const s of shapes) {
      if (!roles.includes(s.role)) continue
      for (const p of shapePoints(s)) {
        const q = inside(p)
        b.left = Math.min(b.left, q.x)
        b.right = Math.max(b.right, q.x)
        b.top = Math.min(b.top, q.y)
        b.foot = Math.max(b.foot, q.y)
      }
    }
    return b
  }
  return { pose, project, inside, box }
}

describe('framing', () => {
  it('hero holds the globe and its base at the height the approved images show', () => {
    const f = framingOf('hero', hd.width, hd.height)
    const c = config.cameras.hero
    expect(f.frameHeightMm).toBeCloseTo(2 * c.distanceMm * Math.tan((c.fovDeg * Math.PI) / 360), 9)
    expect(f.heroFill).toBe(globeTopMm / f.frameHeightMm)
    expect(f.heroFill).toBeGreaterThanOrEqual(config.framing.heroFillMin)
    expect(f.heroFill).toBeLessThanOrEqual(config.framing.heroFillMax)
    expect(f.globe.cy - f.globe.r).toBeGreaterThan(0)
    expect(f.base.foot).toBeLessThan(hd.height)
    expect(f.base.left).toBeGreaterThan(0)
    expect(f.base.right).toBeLessThan(hd.width)
  })

  it('macro shows no edge of the glass', () => {
    const f = framingOf('macro', hd.width, hd.height)
    expect(f.cornerReachMm).toBeLessThanOrEqual(config.framing.macroMaxRadiusFraction * sphereRadiusMm)
  })

  it('base is wide enough for the whole base', () => {
    const f = framingOf('base', hd.width, hd.height)
    expect(f.frameWidthMm).toBeGreaterThanOrEqual(config.globe.baseDiameterMm)
  })

  it('puts the glass where the approved images have it', () => {
    const f = framingOf('hero', hd.width, hd.height)
    expect((2 * f.globe.r) / hd.width).toBeGreaterThan(0.36)
    expect((2 * f.globe.r) / hd.width).toBeLessThan(0.42)
    expect(Math.abs(f.globe.cx - hd.width / 2)).toBeLessThan(1)
  })

  it('surface shows the surface: the foot in the upper part, half a base of surface on each side', () => {
    const c = config.cameras.surface
    const f = framingOf('surface', hd.width, hd.height)
    expect(c.pitchDeg).toBeGreaterThanOrEqual(14)
    expect(c.pitchDeg).toBeLessThanOrEqual(24)
    expect(f.base.foot / hd.height).toBeLessThanOrEqual(0.4)
    expect(f.base.foot / hd.height).toBeGreaterThan(0.3)
    const baseWidth = f.base.right - f.base.left
    expect(f.base.left).toBeGreaterThanOrEqual(0.5 * baseWidth)
    expect(hd.width - f.base.right).toBeGreaterThanOrEqual(0.5 * baseWidth)
    const v = viewOf('surface')
    const mirrored = v.project([0, -(config.globe.baseHeightMm + sphereRadiusMm), 0])
    expect(mirrored.y).toBeGreaterThan(0.5)
    expect(mirrored.y).toBeLessThan(1)
  })

  it('interior holds the miniature from the floor to the top of the crown, and little else', () => {
    const f = framingOf('interior', hd.width, hd.height)
    const v = viewOf('interior')
    const all = v.box(['cottage', 'roof', 'chimney', 'trunk', 'crown', 'post', 'lamp', 'fence', 'path'])
    expect(all.top).toBeGreaterThanOrEqual(0.03)
    expect(all.top).toBeLessThanOrEqual(0.08)
    expect(all.foot).toBeLessThan(0.94)
    expect(all.left).toBeGreaterThan(0.2)
    expect(all.right).toBeLessThan(0.8)
    expect(f.globe.cx - f.globe.r).toBeGreaterThan(0)
    expect(f.globe.cx + f.globe.r).toBeLessThan(hd.width)
    expect(f.globe.cy - f.globe.r).toBeLessThan(0)
    expect(f.base.foot).toBeGreaterThan(hd.height)
    const rim = v.project([0, config.globe.baseHeightMm, config.globe.baseDiameterMm / 2])
    expect(rim.y).toBeGreaterThan(0.93)
    expect(all.foot - all.top).toBeGreaterThan(0.75)
  })

  it('low stands near the surface and looks up at the whole globe, with room over the crown and under the foot', () => {
    const c = config.cameras.low
    const hero = config.cameras.hero
    const f = framingOf('low', hd.width, hd.height)
    const height = poseById('low').position.y
    expect(c.pitchDeg).toBeLessThan(0)
    expect(height).toBeGreaterThanOrEqual(12)
    expect(height).toBeLessThanOrEqual(30)
    expect((f.globe.cy - f.globe.r) / hd.height).toBeGreaterThanOrEqual(0.05)
    expect(1 - f.base.foot / hd.height).toBeGreaterThanOrEqual(0.04)
    expect(f.base.left).toBeGreaterThan(0)
    expect(f.base.right).toBeLessThan(hd.width)
    expect(f.globe.cx - f.globe.r).toBeGreaterThan(0)
    expect(f.globe.cx + f.globe.r).toBeLessThan(hd.width)
    expect(Math.abs(c.yawDeg - hero.yawDeg)).toBeGreaterThanOrEqual(15)
    expect(height).toBeLessThan(poseById('hero').position.y / 4)
  })
  it('macro holds the door, the window, the chimney, a lamppost clear of the cottage and the trunk, and focuses on the door', () => {
    const v = viewOf('macro')
    const door = v.inside(anchors.door)
    const win = v.inside(anchors.window)
    const chimney = v.box(['chimney'])
    const house = v.box(['cottage', 'roof', 'chimney'])
    const lamp = v.box(['post', 'lamp'])
    const trunk = v.box(['trunk'])
    for (const p of [door, win]) {
      expect(p.seen).toBe(true)
      expect(p.x).toBeGreaterThan(0.05)
      expect(p.x).toBeLessThan(0.95)
      expect(p.y).toBeGreaterThan(0.05)
      expect(p.y).toBeLessThan(0.95)
    }
    expect(chimney.left).toBeGreaterThan(0)
    expect(chimney.top).toBeGreaterThan(0)
    expect(house.left).toBeGreaterThan(-0.12)
    expect(lamp.left - house.right).toBeGreaterThanOrEqual(0.01)
    expect(lamp.top).toBeGreaterThan(0)
    expect(trunk.left).toBeGreaterThan(lamp.right)
    expect(trunk.right).toBeLessThan(1)
    const doorDepth = v.project([anchors.door[0]!, anchors.door[1]! + centreHeightMm, anchors.door[2]!]).z
    expect(Math.abs(v.pose.focusMm - doorDepth)).toBeLessThanOrEqual(5)
    expect(v.pose.apertureMm).toBeLessThanOrEqual(3)
  })
})

describe('the framing of the app through a shake', () => {
  const bar = config.film.beatsPerBar
  const liftBeats = config.shake.liftBeats
  const homeSeconds = FRAME.homeBars * bar * beatSeconds
  const settleBeats = config.shake.landSettleSeconds / beatSeconds
  const long = config.states.settledSeconds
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
  ]
  const room = 1 - 2 * FRAME.edgeShare
  const slack = 1e-6

  /** What a shaken globe covers, in half heights of the frame from its middle: the glass and the base as `reachOf` has them,
   * and to the sides the widest base any season builds, carried by the same pose. `heap` is how low the front of what a season
   * heaps on the surface lies: it stays on the surface. */
  const cover = (rig: Rig, g: GlobePose): { side: number; top: number; foot: number; heap: number } => {
    const r = reachOf(poseOfRig(rig), g)
    const p = rig.pitchDeg * RAD
    const k = Math.tan((rig.fovDeg * RAD) / 2)
    let side = r.side
    for (const end of [-FRAME.baseReachMm, FRAME.baseReachMm]) {
      for (const up of [0, config.globe.baseHeightMm]) {
        const ax = end * Math.cos(g.tiltZ) - up * Math.sin(g.tiltZ)
        const ay = end * Math.sin(g.tiltZ) + up * Math.cos(g.tiltZ)
        const y = ay * Math.cos(g.tiltX) + g.y - rig.aimHeightMm
        const z = ay * Math.sin(g.tiltX) + g.z
        side = Math.max(side, Math.abs(ax + g.x) / (rig.distanceMm - y * Math.sin(p) - z * Math.cos(p)) / k)
      }
    }
    const reachMm = config.globe.baseDiameterMm / 2 + FRAME.heapMm
    const heap = (rig.aimHeightMm * Math.cos(p) + reachMm * Math.sin(p)) / (rig.distanceMm + rig.aimHeightMm * Math.sin(p) - reachMm * Math.cos(p)) / k
    return { side, top: r.top, foot: r.foot, heap }
  }

  /** Every moment the rule is asked at: the bar of the shake, then the landing's rock and the camera's way home. */
  const moments = (step: number): { beat: number; at: Shaking }[] => {
    const out: { beat: number; at: Shaking }[] = []
    for (let b = 0; b < bar; b += step) out.push({ beat: b, at: { beat: b, sinceLanding: long } })
    for (let b = bar; b <= bar + FRAME.homeBars * bar + 0.5; b += step) out.push({ beat: b, at: { beat: null, sinceLanding: (b - bar) * beatSeconds } })
    return out
  }

  /** How far a place on the surface lies inside the table, by the shape the surface's shader cuts (`slabInside`): the turned
   * box with its round corners, cut by the two lines of its far edges. Under zero is off the table. */
  const insideTable = (x: number, z: number): number => {
    const S = SLAB_SHAPE
    const turn = S.turnDeg * RAD
    const qx = x * Math.cos(turn) - z * Math.sin(turn)
    const qy = x * Math.sin(turn) + z * Math.cos(turn)
    const dx = Math.abs(qx) - S.halfWidthMm + S.cornerMm
    const dy = Math.abs(qy - (S.nearMm - S.farMm) / 2) - (S.nearMm + S.farMm) / 2 + S.cornerMm
    const box = S.cornerMm - Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) - Math.min(Math.max(dx, dy), 0)
    const left = (x - S.farLeftMm[0]) * -S.farLeftDir[1] + (z - S.farLeftMm[1]) * S.farLeftDir[0]
    const right = (x - S.farRightMm[0]) * -S.farRightDir[1] + (z - S.farRightMm[1]) * S.farRightDir[0]
    return Math.min(box, left, right)
  }

  /** Where the lowest edge of the frame meets the table, at its two corners and its middle: `out` is the furthest of the three
   * from the globe's axis, `inside` the least any of them lies inside the near edge of the table, which is turned on the globe,
   * and `whole` the least any of them lies inside the table by its whole shape, near edge, sides and far edges. */
  const onTable = (rig: Rig, a: number): { out: number; inside: number; whole: number } => {
    const p = rig.pitchDeg * RAD
    const yaw = rig.yawDeg * RAD
    const turn = SLAB_SHAPE.turnDeg * RAD
    const k = Math.tan((rig.fovDeg * RAD) / 2)
    const along = (rig.aimHeightMm + rig.distanceMm * Math.sin(p)) / (Math.sin(p) + k * Math.cos(p))
    const ahead = rig.distanceMm * Math.cos(p) - along * (Math.cos(p) - k * Math.sin(p))
    let out = 0
    let inside = Infinity
    let whole = Infinity
    for (const side of [-1, 0, 1]) {
      const across = side * a * k * along
      const x = across * Math.cos(yaw) + ahead * Math.sin(yaw)
      const z = ahead * Math.cos(yaw) - across * Math.sin(yaw)
      out = Math.max(out, Math.hypot(x, z))
      inside = Math.min(inside, SLAB_SHAPE.nearMm - (x * Math.sin(turn) + z * Math.cos(turn)))
      whole = Math.min(whole, insideTable(x, z))
    }
    return { out, inside, whole }
  }

  /** The middle of the glass of a shaken globe, halfway between its top and its bottom on the screen, as a share of the
   * height from the top edge. */
  const glassMid = (rig: Rig, g: GlobePose): number => {
    const p = rig.pitchDeg * RAD
    const yaw = rig.yawDeg * RAD
    const up = sphereCentreHeightMm * Math.cos(g.tiltZ)
    const c = [-sphereCentreHeightMm * Math.sin(g.tiltZ) + g.x, up * Math.cos(g.tiltX) + g.y - rig.aimHeightMm, up * Math.sin(g.tiltX) + g.z] as const
    const depth = rig.distanceMm - (c[0] * Math.sin(yaw) * Math.cos(p) + c[1] * Math.sin(p) + c[2] * Math.cos(yaw) * Math.cos(p))
    const high = -c[0] * Math.sin(yaw) * Math.sin(p) + c[1] * Math.cos(p) - c[2] * Math.cos(yaw) * Math.sin(p)
    const wide = c[0] * Math.cos(yaw) - c[2] * Math.sin(yaw)
    const at = Math.atan2(high, depth)
    const half = Math.asin(sphereRadiusMm / Math.hypot(high, depth, wide))
    return 0.5 - (Math.tan(at + half) + Math.tan(at - half)) / 4 / Math.tan((rig.fovDeg * RAD) / 2)
  }

  it('keeps the glass, the widest base and the heap at its foot inside the frame by the margin, at every moment of every shake, on every shape of screen', () => {
    const all = moments(FRAME.pathStepBeats)
    for (const [name, w, h] of screens) {
      const a = w / h
      for (const controls of [null, Math.round(0.152 * h)]) {
        const under = roomUnder(h, controls, w)
        const low = -1 + 2 * under
        const worst = { side: 0, top: -Infinity, foot: -Infinity, heap: -Infinity }
        for (let n = 0; n < FRAME.shakePaths; n++) {
          const path = livePath(n)
          for (const m of all) {
            const c = cover(liveRig(a, 0, 0, under, m.at), path.poseAt(m.beat))
            worst.side = Math.max(worst.side, c.side)
            worst.top = Math.max(worst.top, c.top)
            worst.foot = Math.max(worst.foot, c.foot)
            worst.heap = Math.max(worst.heap, c.heap)
          }
        }
        expect(worst.side / a, `${name} ${controls} side`).toBeLessThanOrEqual(room + slack)
        expect(worst.top, `${name} ${controls} top`).toBeLessThanOrEqual(room + slack)
        expect(-worst.foot, `${name} ${controls} foot`).toBeGreaterThanOrEqual(low - slack)
        expect(-worst.heap, `${name} ${controls} heap`).toBeGreaterThanOrEqual(low - slack)
      }
    }
  })

  it('holds the same at rest, and through a second shake asked while the camera still comes home', () => {
    for (const [name, w, h] of screens) {
      const a = w / h
      const under = roomUnder(h, null, w)
      const rest = cover(liveRig(a, 0, 0, under), REST_POSE)
      expect(rest.side / a, name).toBeLessThanOrEqual(room + slack)
      expect(rest.top, name).toBeLessThanOrEqual(room + slack)
      expect(-rest.heap, name).toBeGreaterThanOrEqual(-1 + 2 * under - slack)
      for (const since of [config.shake.landSettleSeconds, 0.3 * homeSeconds, 0.6 * homeSeconds]) {
        for (let n = 0; n < FRAME.shakePaths; n++) {
          const path = livePath(n)
          for (let b = 0; b < bar; b += 4 * FRAME.pathStepBeats) {
            const c = cover(liveRig(a, 0, 0, under, { beat: b, sinceLanding: since + b * beatSeconds }), path.poseAt(b))
            expect(c.side / a, `${name} ${since} ${n} ${b}`).toBeLessThanOrEqual(room + slack)
            expect(c.top, `${name} ${since} ${n} ${b}`).toBeLessThanOrEqual(room + slack)
          }
        }
      }
    }
  })

  it('stands the camera back only as far as the widest stroke asks: not at all on a wide screen, and on an upright one until that stroke meets the margin', () => {
    const through: Shaking = { beat: liftBeats, sinceLanding: long }
    for (const [name, w, h] of screens) {
      const a = w / h
      const under = roomUnder(h, null, w)
      const rest = liveRig(a, 0, 0, under)
      const far = liveRig(a, 0, 0, under, through)
      for (const k of ['fovDeg', 'yawDeg', 'pitchDeg', 'apertureMm', 'focusShiftMm'] as const) expect(far[k], `${name} ${k}`).toBe(rest[k])
      expect(far.distanceMm, name).toBeGreaterThanOrEqual(rest.distanceMm)
      expect(far.aimHeightMm, name).toBeGreaterThanOrEqual(rest.aimHeightMm)
      let side = 0
      for (let n = 0; n < FRAME.shakePaths; n++) for (let b = 0; b <= bar; b += FRAME.pathStepBeats / 4) side = Math.max(side, cover(far, livePath(n).poseAt(b)).side)
      if (a >= 16 / 10) expect(far.distanceMm, name).toBe(rest.distanceMm)
      if (far.distanceMm > rest.distanceMm) expect(side / a, name).toBeCloseTo(room, 4)
      else expect(side / a, name).toBeLessThanOrEqual(room + slack)
    }
    const p = config.formats.phone
    const phone = roomUnder(p.height, null, p.width)
    const back = liveRig(p.width / p.height, 0, 0, phone, through).distanceMm / liveRig(p.width / p.height, 0, 0, phone).distanceMm
    expect(back).toBeGreaterThan(1.3)
    expect(back).toBeLessThan(1.45)
    expect(liveRig(16 / 9, 0, 0, 0.14, through)).toEqual(liveRig(16 / 9, 0, 0, 0.14))
  })

  it('never looks past an edge of the table, the near one or a side: the lowest edge of the frame meets it FRAME.tableKeepMm inside, at rest and through a shake, and still inside it wherever the view is turned', () => {
    const keep = FRAME.tableKeepMm
    const yaws = [-config.live.orbitYawDeg, -SLAB_SHAPE.turnDeg, 0, SLAB_SHAPE.turnDeg, config.live.orbitYawDeg]
    const pitches = [-90, -1, 0, 6, 90]
    let least = Infinity
    for (const [name, w, h] of screens) {
      const a = w / h
      for (const controls of [null, Math.round(0.152 * h)]) {
        const under = roomUnder(h, controls, w)
        const low = -1 + 2 * under
        for (let v = 0; v <= 1; v += 0.05) {
          const at: Shaking = { beat: v * liftBeats, sinceLanding: long }
          for (const yaw of yaws) {
            const level = onTable(liveRig(a, yaw, 0, under, at), a)
            expect(level.inside, `${name} ${controls} ${v} ${yaw}`).toBeGreaterThanOrEqual(keep - slack)
            expect(level.whole, `${name} ${controls} ${v} ${yaw} whole`).toBeGreaterThanOrEqual(keep - slack)
            for (const pitch of pitches) {
              const rig = liveRig(a, yaw, pitch, under, at)
              const met = onTable(rig, a)
              least = Math.min(least, met.inside, met.whole)
              if (Math.min(met.inside, met.whole) < keep - slack) expect(-cover(rig, REST_POSE).heap, `${name} ${controls} ${v} ${yaw} ${pitch}`).toBeCloseTo(low, 6)
            }
          }
        }
        for (let t = 0; t <= homeSeconds; t += homeSeconds / 20) expect(onTable(liveRig(a, 0, 0, under, { beat: null, sinceLanding: t }), a).inside, `${name} ${controls} home ${t}`).toBeGreaterThanOrEqual(keep - slack)
      }
    }
    expect(least).toBeGreaterThan(0)
  })

  it('sets the globe of a phone nearly in the middle of the room between the top edge and the controls, FRAME.overUnder times as much over the glass as under the foot, and where that would look further down the table than FRAME.tableRestMm, as high as that allows', () => {
    expect(FRAME.overUnder).toBeGreaterThanOrEqual(1)
    expect(FRAME.overUnder).toBeLessThanOrEqual(1.2)
    const reach = FRAME.tableRestMm
    expect(tableReach()).toBe(reach)
    let held = 0
    for (const [w, h] of [[320, 568], [375, 667], [360, 800], [390, 844], [393, 852], [412, 915], [430, 932]] as const) {
      const a = w / h
      for (const controls of [100, 128, 154, 170]) {
        const rig = liveRig(a, 0, 0, roomUnder(h, controls, w))
        const c = cover(rig, REST_POSE)
        const ratio = (1 - c.top) / 2 / ((1 - c.foot) / 2 - controls / h)
        if (onTable(rig, a).out < reach - 1e-3) expect(ratio, `${w} x ${h} ${controls}`).toBeCloseTo(FRAME.overUnder, 3)
        else {
          held++
          expect(onTable(rig, a).out, `${w} x ${h} ${controls}`).toBeCloseTo(reach, 4)
          expect(ratio, `${w} x ${h} ${controls}`).toBeGreaterThan(FRAME.overUnder)
          expect(ratio, `${w} x ${h} ${controls}`).toBeLessThanOrEqual(2)
        }
      }
    }
    expect(held).toBeGreaterThan(0)
  })

  const phones: [string, number, number][] = [
    ['360 x 800', 360, 800],
    ['phone', config.formats.phone.width, config.formats.phone.height],
    ['393 x 852', 393, 852],
    ['412 x 915', 412, 915],
    ['430 x 932', 430, 932],
  ]

  it('looks no further down the table at rest than FRAME.tableRestMm from the axis, however the view is turned or tilted, so a longer table moves no globe at rest; only as it stands back for a shake may it look further, up to FRAME.tableKeepMm inside the near edge', () => {
    expect(FRAME.tableRestMm).toBe(600)
    expect(tableReach(0)).toBe(FRAME.tableRestMm)
    expect(tableReach(1)).toBe(SLAB_SHAPE.nearMm - FRAME.tableKeepMm)
    expect(tableReach(1)).toBeGreaterThan(tableReach(0))
    expect(tableReach(0.5)).toBeCloseTo((tableReach(0) + tableReach(1)) / 2, 9)
    const through: Shaking = { beat: liftBeats, sinceLanding: long }
    let further = 0
    for (const [name, w, h] of [...screens, ...phones]) {
      const a = w / h
      for (const controls of [null, Math.round(0.152 * h)]) {
        const under = roomUnder(h, controls, w)
        const low = -1 + 2 * under
        for (const yaw of [-config.live.orbitYawDeg, 0, config.live.orbitYawDeg]) {
          for (const pitch of [-90, -1, 0, 6, 90]) {
            const rig = liveRig(a, yaw, pitch, under)
            if (onTable(rig, a).out > FRAME.tableRestMm + 1e-3) expect(-cover(rig, REST_POSE).heap, `${name} ${controls} ${yaw} ${pitch}`).toBeCloseTo(low, 6)
          }
        }
        const far = onTable(liveRig(a, 0, 0, under, through), a).out
        expect(far, `${name} ${controls} far`).toBeLessThanOrEqual(tableReach(1) + 1e-3)
        if (far > FRAME.tableRestMm + 1) further++
      }
    }
    expect(further).toBeGreaterThan(0)
  })

  it('stands back along its own axis, its aim where it rests, and on a narrow screen lifts the aim on a straight line only until the middle of the glass, at the highest moment of a shake, sits FRAME.shakeMid down the height, or as far as the near edge of the table asks', () => {
    expect(FRAME.shakeMid).toBeGreaterThanOrEqual(0.42)
    expect(FRAME.shakeMid).toBeLessThanOrEqual(0.5)
    const through: Shaking = { beat: liftBeats, sinceLanding: long }
    const stood = moments(FRAME.pathStepBeats).filter((m) => standBack(m.at) === 1)
    let lifted = 0
    let held = 0
    let straight = 0
    for (const [name, w, h] of [...screens, ...phones, ['360 x 880', 360, 880] as [string, number, number]]) {
      const a = w / h
      for (const controls of [null, Math.round(0.152 * h)]) {
        const under = roomUnder(h, controls, w)
        const rest = liveRig(a, 0, 0, under)
        const far = liveRig(a, 0, 0, under, through)
        const tag = `${name} ${controls}`
        if (far.distanceMm === rest.distanceMm) {
          expect(far, tag).toEqual(rest)
          continue
        }
        if (far.aimHeightMm === rest.aimHeightMm) {
          straight++
          expect(a, tag).toBeGreaterThanOrEqual(FRAME.narrowAspect)
          continue
        }
        expect(a, tag).toBeLessThan(FRAME.narrowAspect)
        expect(far.aimHeightMm, tag).toBeGreaterThan(rest.aimHeightMm)
        let highest = Infinity
        for (let n = 0; n < FRAME.shakePaths; n++) {
          const path = livePath(n)
          for (const m of stood) highest = Math.min(highest, glassMid(far, path.poseAt(m.beat)))
        }
        if (onTable(far, a).out < tableReach(1) - 1e-3) {
          lifted++
          expect(highest, tag).toBeGreaterThan(FRAME.shakeMid - 0.002)
          expect(highest, tag).toBeLessThan(FRAME.shakeMid + 0.002)
        } else {
          held++
          expect(onTable(far, a).out, tag).toBeCloseTo(tableReach(1), 4)
          expect(highest, tag).toBeGreaterThan(FRAME.shakeMid)
        }
        const slope = (far.aimHeightMm - rest.aimHeightMm) / (far.distanceMm - rest.distanceMm)
        let was = rest
        for (let v = 0.02; v <= 1; v += 0.02) {
          const rig = liveRig(a, 0, 0, under, { beat: v * liftBeats, sinceLanding: long })
          expect(rig.aimHeightMm - rest.aimHeightMm, `${tag} ${v}`).toBeCloseTo(slope * (rig.distanceMm - rest.distanceMm), 6)
          expect(rig.aimHeightMm, `${tag} ${v}`).toBeGreaterThanOrEqual(was.aimHeightMm)
          was = rig
        }
      }
    }
    expect(lifted).toBeGreaterThan(0)
    expect(held).toBeGreaterThan(0)
    expect(straight).toBeGreaterThan(0)
  })

  it('holds the globe of a phone in the middle of the screen through a shake: the middle of the glass between 42 and 58 percent of the height at every moment the camera has stood back, and on the way there and home never lower than that, and never more than a point higher than where it rests', () => {
    const all = moments(FRAME.pathStepBeats)
    const p = config.formats.phone
    let highest = Infinity
    let lowest = -Infinity
    for (const [name, w, h] of phones) {
      const a = w / h
      for (const controls of [null, Math.round(0.1825 * h)]) {
        const under = roomUnder(h, controls, w)
        const rests = glassMid(liveRig(a, 0, 0, under), REST_POSE)
        expect(rests, `${name} ${controls} rest`).toBeGreaterThan(0.36)
        expect(rests, `${name} ${controls} rest`).toBeLessThan(0.42)
        for (let n = 0; n < FRAME.shakePaths; n++) {
          const path = livePath(n)
          for (const m of all) {
            const mid = glassMid(liveRig(a, 0, 0, under, m.at), path.poseAt(m.beat))
            const tag = `${name} ${controls} path ${n} beat ${m.beat}`
            expect(mid, tag).toBeLessThanOrEqual(0.58)
            expect(mid, tag).toBeGreaterThan(rests - 0.01)
            if (standBack(m.at) === 1) {
              expect(mid, tag).toBeGreaterThanOrEqual(0.42)
              if (w === p.width && h === p.height) {
                highest = Math.min(highest, mid)
                lowest = Math.max(lowest, mid)
              }
            }
          }
        }
      }
    }
    expect(highest).toBeGreaterThan(0.425)
    expect(lowest).toBeLessThan(0.46)
  })

  it('goes back with the lift, stays for the strokes and the set-down, and comes home over a bar after the landing, never with a step', () => {
    expect(standBack()).toBe(0)
    expect(standBack(null)).toBe(0)
    expect(standBack({ beat: null, sinceLanding: long })).toBe(0)
    expect(standBack({ beat: null, sinceLanding: homeSeconds })).toBe(0)
    expect(standBack({ beat: 0, sinceLanding: long })).toBe(0)
    for (const b of [liftBeats, config.shake.swapWindow.fromBeat, config.shake.swapWindow.toBeat, bar - 1e-9]) expect(standBack({ beat: b, sinceLanding: long })).toBe(1)
    expect(standBack({ beat: null, sinceLanding: 0 })).toBe(1)
    expect(standBack({ beat: null, sinceLanding: -1 })).toBe(1)
    const fps = config.film.fps
    const frame = 1 / fps / beatSeconds
    let last = 0
    let fastest = 0
    for (let b = 0; b <= liftBeats + frame; b += frame) {
      const v = standBack({ beat: b, sinceLanding: long })
      expect(v).toBeGreaterThanOrEqual(last)
      fastest = Math.max(fastest, v - last)
      last = v
    }
    expect(fastest).toBeLessThan(0.07)
    expect(standBack({ beat: frame, sinceLanding: long })).toBeLessThan(0.01)
    expect(standBack({ beat: liftBeats - frame, sinceLanding: long })).toBeGreaterThan(0.999)
    last = 1
    for (let t = 0; t <= homeSeconds + 1 / fps; t += 1 / fps) {
      const v = standBack({ beat: null, sinceLanding: t })
      expect(v).toBeLessThanOrEqual(last)
      expect(last - v).toBeLessThan(0.015)
      last = v
    }
    expect(last).toBe(0)
    expect(standBack({ beat: null, sinceLanding: settleBeats * beatSeconds })).toBeGreaterThan(0.95)
    for (const since of [0.2, 0.5 * homeSeconds, 0.9 * homeSeconds]) {
      const before = standBack({ beat: null, sinceLanding: since })
      expect(standBack({ beat: 0, sinceLanding: since })).toBe(before)
      let was = before
      for (let b = frame; b <= liftBeats; b += frame) {
        const v = standBack({ beat: b, sinceLanding: since + b * beatSeconds })
        expect(Math.abs(v - was)).toBeLessThan(0.07)
        expect(v).toBeGreaterThanOrEqual(standBack({ beat: b, sinceLanding: long }))
        was = v
      }
    }
  })

  it('moves the picture by little from one frame to the next: the fastest the globe shrinks on a phone is under 2.5 percent a frame at 60 a second, and it grows again under half a percent a frame', () => {
    const p = config.formats.phone
    const a = p.width / p.height
    const under = roomUnder(p.height, null, p.width)
    const fps = 60
    const frame = 1 / fps / beatSeconds
    let out = 0
    let was = liveRig(a, 0, 0, under).distanceMm
    for (let b = frame; b <= liftBeats + frame; b += frame) {
      const d = liveRig(a, 0, 0, under, { beat: b, sinceLanding: long }).distanceMm
      out = Math.max(out, d / was - 1)
      was = d
    }
    expect(out).toBeGreaterThan(0)
    expect(out).toBeLessThan(0.025)
    let home = 0
    for (let t = 1 / fps; t <= homeSeconds; t += 1 / fps) {
      const d = liveRig(a, 0, 0, under, { beat: null, sinceLanding: t }).distanceMm
      home = Math.max(home, was / d - 1)
      was = d
    }
    expect(home).toBeLessThan(0.005)
    expect(was).toBeCloseTo(liveRig(a, 0, 0, under).distanceMm, 6)
  })

  it('is still the wide camera of the film in its pitch, its turn and its lens while it stands back, never nearer than the film stands', () => {
    const hero = rigOf('hero')
    for (const [name, w, h] of screens) {
      for (const back of [0.2, 0.5, 1]) {
        const rig = liveRig(w / h, 0, 0, roomUnder(h, null, w), { beat: back * liftBeats, sinceLanding: long })
        expect(rig.pitchDeg, name).toBe(hero.pitchDeg)
        expect(rig.yawDeg, name).toBe(hero.yawDeg + (w / h < FRAME.narrowAspect ? FRAME.narrowYawDeg : 0))
        expect(rig.fovDeg, name).toBe(hero.fovDeg)
        expect(rig.distanceMm, name).toBeGreaterThanOrEqual(hero.distanceMm)
      }
    }
  })

  /** The tilts a visitor can hold, in degrees from the level view: the lowest, then `n` evenly up to the highest. */
  const tiltsOf = (n: number): number[] => {
    const level = rigOf('hero').pitchDeg
    return [config.live.orbitPitchMinDeg - level, ...Array.from({ length: n }, (_, i) => ((i + 1) / n) * (config.live.orbitPitchMaxDeg - level))]
  }

  it('keeps a tilted view to the room the level one has: at every tilt the orbit allows, at rest and at every moment of every shake, the heap stays over the line of the controls and the lifted glass under the top edge by the margin, and the globe stays between the sides', () => {
    const paths = Array.from({ length: FRAME.shakePaths }, (_, n) => livePath(n))
    const all = moments(8 * FRAME.pathStepBeats)
    for (const [name, w, h] of screens) {
      const a = w / h
      for (const controls of [null, Math.round(0.152 * h)]) {
        const under = roomUnder(h, controls, w)
        const low = -1 + 2 * under
        for (const tilt of tiltsOf(4)) {
          const worst = cover(liveRig(a, 0, tilt, under), REST_POSE)
          for (const m of all) {
            const rig = liveRig(a, 0, tilt, under, m.at)
            for (const path of paths) {
              const c = cover(rig, path.poseAt(m.beat))
              worst.side = Math.max(worst.side, c.side)
              worst.top = Math.max(worst.top, c.top)
              worst.foot = Math.max(worst.foot, c.foot)
              worst.heap = Math.max(worst.heap, c.heap)
            }
          }
          expect(worst.top, `${name} ${controls} ${tilt} top`).toBeLessThanOrEqual(room + slack)
          expect(-worst.foot, `${name} ${controls} ${tilt} foot`).toBeGreaterThanOrEqual(low - slack)
          expect(-worst.heap, `${name} ${controls} ${tilt} heap`).toBeGreaterThanOrEqual(low - slack)
          // A tilt changes how near each end of a stroke stands, so the sides keep at least half the margin, not all of it.
          expect(worst.side / a, `${name} ${controls} ${tilt} side`).toBeLessThanOrEqual(1 - FRAME.edgeShare)
        }
      }
    }
  })

  it('moves the camera for a tilt only where the room asks: never nearer, not at all where the tilted globe still stands between the line and the margin, and where it stands back, only until the heap is on the line and the lifted glass on the margin', () => {
    let stood = 0
    let still = 0
    for (const [name, w, h] of screens) {
      const a = w / h
      for (const controls of [null, Math.round(0.152 * h)]) {
        const under = roomUnder(h, controls, w)
        const low = -1 + 2 * under
        for (const at of [null, { beat: liftBeats, sinceLanding: long }]) {
          const level = liveRig(a, 0, 0, under, at)
          for (const tilt of tiltsOf(8)) {
            const rig = liveRig(a, 0, tilt, under, at)
            const plain = { ...level, pitchDeg: rig.pitchDeg }
            expect(rig.distanceMm, `${name} ${controls} ${tilt}`).toBeGreaterThanOrEqual(level.distanceMm)
            if (edges(plain).heap >= low && shakeReach(plain).top <= room) {
              expect(rig.distanceMm, `${name} ${controls} ${tilt}`).toBe(level.distanceMm)
              still++
            }
            if (rig.distanceMm > level.distanceMm + 1e-6) {
              expect(edges(rig).heap, `${name} ${controls} ${tilt}`).toBeCloseTo(low, 6)
              expect(shakeReach(rig).top, `${name} ${controls} ${tilt}`).toBeCloseTo(room, 6)
              stood++
            }
          }
        }
      }
    }
    expect(stood).toBeGreaterThan(0)
    expect(still).toBeGreaterThan(0)
    const p = config.formats.phone
    const phone = roomUnder(p.height, null, p.width)
    for (const tilt of tiltsOf(8).slice(1)) expect(liveRig(p.width / p.height, 0, tilt, phone).distanceMm).toBe(liveRig(p.width / p.height, 0, 0, phone).distanceMm)
    const top = tiltsOf(1)[1]!
    expect(liveRig(hd.width / hd.height, 0, top, roomUnder(hd.height, null, hd.width)).distanceMm / liveRig(hd.width / hd.height, 0, 0, roomUnder(hd.height, null, hd.width)).distanceMm).toBeLessThan(1.25)
  })

  it('never steps as the view tilts: a tenth of a degree moves the camera back by under a millimetre and its aim by under a quarter of one, or by under a millimetre and a half where a view tilted down meets the near edge of the table', () => {
    const [lowest, highest] = tiltsOf(1) as [number, number]
    const most = { back: 0, up: 0, down: 0 }
    for (const [, w, h] of screens) {
      const a = w / h
      const under = roomUnder(h, null, w)
      for (const at of [null, { beat: liftBeats, sinceLanding: long }]) {
        let was = liveRig(a, 0, lowest, under, at)
        for (let tilt = lowest + 0.1; tilt <= highest + 1e-9; tilt += 0.1) {
          const rig = liveRig(a, 0, tilt, under, at)
          most.back = Math.max(most.back, Math.abs(rig.distanceMm - was.distanceMm))
          if (tilt > 1e-9) most.up = Math.max(most.up, Math.abs(rig.aimHeightMm - was.aimHeightMm))
          else most.down = Math.max(most.down, Math.abs(rig.aimHeightMm - was.aimHeightMm))
          was = rig
        }
      }
    }
    expect(most.back).toBeGreaterThan(0)
    expect(most.back).toBeLessThan(1)
    expect(most.up).toBeLessThan(0.25)
    expect(most.down).toBeLessThan(1.5)
  })
})

describe('the room behind the globe on a narrow upright screen', () => {
  type Light = { at: THREE.Vector3; size: number; energy: number }
  const lights = (new Backdrop() as unknown as { emitters: Light[] }).emitters
  /** A light counts as bright from a tenth of full, and its disc is seen to about 1.4 times its radius: both read off the app's still of a phone. */
  const bright = 0.1
  const soft = 1.4

  /** The bright lights of the room that an edge of the frame cuts, at rest: neither whole inside it, nor outside it, nor behind the glass. */
  const cut = (rig: Rig, w: number, h: number): { x: number; y: number; level: number }[] => {
    const pose = poseOfRig(rig)
    const cam = new THREE.PerspectiveCamera(pose.fovDeg, w / h, 1, 1e5)
    cam.position.copy(pose.position)
    cam.lookAt(pose.aim)
    cam.updateMatrixWorld()
    const f = h / 2 / Math.tan((pose.fovDeg * RAD) / 2)
    const glass = new THREE.Vector3(0, sphereCentreMm, 0).project(cam)
    const gx = ((glass.x + 1) / 2) * w
    const gy = ((1 - glass.y) / 2) * h
    const gr = (f * sphereRadiusMm) / pose.position.distanceTo(new THREE.Vector3(0, sphereCentreMm, 0))
    const out: { x: number; y: number; level: number }[] = []
    for (const e of lights) {
      if (e.at.y <= 0) continue
      const depth = e.at.clone().sub(pose.position).dot(pose.aim.clone().sub(pose.position).normalize())
      const mm = e.size + pose.apertureMm * Math.abs(depth / pose.focusMm - 1) + farApertureMm(pose) * Math.max(0, depth / farFromMm(pose) - 1)
      const level = (e.energy * e.size * e.size) / (mm * mm)
      if (level < bright) continue
      const n = e.at.clone().project(cam)
      const x = ((n.x + 1) / 2) * w
      const y = ((1 - n.y) / 2) * h
      const r = (soft * mm * f) / depth
      const whole = x - r >= 0 && x + r <= w && y - r >= 0 && y + r <= h
      const outside = x + r < 0 || x - r > w || y + r < 0 || y - r > h
      const behind = Math.hypot(x - gx, y - gy) < gr - r
      if (!whole && !outside && !behind) out.push({ x, y, level })
    }
    return out
  }

  const narrow: [number, number][] = [
    [320, 568],
    [360, 800],
    [375, 667],
    [config.formats.phone.width, config.formats.phone.height],
    [393, 852],
    [412, 915],
    [430, 932],
  ]

  it('stands FRAME.narrowYawDeg round the globe at rest, where no bright light of the room is cut by an edge of the frame', () => {
    for (const [w, h] of narrow) {
      expect(w / h).toBeLessThan(FRAME.narrowAspect)
      for (const controls of [null, Math.round(0.152 * h)]) {
        const rig = liveRig(w / h, 0, 0, roomUnder(h, controls, w))
        expect(rig.yawDeg).toBe(rigOf('hero').yawDeg + FRAME.narrowYawDeg)
        expect(cut(rig, w, h), `${w} x ${h} ${controls}: FRAME.narrowYawDeg was chosen for the lights of the room as they are placed`).toEqual([])
      }
    }
  })

  it('mends what the review saw: straight on, a phone has one bright light cut in half by its left edge, over the middle of the glass', () => {
    const p = config.formats.phone
    const rig = { ...liveRig(p.width / p.height, 0, 0, roomUnder(p.height, null, p.width)), yawDeg: rigOf('hero').yawDeg }
    const seen = cut(rig, p.width, p.height)
    expect(seen).toHaveLength(1)
    expect(Math.abs(seen[0]!.x)).toBeLessThan(0.03 * p.width)
    expect(seen[0]!.y).toBeLessThan(p.height / 2)
  })

  it('leaves the turn alone on every other screen: the film\'s own', () => {
    for (const [w, h] of [[1024, 1366], [1000, 1000], [1920, 1080], [844, 390], [2560, 1080]] as const) expect(liveRig(w / h, 0, 0, roomUnder(h, null, w)).yawDeg).toBe(rigOf('hero').yawDeg)
  })
})

describe('the side of the upright branch is the page\'s own, whatever the rounding makes of its buffer (Order 693, M3)', () => {
  /** The buffer the app draws a page into at a pixel ratio: each side rounded for itself (`size`, src/app/painter.ts). */
  const buffer = (w: number, h: number, ratio: number): number => Math.max(2, Math.round(w * ratio)) / Math.max(2, Math.round(h * ratio))
  /** The pixel ratios of the levels of the quality, as a screen of ratio 2 or more is given them (src/core/quality.ts). */
  const ratios = levels.map((l) => l.pixelRatioCap)
  /** A page a hair under the branch, in CSS pixels: the governor takes it from one level to the next without a resize. */
  const [w, h] = [319, 532] as const
  const under = roomUnder(h, null, w)
  const front = rigOf('hero').yawDeg

  it('the case: a page of 319 by 532 CSS pixels lies under the branch, its buffer at the middle level of the quality lies over it', () => {
    expect(ratios).toEqual([2, 1.5, 1])
    expect(ratios.map((r) => [Math.round(w * r), Math.round(h * r)])).toEqual([[638, 1064], [479, 798], [319, 532]])
    expect(ratios.map((r) => buffer(w, h, r) < FRAME.narrowAspect)).toEqual([true, false, true])
    expect(uprightOf(w, h)).toBe(true)
    expect(uprightOf(w + 1, h)).toBe(false)
    // A page at the branch itself is not upright, as an aspect at it is not.
    expect(uprightOf(3, 5)).toBe(false)
    expect(uprightOf(390, 844)).toBe(true)
    expect(uprightOf(1280, 720)).toBe(false)
  })

  it('on the page\'s side the camera has one yaw in all three buffers, at rest and with a turn held, and the glass stays within a tenth of a CSS pixel', () => {
    const side = w / h < FRAME.narrowAspect
    for (const look of [0, -14.7679, 20]) {
      const rigs = ratios.map((r) => liveRig(buffer(w, h, r), look, 0, under, null, side))
      const first = framingOfRig(rigs[0]!, w, h).globe
      expect(rigs[0]!.yawDeg, `turn ${look}`).toBe(liveRig(w / h, look, 0, under).yawDeg)
      for (const rig of rigs) {
        expect(rig.yawDeg, `turn ${look}`).toBe(rigs[0]!.yawDeg)
        const globe = framingOfRig(rig, w, h).globe
        expect(Math.abs(globe.cy - first.cy), `turn ${look}`).toBeLessThan(0.1)
        expect(Math.abs(globe.r - first.r), `turn ${look}`).toBeLessThan(0.2)
      }
    }
    expect(liveRig(buffer(w, h, 1.5), 0, 0, under, null, side).yawDeg).toBe(front + FRAME.narrowYawDeg)
  })

  it('by the buffer\'s own aspect, which is how a picture without a page is fitted, the middle level turns back by FRAME.narrowYawDeg and its glass lies more than 5 CSS pixels lower: what a reader found', () => {
    const rigs = ratios.map((r) => liveRig(buffer(w, h, r), 0, 0, under))
    expect(rigs.map((rig) => rig.yawDeg)).toEqual([front + FRAME.narrowYawDeg, front, front + FRAME.narrowYawDeg])
    const cy = rigs.map((rig) => framingOfRig(rig, w, h).globe.cy)
    expect(cy[1]! - cy[0]!).toBeGreaterThan(5)
    expect(cy[2]).toBe(cy[0])
  })

  it('a camera that is told no side takes the side of its aspect, as every camera did before', () => {
    for (const aspect of [0.3, 390 / 844, 0.5996, FRAME.narrowAspect, 0.6003, 0.75, 1, 16 / 9, 2.37]) {
      for (const [yaw, pitch, room] of [[0, 0, 0], [20, -3, 0.12], [-52, 6, 0.2]] as const) {
        expect(liveRig(aspect, yaw, pitch, room), `aspect ${aspect}`).toEqual(liveRig(aspect, yaw, pitch, room, null, aspect < FRAME.narrowAspect))
      }
    }
  })
})
