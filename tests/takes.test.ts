import { describe, expect, it } from 'vitest'
import { config } from '../src/config'
import { buildCut, cutList, type Plan } from '../src/film/cut'
import { JOIN_GAP, byFrame, cameraKeys, cameraNumbers, cutProblems, cutsIn, easeAt, framePose, frameRig, loopCamera, mixRig, poseGap, poseOfRig, rigGiven, rigOf, takeAt, takeCameras } from '../src/film/moves'
import { EASES, planProblems, type ShotRules } from '../src/film/shots'
import { poseById, poseOf, poseWith } from '../src/scene/cameras'

const rules: ShotRules = { seasons: config.seasons, cameras: Object.keys(config.cameras), beatsPerBar: config.film.beatsPerBar, globeMm: Math.max(config.globe.sphereDiameterMm, config.globe.baseDiameterMm) }
const fps = config.film.fps
const beat = Math.round((60 / config.film.defaultBpm) * fps)

const plan: Plan = {
  id: 'test-takes',
  cameras: {
    door: { camera: 'macro', yawDeg: -26, aimXMm: -12, aimZMm: 18 },
    'door-on': { camera: 'door', yawDeg: 2 },
  },
  shots: [
    {
      id: 'open',
      kind: 'hold',
      season: 'winter',
      bars: 4,
      takes: [
        { id: 'pull', beats: 8, shows: 'the pull back from the macro camera', from: 'macro', to: 'hero', ease: 'pull' },
        { id: 'door', beats: 4, shows: 'the door', from: 'door', to: 'door-on' },
        {
          id: 'lights',
          beats: 3,
          shows: 'the lights of the tree',
          from: { camera: 'interior', yawDeg: -30, aimXMm: 20, aimZMm: 6 },
          via: { camera: 'interior', yawDeg: -5, distanceMm: 240, aimXMm: 20, aimZMm: 6 },
          to: { camera: 'interior', yawDeg: 20, aimXMm: 20, aimZMm: 6 },
          ease: 'inOut',
        },
        { id: 'whole', beats: 1, shows: 'the whole globe before the shake', camera: 'hero' },
      ],
    },
    { id: 'shake-1', kind: 'shake', from: 'winter', to: 'spring', bars: 1 },
    {
      id: 'spring',
      kind: 'hold',
      season: 'spring',
      bars: 2,
      takes: [
        { id: 'landed', beats: 4, shows: 'the landing, from the camera of the shake', camera: 'hero' },
        { id: 'bloom', beats: 4, shows: 'the blossom', from: { fovDeg: 16, distanceMm: 200, yawDeg: 30, pitchDeg: 8, aimHeightMm: 70, apertureMm: 1, focusShiftMm: -4, aimXMm: 15, aimZMm: -10 }, to: { camera: 'macro', yawDeg: 40 } },
      ],
    },
  ],
}

const cut = buildCut(null, fps, plan)
const take = (id: string) => cut.takes.find((t) => t.id === id)!

