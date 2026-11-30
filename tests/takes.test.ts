import { describe, expect, it } from 'vitest'
import { config, type CameraGiven } from '../src/config'
import { buildCut, cutList, type Cut, type Plan } from '../src/film/cut'
import { centrePacePx, shutterTravelPx, spreadAt } from '../src/film/motion'
import { JOIN_GAP, byFrame, cameraKeys, cameraNumbers, cutProblems, cutsIn, easeAt, filmPose, framePose, frameRig, loopCamera, mixRig, poseGap, poseOfRig, rigGiven, rigOf, takeAt, takeCameras } from '../src/film/moves'
import { EASES, planProblems, shotProblems, type ShotRules } from '../src/film/shots'
import { filmTimeline, globePoseAt, prerollSeconds } from '../src/film/timeline'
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

  it("holds the frame after a landing to the shake's aperture and focus shift too, by the same tolerance, and says which number differs (order 459)", () => {
    const after = (camera: CameraGiven): string[] => {
      const p: Plan = JSON.parse(JSON.stringify(plan))
      const spring = p.shots[2]!
      if (spring.kind !== 'hold') throw new Error('not a hold')
      spring.takes![0]!.camera = camera
      expect(planProblems(p, rules)).toEqual([])
      return cutProblems(buildCut(null, fps, p))
    }
    const hero = rigOf('hero')
    const words = (what: string): string => `take landed begins on another camera than the one shake shake-1 is locked on (${what}): the frame after a landing is drawn from the shake's camera, and a cut away comes on a later beat`
    expect(after('hero')).toEqual([])
    expect(after({ camera: 'hero', apertureMm: hero.apertureMm + 0.5 })).toEqual([words('the aperture differs by 0.5 mm')])
    expect(after({ camera: 'hero', focusShiftMm: hero.focusShiftMm + 6 })).toEqual([words('the focus shift differs by 6 mm')])
    expect(after({ camera: 'hero', apertureMm: hero.apertureMm + 0.5, focusShiftMm: hero.focusShiftMm - 2 })).toEqual([words('the aperture differs by 0.5 mm, the focus shift differs by 2 mm')])
    expect(after({ camera: 'hero', apertureMm: hero.apertureMm + JOIN_GAP / 2, focusShiftMm: hero.focusShiftMm - JOIN_GAP / 2 })).toEqual([])
    expect(after({ camera: 'hero', apertureMm: hero.apertureMm + JOIN_GAP * 2 })).toEqual([words('the aperture differs by 0.002 mm')])
    expect(after({ camera: 'hero', fovDeg: hero.fovDeg + 1 })).toEqual([words('the field of view differs by 1 degrees')])
    const low = after('low').join('\n')
    expect(low).toMatch(/the place of the lens differs by [\d.]+ mm/)
    const lowRig = rigOf('low')
    expect(/the aperture differs/.test(low)).toBe(Math.abs(lowRig.apertureMm - hero.apertureMm) > JOIN_GAP)
    expect(/the focus shift differs/.test(low)).toBe(Math.abs(lowRig.focusShiftMm - hero.focusShiftMm) > JOIN_GAP)
    const shaken: Plan = JSON.parse(JSON.stringify(plan))
    const shake = shaken.shots[1]!
    if (shake.kind !== 'shake') throw new Error('not a shake')
    shake.camera = { camera: 'hero', apertureMm: hero.apertureMm + 1 }
    expect(planProblems(shaken, rules)).toEqual([])
    expect(cutProblems(buildCut(null, fps, shaken)).join('\n')).toMatch(/take landed begins on another camera than the one shake shake-1 is locked on \(the aperture differs by 1 mm\)/)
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

describe('the shutter at a cut: what the two frames beside it are drawn with', () => {
  const door = take('door')
  const lights = take('lights')
  const shutter = config.film.shutterDegrees / 360 / fps
  const W = config.formats.preview.width
  const H = config.formats.preview.height
  const frameTime = (i: number) => prerollSeconds + i / fps
  // The page's camera of one frame (capture/showcase.ts, frameCamera): the frame's own take, at whatever time is asked.
  const cameraOf = (c: Cut, i: number, asked: number[] = []) => (t: number) => {
    asked.push(t - prerollSeconds)
    return framePose(c, i, t - prerollSeconds)
  }
  const globeOf = (c: Cut) => {
    const tl = filmTimeline(c)
    return (sec: number) => globePoseAt(tl, sec)
  }
  const withTake = (id: string, camera: CameraGiven): Cut => {
    const p = JSON.parse(JSON.stringify(plan)) as Plan
    const open = p.shots[0]!
    if (open.kind !== 'hold') throw new Error('not a hold')
    open.takes = open.takes!.map((t) => (t.id === id ? { id: t.id, beats: t.beats, shows: t.shows, camera } : t))
    return buildCut(null, fps, p)
  }
  const numbers = (c: Cut, i: number) => {
    const pose = cameraOf(c, i)
    const globe = globeOf(c)
    const from = frameTime(i)
    return {
      travel: shutterTravelPx(from, shutter, globe, pose, W, H),
      pace: [0, 0.25, 0.5, 0.75, 1].map((u) => centrePacePx(from + u * shutter, shutter, globe, pose, W, H)),
      spread: [0, 0.5, 0.875].map((u) => spreadAt(from + u * shutter, shutter / 8, globe, pose, W, H)),
    }
  }

  it('is asked for times on the other side of the cut, and answers them from the frame\'s own take', () => {
    const asked: number[] = []
    const pose = cameraOf(cut, lights.first, asked)
    centrePacePx(frameTime(lights.first), shutter, globeOf(cut), pose, W, H)
    spreadAt(frameTime(lights.first), shutter / 8, globeOf(cut), pose, W, H)
    const before = asked.filter((t) => t < lights.first / fps)
    expect(before.length).toBeGreaterThan(0)
    for (const t of before) {
      expect(poseGap(framePose(cut, lights.first, t), framePose(cut, lights.first))).toBeLessThan(1)
      expect(poseGap(framePose(cut, lights.first, t), framePose(cut, door.last))).toBeGreaterThan(50)
    }
  })

  it('draws the last frame before a cut with the same numbers whatever the take after it is', () => {
    const other = withTake('lights', 'low')
    expect(poseGap(framePose(other, lights.first), framePose(cut, lights.first))).toBeGreaterThan(50)
    expect(numbers(other, door.last)).toEqual(numbers(cut, door.last))
    expect(numbers(cut, door.last).travel).toBeGreaterThan(0)
  })

  it('draws the first frame after a cut with the same numbers whatever the take before it is', () => {
    const other = withTake('door', 'low')
    expect(poseGap(framePose(other, door.last), framePose(cut, door.last))).toBeGreaterThan(50)
    expect(numbers(other, lights.first)).toEqual(numbers(cut, lights.first))
  })

  it('would carry the take before the cut into the first frame after it if the camera were read by the time alone', () => {
    const globe = globeOf(cut)
    const from = frameTime(lights.first)
    const byTime = (t: number) => filmPose(cut, t - prerollSeconds)
    const own = centrePacePx(from, shutter, globe, cameraOf(cut, lights.first), W, H)
    const ghost = centrePacePx(from, shutter, globe, byTime, W, H)
    expect(Math.hypot(...own)).toBeLessThan(50)
    expect(Math.hypot(...ghost)).toBeGreaterThan(1000)
  })
})

describe('the words of a take', () => {
  const wrong = (change: (takes: Record<string, unknown>[]) => void): string => {
    const p = JSON.parse(JSON.stringify(plan)) as Plan
    const open = p.shots[0]!
    if (open.kind !== 'hold') throw new Error('not a hold')
    change(open.takes as unknown as Record<string, unknown>[])
    return planProblems(p, rules).join('\n')
  }

  it('says what is wrong with a take', () => {
    expect(wrong((t) => (t[1]!.beats = 5))).toMatch(/the takes of open add up to 17 beats, not to its 4 bars \(16 beats\)/)
    expect(wrong((t) => (t[1]!.beats = 1.5))).toMatch(/take door is not a whole number of beats, one or more: 1.5/)
    expect(wrong((t) => (t[1]!.beats = 0))).toMatch(/take door is not a whole number of beats, one or more: 0/)
    expect(wrong((t) => delete t[1]!.shows)).toMatch(/take door does not say what it shows/)
    expect(wrong((t) => delete t[1]!.to)).toMatch(/take door gives neither one camera nor a first and a last camera/)
    expect(wrong((t) => (t[1]!.camera = 'hero'))).toMatch(/take door gives one camera for a take that stands still and a first, a middle or a last camera as well/)
    expect(wrong((t) => (t[1]!.ease = 'bounce'))).toMatch(/take door names an easing that does not exist: bounce/)
    expect(wrong((t) => (t[1]!.from = 'nowhere'))).toMatch(/take door: from names a camera that does not exist: nowhere/)
    expect(wrong((t) => (t[1]!.from = { camera: 'macro', yawDegrees: 4 }))).toMatch(/take door: from has a field that is not a camera's: yawDegrees/)
    expect(wrong((t) => (t[1]!.from = { fovDeg: 16, distanceMm: 200, yawDeg: 0, pitchDeg: 0, aimHeightMm: 60 }))).toMatch(/take door: from names no camera, so it is a rig in full, and its apertureMm is missing/)
    expect(wrong((t) => (t[1]!.id = 'pull'))).toMatch(/two shots or takes share the id pull/)
    expect(wrong((t) => (t[1]!.speed = 2))).toMatch(/take door has a field that is not a take's: speed/)
  })

  it('reads the shots of today, which give no takes, without a problem', () => {
    expect(shotProblems(config.film.shots, rules)).toEqual([])
    expect(byFrame(buildCut(null))).toBe(false)
    expect(buildCut(null).takes.map((t) => t.kind)).toEqual(config.film.shots.map((s) => (s.kind === 'shake' ? 'shake' : 'move')))
  })

  it('lets a film end on a shake and hold any number of bars and shakes', () => {
    const p: Plan = { id: 'short', shots: [{ id: 'a', kind: 'hold', season: 'fall', bars: 7, takes: [{ id: 'a1', beats: 28, shows: 'the pull back', from: 'macro', to: 'hero', ease: 'pull' }] }, { id: 's', kind: 'shake', from: 'fall', to: 'winter', bars: 1 }] }
    expect(planProblems(p, rules)).toEqual([])
    const c = buildCut(null, fps, p)
    expect(cutProblems(c)).toEqual([])
    expect(c.frameCount).toBe(8 * 4 * beat)
    expect(c.shakes.map((s) => s.landing)).toEqual([c.frameCount])
    expect(c.sections.map((s) => [s.season, s.bars])).toEqual([['fall', 8]])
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

describe('a take through a middle camera may pass beyond its ends, as cut/FORM.md says (order 461 point 5-5, report 456 point 3)', () => {
  const yawThrough = (via: number): number[] => {
    const through: Plan = {
      id: 'test-via',
      shots: [
        {
          id: 'open',
          kind: 'hold',
          season: 'winter',
          bars: 3,
          takes: [
            { id: 'pull', beats: 8, shows: 'the pull back', from: 'macro', to: 'hero', ease: 'pull' },
            { id: 'arc', beats: 4, shows: 'an arc', from: { camera: 'hero', yawDeg: 0 }, via: { camera: 'hero', yawDeg: via }, to: { camera: 'hero', yawDeg: 10 } },
          ],
        },
      ],
    }
    expect(planProblems(through, rules)).toEqual([])
    const made = buildCut(null, fps, through)
    expect(cutProblems(made)).toEqual([])
    const arc = made.takes.find((t) => t.id === 'arc')!
    return Array.from({ length: arc.last - arc.first + 1 }, (_, k) => frameRig(made, arc.first + k).yawDeg)
  }

  it('goes one way only where the middle value lies between a quarter and three quarters of the way from the one end to the other', () => {
    for (const via of [2.5, 5, 7.5]) {
      const yaw = yawThrough(via)
      expect([yaw[0], yaw.at(-1)], `via ${via}`).toEqual([0, 10])
      for (let k = 1; k < yaw.length; k++) expect(yaw[k]! - yaw[k - 1]!, `via ${via}, frame ${k}`).toBeGreaterThan(-1e-9)
    }
  })

  it('passes beyond the end that the middle value lies nearer to, and turns back: a yaw of 0, 9 and 10 reaches 10.56, and one of 0, 1 and 10 goes back to -0.56 first', () => {
    const late = yawThrough(9)
    expect([late[0], late.at(-1)]).toEqual([0, 10])
    expect(Math.max(...late)).toBeCloseTo(10.5625, 2)
    expect(late.indexOf(Math.max(...late)) / (late.length - 1)).toBeCloseTo(0.8125, 1)
    expect(late.filter((v) => v > 10).length).toBeGreaterThan(late.length / 4)
    const early = yawThrough(1)
    expect(Math.min(...early)).toBeCloseTo(-0.5625, 2)
    expect(early.indexOf(Math.min(...early)) / (early.length - 1)).toBeCloseTo(0.1875, 1)
  })
})

describe('the focus lies in front of the lens (order 461 point 5-3, report 456 point 3)', () => {
  const full = { fovDeg: 16, distanceMm: 120, yawDeg: 0, pitchDeg: 5, aimHeightMm: 60, apertureMm: 1, focusShiftMm: -200 }
  const five = { fovDeg: 16, distanceMm: 120, yawDeg: 0, pitchDeg: 5, aimHeightMm: 60 }
  const planWith = (near: Record<string, unknown>, cameras?: Record<string, CameraGiven>): Plan =>
    ({
      id: 'test-focus',
      ...(cameras ? { cameras } : {}),
      shots: [
        {
          id: 'open',
          kind: 'hold',
          season: 'winter',
          bars: 3,
          takes: [
            { id: 'pull', beats: 8, shows: 'the pull back', from: 'macro', to: 'hero', ease: 'pull' },
            { id: 'near', beats: 4, shows: 'a near look', ...near },
          ],
        },
      ],
    }) as Plan

  it('refuses a camera whose distance and focus shift are both given and are not above zero together, by its name', () => {
    expect(planProblems(planWith({ camera: full }), rules)).toEqual(['take near: camera puts the focus at or behind the lens: distanceMm (120) plus focusShiftMm (-200) is not above zero'])
    expect(planProblems(planWith({ camera: { camera: 'hero', distanceMm: 120, focusShiftMm: -120 } }), rules)).toEqual(['take near: camera puts the focus at or behind the lens: distanceMm (120) plus focusShiftMm (-120) is not above zero'])
    expect(planProblems(planWith({ camera: 'close' }, { close: full }), rules)).toEqual(["the plan's camera close puts the focus at or behind the lens: distanceMm (120) plus focusShiftMm (-200) is not above zero"])
    expect(planProblems(planWith({ camera: { ...full, focusShiftMm: -119 } }), rules)).toEqual([])
    expect(cutProblems(buildCut(null, fps, planWith({ camera: { ...full, focusShiftMm: -119 } })))).toEqual([])
  })

  it("refuses a take whose camera gives one of the two numbers, once the named camera's other number is put in", () => {
    const given = planWith({ camera: { camera: 'surface', distanceMm: 40 } })
    expect(planProblems(given, rules)).toEqual([])
    const made = buildCut(null, fps, given)
    const near = made.takes.find((t) => t.id === 'near')!
    expect(cutProblems(made)).toEqual([`take near puts the focus at or behind the lens at frame ${near.first}: the distance (40 mm) plus the focus shift (-52 mm) is not above zero`])
  })

  it('refuses a take whose first and last camera are in focus and whose way between them is not', () => {
    const given = planWith({ from: { ...full, distanceMm: 100, focusShiftMm: -90 }, to: { ...full, distanceMm: 1000, focusShiftMm: -900 } })
    expect(planProblems(given, rules)).toEqual([])
    const made = buildCut(null, fps, given)
    const near = made.takes.find((t) => t.id === 'near')!
    const focus = (f: number): number => frameRig(made, f).distanceMm + frameRig(made, f).focusShiftMm
    expect([focus(near.first), focus(near.last)]).toEqual([10, 100])
    const words = cutProblems(made)
    expect(words.length).toBe(1)
    const frame = Number(/^take near puts the focus at or behind the lens at frame (\d+): /.exec(words[0]!)?.[1])
    expect(frame).toBeGreaterThan(near.first)
    expect(frame).toBeLessThan(near.last)
    expect(focus(frame)).toBeLessThanOrEqual(0)
    expect(focus(frame - 1)).toBeGreaterThan(0)
  })

  it('refuses the rig of a still in the same way, with the lens of the camera it is laid over', () => {
    expect(() => poseWith('surface', { ...five, distanceMm: 40 })).toThrow('a rig over the camera surface puts the focus at or behind the lens: distanceMm (40) plus the focus shift (-52) is not above zero')
    expect(() => poseWith('macro', { ...five, focusShiftMm: -200 })).toThrow('a rig over the camera macro puts the focus at or behind the lens: distanceMm (120) plus the focus shift (-200) is not above zero')
    expect(poseWith('surface', { ...five, distanceMm: 53 }).focusMm).toBe(1)
  })
})