describe('takes: a hold cut into takes with cameras of their own', () => {
  it('reads the plan without a problem and cuts every take on a beat line', () => {
    expect(planProblems(plan, rules)).toEqual([])
    expect(cut.frameCount).toBe(7 * 4 * beat)
    expect(cut.takes.map((t) => t.id)).toEqual(['pull', 'door', 'lights', 'whole', 'shake-1', 'landed', 'bloom'])
    expect(cut.takes.map((t) => t.first)).toEqual([0, 8, 12, 15, 16, 20, 24].map((b) => b * beat))
    cut.takes.forEach((t, i) => expect(t.last).toBe((cut.takes[i + 1]?.first ?? cut.frameCount) - 1))
    for (const t of cut.takes) expect(t.first % beat).toBe(0)
    expect(cut.takes.map((t) => t.kind)).toEqual(['take', 'take', 'take', 'take', 'shake', 'take', 'take'])
    expect(byFrame(cut)).toBe(true)
    expect(cutProblems(cut)).toEqual([])
  })

  it('stands exactly on the first camera at the first frame of a take and on the last camera at its last frame', () => {
    const door = take('door')
    expect(frameRig(cut, door.first)).toEqual(rigGiven('door', plan.cameras))
    expect(frameRig(cut, door.last)).toEqual(rigGiven('door-on', plan.cameras))
    expect(frameRig(cut, 0)).toEqual(rigOf('macro'))
    expect(frameRig(cut, take('pull').last)).toEqual(rigOf('hero'))
    const bloom = take('bloom')
    expect(frameRig(cut, bloom.first)).toEqual({ fovDeg: 16, distanceMm: 200, yawDeg: 30, pitchDeg: 8, aimHeightMm: 70, apertureMm: 1, focusShiftMm: -4, aimXMm: 15, aimZMm: -10 })
    expect(frameRig(cut, bloom.last)).toEqual({ ...rigOf('macro'), yawDeg: 40 })
  })

  it('moves the distance by ratio and the rest evenly, as mixRig does, along the easing', () => {
    const pull = take('pull')
    for (const f of [1, 30, 144, 200, pull.last - 1]) {
      const w = easeAt('pull', (f - pull.first) / (pull.last - pull.first))
      const want = mixRig(rigOf('macro'), rigOf('hero'), w)
      const got = frameRig(cut, f)
      for (const k of ['fovDeg', 'distanceMm', 'yawDeg', 'pitchDeg', 'aimHeightMm', 'apertureMm', 'focusShiftMm'] as const) expect(got[k]).toBeCloseTo(want[k], 9)
    }
    const door = take('door')
    const mid = frameRig(cut, door.first, (door.first + door.last) / 2 / fps)
    expect(mid.yawDeg).toBeCloseTo(-12, 9)
    expect(mid.aimXMm).toBeCloseTo(-12, 9)
    expect(mid.aimZMm).toBeCloseTo(18, 9)
  })

  it('goes through the middle camera at half the way of a take that has one', () => {
    const lights = take('lights')
    const half = (lights.first + lights.last) / 2 / fps
    const mid = frameRig(cut, lights.first, half)
    const via = rigGiven(lights.given!.via!, plan.cameras)
    expect(mid.distanceMm).toBeCloseTo(via.distanceMm, 6)
    expect(mid.yawDeg).toBeCloseTo(via.yawDeg, 9)
    const straight = Math.sqrt(rigGiven(lights.given!.from!, plan.cameras).distanceMm * rigGiven(lights.given!.to!, plan.cameras).distanceMm)
    expect(Math.abs(mid.distanceMm - straight)).toBeGreaterThan(50)
  })

  it('knows every easing, each from 0 to 1, and carries the way on past both ends at the speed it has there', () => {
    for (const e of EASES) {
      expect(easeAt(e, 0)).toBe(0)
      expect(easeAt(e, 1)).toBe(1)
      for (let i = 1; i <= 100; i++) expect(easeAt(e, i / 100)).toBeGreaterThanOrEqual(easeAt(e, (i - 1) / 100))
      const h = 1e-6
      expect((easeAt(e, -h) - easeAt(e, 0)) / -h).toBeCloseTo((easeAt(e, h) - easeAt(e, 0)) / h, 4)
      expect((easeAt(e, 1 + h) - easeAt(e, 1)) / h).toBeCloseTo((easeAt(e, 1) - easeAt(e, 1 - h)) / h, 4)
    }
    expect(easeAt(undefined, 0.3)).toBe(0.3)
    expect(easeAt('pull', 0.01)).toBeGreaterThan(0.03)
  })
})

describe('cuts: the camera jumps between two takes on a beat line', () => {
  it('lists a cut where the camera of one take does not go on into the next, and none where it does', () => {
    const jumps = cut.takes.map((_, i) => cutsIn(cut, i))
    expect(jumps).toEqual([false, true, true, true, false, false, true])
    const list = cutList(cut, cameraKeys(cut), loopCamera(), takeCameras(cut)) as { version: number; plan: string; cuts: { frame: number; bar: number; beat: number; from: string; to: string }[]; takes: { id: string; cut: boolean; first: number; keys: { frame: number }[] }[] }
    expect(list.version).toBe(2)
    expect(list.plan).toBe('test-takes')
    expect(list.cuts.map((c) => c.frame)).toEqual([8, 12, 15, 24].map((b) => b * beat))
    expect(list.cuts.map((c) => [c.bar, c.beat])).toEqual([[2, 0], [3, 0], [3, 3], [6, 0]])
    expect(list.cuts[0]).toMatchObject({ from: 'pull', to: 'door' })
    for (const t of list.takes) expect(t.keys[0]!.frame).toBe(t.first)
  })

  it('jumps by far more than a frame of any move at a cut, and by nothing at a join', () => {
    const door = take('door')
    const pull = take('pull')
    expect(poseGap(framePose(cut, pull.last), framePose(cut, door.first))).toBeGreaterThan(100)
    const shake = take('shake-1')
    expect(poseGap(framePose(cut, shake.first - 1), framePose(cut, shake.first))).toBeLessThan(JOIN_GAP)
    expect(poseGap(framePose(cut, shake.last), framePose(cut, shake.last + 1))).toBeLessThan(JOIN_GAP)
  })

  it('says so when the frame after a landing is not drawn from the camera of the shake', () => {
    const wrong: Plan = JSON.parse(JSON.stringify(plan))
    const spring = wrong.shots[2]!
    if (spring.kind !== 'hold') throw new Error('not a hold')
    spring.takes![0]!.camera = 'low'
    expect(planProblems(wrong, rules)).toEqual([])
    expect(cutProblems(buildCut(null, fps, wrong)).join('\n')).toMatch(/take landed begins on another camera than the one shake shake-1 is locked on/)
  })
})

describe('the shutter at a cut: no frame reaches across it', () => {
  const door = take('door')
  const lights = take('lights')
  const shutter = config.film.shutterDegrees / 360 / fps

  it('draws every sample of the last frame before a cut on the way of its own take, carried on', () => {
    const a = frameRig(cut, door.last)
    const perFrame = (rigGiven('door-on', plan.cameras).yawDeg - rigGiven('door', plan.cameras).yawDeg) / (door.last - door.first)
    for (const share of [0, 0.25, 0.5, 0.999]) {
      const r = frameRig(cut, door.last, door.last / fps + share * shutter)
      expect(r.yawDeg).toBeCloseTo(a.yawDeg + perFrame * share * shutter * fps, 9)
      expect(r.aimXMm).toBeCloseTo(-12, 9)
      expect(r.distanceMm).toBeCloseTo(a.distanceMm, 9)
    }
  })

  it('draws whatever is asked beside the first frame after a cut on the way of its own take, also before that frame', () => {
    const first = frameRig(cut, lights.first)
    for (const back of [0.25, 0.5, 1, 2]) {
      const r = frameRig(cut, lights.first, (lights.first - back) / fps)
      expect(poseGap(poseOfRig(r), poseOfRig(first))).toBeLessThan(1e-9)
      expect(poseGap(poseOfRig(r), framePose(cut, door.last))).toBeGreaterThan(50)
    }
    const on = frameRig(cut, door.last, (door.last + 3) / fps)
    expect(poseGap(poseOfRig(on), framePose(cut, lights.first))).toBeGreaterThan(50)
    expect(takeAt(cut, door.last).id).toBe('door')
    expect(takeAt(cut, lights.first).id).toBe('lights')
  })
})

describe('the aim off the axis', () => {
  it('turns the camera round a point off the axis and looks at it', () => {
    const spec = { fovDeg: 16, distanceMm: 200, yawDeg: 30, pitchDeg: 10, aimHeightMm: 60, aimXMm: 25, aimZMm: -15 }
    const p = poseOf(spec)
    expect([p.aim.x, p.aim.y, p.aim.z]).toEqual([25, 60, -15])
    expect(p.position.distanceTo(p.aim)).toBeCloseTo(200, 9)
    const on = poseOf({ ...spec, aimXMm: 0, aimZMm: 0 })
    expect(p.position.x - on.position.x).toBeCloseTo(25, 9)
    expect(p.position.y - on.position.y).toBeCloseTo(0, 9)
    expect(p.position.z - on.position.z).toBeCloseTo(-15, 9)
    const turned = poseOf({ ...spec, yawDeg: 75 })
    expect(turned.position.distanceTo(turned.aim)).toBeCloseTo(200, 9)
    expect([turned.aim.x, turned.aim.z]).toEqual([25, -15])
  })

  it('draws as before where the two fields are left out', () => {
    const c = config.cameras.hero!
    const p = poseOf(c)
    expect([p.aim.x, p.aim.z]).toEqual([0, 0])
    expect(cameraNumbers(poseOf({ ...c, aimXMm: 0, aimZMm: 0 }))).toEqual(cameraNumbers(p))
    expect('aimXMm' in rigOf('hero')).toBe(false)
    expect('aimXMm' in mixRig(rigOf('hero'), rigOf('macro'), 0.4)).toBe(false)
  })

  it("takes a rig's own aperture and focus shift, and the named camera's lens where the rig leaves them out", () => {
    const rig = { fovDeg: 16, distanceMm: 220, yawDeg: 20, pitchDeg: 8, aimHeightMm: 60 }
    const lens = poseById('macro')
    const macro = config.cameras.macro!
    const plain = poseWith('macro', rig)
    expect(plain.apertureMm).toBe(lens.apertureMm)
    expect(plain.focusMm).toBe(220 + (lens.focusMm - macro.distanceMm))
    const own = poseWith('macro', { ...rig, apertureMm: 0.7, focusShiftMm: -9, aimXMm: 5 })
    expect(own.apertureMm).toBe(0.7)
    expect(own.focusMm).toBe(211)
    expect(own.aim.x).toBe(5)
    const half = poseWith('macro', { ...rig, focusShiftMm: -9 })
    expect(half.apertureMm).toBe(lens.apertureMm)
    expect(half.focusMm).toBe(211)
  })
})
