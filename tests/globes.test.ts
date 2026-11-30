import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { config, type GlobesShot } from '../src/config'
import { audioMap, buildCut, cuesOf, cutList, type Plan } from '../src/film/cut'
import { judgedList } from '../src/film/judged'
import { cameraKeys, cutProblems, cutsIn, loopCamera, shotNotes, takeCameras } from '../src/film/moves'
import { openingPlan } from '../src/film/opening'
import { planProblems, SHAKEN_APART_MM, type ShotRules } from '../src/film/shots'
import { makeShake, REST_POSE, shakeMotion } from '../src/shake/table'
import { globesLine, withoutGlobes } from '../tools/lib/frames.mjs'

const rules: ShotRules = { seasons: config.seasons, cameras: Object.keys(config.cameras), beatsPerBar: config.film.beatsPerBar, globeMm: Math.max(config.globe.sphereDiameterMm, config.globe.baseDiameterMm) }
const fps = config.film.fps
const beat = Math.round((60 / config.film.defaultBpm) * fps)
const bar = beat * config.film.beatsPerBar

const row: GlobesShot = {
  id: 'row',
  kind: 'globes',
  bars: 3,
  shows: 'four globes in a row',
  room: 'winter',
  music: 'spring',
  ambience: 'spring',
  takes: [
    { id: 'row-wide', beats: 8, shows: 'the row from the front', from: { camera: 'hero', distanceMm: 1500, aimHeightMm: 60 }, to: { camera: 'hero', distanceMm: 1350, aimHeightMm: 60 }, ease: 'out' },
    { id: 'row-end', beats: 4, shows: 'along the row from its end', camera: { camera: 'hero', distanceMm: 700, yawDeg: 80, aimXMm: -270, aimHeightMm: 60, apertureMm: 6 } },
  ],
  globes: [
    { id: 'one', season: 'winter', xMm: -270, zMm: 0 },
    { id: 'two', season: 'spring', xMm: -90, zMm: 0, shake: { beat: 2, to: 'summer' } },
    { id: 'three', season: 'summer', xMm: 90, zMm: 0, shake: { beat: 7 } },
    { id: 'four', season: 'fall', xMm: 270, zMm: 0 },
  ],
}

const plan: Plan = {
  id: 'test-globes',
  shots: [
    {
      id: 'open',
      kind: 'hold',
      season: 'winter',
      bars: 3,
      takes: [
        { id: 'pull', beats: 8, shows: 'the pull back from the macro camera', from: 'macro', to: 'hero', ease: 'pull' },
        { id: 'wide', beats: 4, shows: 'the whole globe', camera: 'hero' },
      ],
    },
    row,
    { id: 'back', kind: 'hold', season: 'winter', bars: 2, takes: [{ id: 'back-wide', beats: 8, shows: 'the one globe again', camera: 'hero' }] },
    { id: 'shake-1', kind: 'shake', from: 'winter', to: 'spring', bars: 1 },
  ],
}

const cut = buildCut(null, fps, plan)
const withRow = (change: (r: Record<string, unknown>) => void): Plan => {
  const p = JSON.parse(JSON.stringify(plan)) as Plan
  change(p.shots[1] as unknown as Record<string, unknown>)
  return p
}
const problems = (change: (r: Record<string, unknown>) => void): string => planProblems(withRow(change), rules).join('\n')

describe('a globes shot: the words', () => {
  it('reads a plan with a globes shot without a problem, and its cut holds a camera on every frame', () => {
    expect(planProblems(plan, rules)).toEqual([])
    expect(cutProblems(cut)).toEqual([])
    expect(cut.frameCount).toBe(9 * bar)
  })

  it('cuts the shot into takes of its own, in whole beats, as a hold is cut', () => {
    expect(cut.takes.map((t) => [t.id, t.kind, t.first])).toEqual([
      ['pull', 'take', 0],
      ['wide', 'take', 8 * beat],
      ['row-wide', 'globes', 3 * bar],
      ['row-end', 'globes', 3 * bar + 8 * beat],
      ['back-wide', 'take', 6 * bar],
      ['shake-1', 'shake', 8 * bar],
    ])
    expect(cut.takes.map((_, i) => cutsIn(cut, i))).toEqual([false, false, true, true, true, false])
  })

  it('is one take with the camera it gives itself where it is given no takes', () => {
    const one = withRow((r) => {
      delete r.takes
      r.from = { camera: 'hero', distanceMm: 1500 }
      r.to = { camera: 'hero', distanceMm: 1350 }
      r.ease = 'out'
    })
    expect(planProblems(one, rules)).toEqual([])
    const c = buildCut(null, fps, one)
    expect(c.takes.filter((t) => t.shot === 'row').map((t) => [t.id, t.kind, t.beats, t.shows])).toEqual([['row', 'globes', 12, 'four globes in a row']])
    expect(c.globes[0]!.takes).toEqual(['row'])
    expect(problems((r) => (r.camera = 'hero'))).toMatch(/globes shot row gives takes and a camera of its own as well/)
  })

  it('gives every globe its season, its place and a timeline of its own, counted in beats from the first frame of the shot across its takes', () => {
    const g = cut.globes[0]!
    expect(g).toMatchObject({ shot: 'row', first: 3 * bar, last: 6 * bar - 1, room: 'winter', music: 'spring', ambience: 'spring', takes: ['row-wide', 'row-end'] })
    expect(g.globes.map((x) => [x.id, x.season, x.xMm, x.zMm])).toEqual([
      ['one', 'winter', -270, 0],
      ['two', 'spring', -90, 0],
      ['three', 'summer', 90, 0],
      ['four', 'fall', 270, 0],
    ])
    expect(g.globes[0]!.shake).toBeNull()
    const first = 3 * bar + 2 * beat
    expect(g.globes[1]!.shake).toEqual({ to: 'summer', first, liftEnd: first + beat, strokesEnd: first + 3 * beat, landing: first + bar, swap: { first: first + 2 * beat, last: first + 3 * beat - 1 } })
    expect(g.globes[2]!.shake).toMatchObject({ to: 'fall', first: 3 * bar + 7 * beat, landing: 3 * bar + 11 * beat })
    expect(g.globes[2]!.shake!.landing).toBeGreaterThan(cut.takes.find((t) => t.id === 'row-end')!.first)
  })

  it('names the music of every section: its own season, or the one the globes shot names', () => {
    expect(cut.sections.map((s) => [s.season, s.music, s.shot, s.bars])).toEqual([
      ['winter', 'winter', undefined, 3],
      ['globes', 'spring', 'row', 3],
      ['winter', 'winter', undefined, 3],
    ])
    for (const s of buildCut(null).sections) expect(s.music).toBe(s.season)
  })

  it('asks a globes shot for its room as it asks for its music: a season, and the words name the shot', () => {
    expect(problems((r) => delete r.room)).toBe('globes shot row does not name its room, the season whose table, wall and light all its globes stand in: undefined')
    expect(problems((r) => (r.room = 'monsoon'))).toBe('globes shot row does not name its room, the season whose table, wall and light all its globes stand in: monsoon')
    expect(problems((r) => (r.room = ['winter']))).toMatch(/globes shot row does not name its room/)
    for (const season of config.seasons) expect(problems((r) => (r.room = season))).toBe('')
    for (const field of ['lamps', 'even', 'soften']) expect(problems((r) => (r[field] = 'room'))).toBe(`globes shot row has a field that is not a globes shot's: ${field}`)
  })

  it('carries the room in the cut on the globes of the shot and on its section, and on no section of a season', () => {
    expect(cut.globes.map((g) => [g.shot, g.room])).toEqual([['row', 'winter']])
    expect(cut.sections.map((s) => [s.season, s.shot, s.room])).toEqual([
      ['winter', undefined, undefined],
      ['globes', 'row', 'winter'],
      ['winter', undefined, undefined],
    ])
    const fall = buildCut(null, fps, withRow((r) => (r.room = 'fall')))
    expect([fall.globes[0]!.room, fall.sections[1]!.room, fall.globes[0]!.music]).toEqual(['fall', 'fall', 'spring'])
  })

  describe('two globes that move at once stand 240 mm apart', () => {
    type Globe = { id: string; xMm: number; zMm: number; shake?: { beat: number; to?: string } }
    const placed = (change: (g: Globe[]) => void): string => problems((r) => change(r.globes as Globe[]))
    const both = (two: number | null, three: number | null, at: [number, number] = [90, 0]): string =>
      placed((g) => {
        if (two === null) delete g[1]!.shake
        else g[1]!.shake = { beat: two, to: 'summer' }
        if (three === null) delete g[2]!.shake
        else g[2]!.shake = { beat: three }
        g[2]!.xMm = at[0]
        g[2]!.zMm = at[1]
      })
    const words = (a: number, b: number, mm: number): string =>
      `globes shot row: globes two and three move in the same frames, shaken from beat ${a} and from beat ${b} for one bar each and rocking for less than a beat after the landing, and stand ${mm} mm apart from axis to axis, nearer than the 240 mm that two globes moving at once keep`

    it('is 240 mm, a number of the code and not of the config', () => {
      expect(SHAKEN_APART_MM).toBe(240)
      expect(JSON.stringify(config)).not.toContain('"shakenApartMm"')
    })

    it('refuses two that begin on the same beat and stand nearer, in words that name both globes and the distance', () => {
      expect(both(2, 2)).toBe(words(2, 2, 180))
      expect(both(0, 0)).toBe(words(0, 0, 180))
    })

    it('refuses two whose bars overlap by a beat, whichever begins first', () => {
      expect(both(2, 5)).toBe(words(2, 5, 180))
      expect(both(5, 2)).toBe(words(5, 2, 180))
      expect(both(4, 3)).toBe(words(4, 3, 180))
    })

    it('takes two at 240 mm and farther, and refuses 239.9 mm', () => {
      expect(both(2, 2, [150, 0])).toBe('')
      expect(both(2, 2, [149.9, 0])).toBe(words(2, 2, 239.9))
      expect(both(2, 2, [150, 30])).toBe('')
    })

    it('measures from axis to axis in xMm and zMm together', () => {
      expect(both(2, 2, [54, 192])).toBe('')
      expect(both(2, 2, [54, 191])).toBe(words(2, 2, 239.2))
      expect(both(2, 2, [-90, 240])).toBe('')
      expect(both(2, 2, [-90, 239])).toBe(words(2, 2, 239))
    })

    it('does not hold a globe at rest beside a shaken one to it, nor two at rest', () => {
      expect(both(2, null)).toBe('')
      expect(both(null, 6)).toBe('')
      expect(both(null, null)).toBe('')
    })

    it('refuses two whose shakes are exactly one bar apart: the one begins on the frame the other lands on, and the landed globe rocks in it', () => {
      expect(both(2, 6)).toBe(words(2, 6, 180))
      expect(both(6, 2)).toBe(words(6, 2, 180))
      expect(both(0, 4)).toBe(words(0, 4, 180))
      expect(both(4, 8)).toBe(words(4, 8, 180))
    })

    it('takes the nearest pair of beats that shares no frame, a bar and a beat apart, and every pair farther apart', () => {
      expect(both(2, 7)).toBe('')
      expect(both(7, 2)).toBe('')
      expect(both(0, 5)).toBe('')
      expect(both(3, 8)).toBe('')
      expect(both(0, 8)).toBe('')
      expect(both(0, 3)).toBe(words(0, 3, 180))
    })

    it('takes two at 240 mm at any beats', () => {
      for (let a = 0; a <= 8; a++) for (let b = 0; b <= 8; b++) expect([a, b, both(a, b, [150, 0])]).toEqual([a, b, ''])
    })

    const motion = makeShake('globes-spring-summer')
    const open = config.film.shutterDegrees / 360
    const moves = (first: number, f: number): boolean => [0, 0.25, 0.5, 0.75, 1].some((share) => motion.poseAt((f + share * open - first) / beat) !== REST_POSE)

    it('counts a globe as moving where the motion itself moves it: from its first frame, over the landing frame, until the settle has ended', () => {
      const first = 2 * beat
      const landing = first + bar
      expect(motion.poseAt((landing - first) / beat)).toBe(REST_POSE)
      expect(moves(first, first - 1)).toBe(false)
      expect(moves(first, first)).toBe(true)
      expect(moves(first, landing - 1)).toBe(true)
      expect(moves(first, landing)).toBe(true)
      const settled = Array.from({ length: 2 * beat }, (_, k) => landing + k).find((f) => !moves(first, f))!
      expect(settled - landing).toBe(Math.ceil((shakeMotion('globes-spring-summer').endBeat - config.film.beatsPerBar) * beat - 1e-9))
      expect(settled - landing).toBeGreaterThan(0)
      expect(settled - landing).toBeLessThan(beat)
      for (let f = settled; f < landing + 2 * bar; f++) expect(moves(first, f)).toBe(false)
    })

    it('holds two to it exactly where both move in one frame of the cut: the beats differ by one bar or less', () => {
      const frames = (a: number, b: number): boolean => {
        const made = buildCut(
          null,
          fps,
          withRow((r) => {
            const g = r.globes as Globe[]
            g[1]!.shake = { beat: a, to: 'summer' }
            g[2]!.shake = { beat: b }
            g[1]!.xMm = -120
            g[2]!.xMm = 120
          }),
        )
        const shot = made.globes[0]!
        const [two, three] = [shot.globes[1]!.shake!, shot.globes[2]!.shake!]
        const span = made.spans.find((s) => s.shot.id === 'row')!
        for (let f = span.first; f <= span.last; f++) if (moves(two.first, f) && moves(three.first, f)) return true
        return false
      }
      let shared = 0
      for (let a = 0; a <= 8; a++) {
        for (let b = 0; b <= 8; b++) {
          const share = frames(a, b)
          expect([a, b, share]).toEqual([a, b, Math.abs(a - b) <= config.film.beatsPerBar])
          expect([a, b, both(a, b) === '']).toEqual([a, b, !share])
          if (share) shared++
        }
      }
      expect(shared).toBe(61)
    })

    it('is right only while a globe settles in less than one beat: the settle of the motion itself is asked, and a longer one turns this red', () => {
      for (const name of ['globes-spring-summer', 'globes-winter-spring', 'shake-1', 'loop']) {
        const m = shakeMotion(name)
        expect([name, m.parts.landing]).toEqual([name, config.film.beatsPerBar])
        expect(m.endBeat - m.parts.landing, name).toBeGreaterThan(0)
        expect(m.endBeat - m.parts.landing, name).toBeLessThan(1)
      }
    })

    it('names every pair that is too near, and a pair only once', () => {
      const three = placed((g) => {
        g[0]!.shake = { beat: 1 }
        g[1]!.shake = { beat: 2 }
        g[2]!.shake = { beat: 3 }
      })
      expect(three.split('\n')).toEqual([
        'globes shot row: globes one and two move in the same frames, shaken from beat 1 and from beat 2 for one bar each and rocking for less than a beat after the landing, and stand 180 mm apart from axis to axis, nearer than the 240 mm that two globes moving at once keep',
        'globes shot row: globes two and three move in the same frames, shaken from beat 2 and from beat 3 for one bar each and rocking for less than a beat after the landing, and stand 180 mm apart from axis to axis, nearer than the 240 mm that two globes moving at once keep',
      ])
    })

    it('says of two that stand inside one another only that, and never names a distance that is the limit', () => {
      expect(both(2, 2, [10, 0])).toBe('globes shot row: globes two and three stand 100 mm apart, nearer than the 120 mm one globe is wide')
      expect(both(2, 2, [149.99996, 0])).toBe(words(2, 2, 239.99996))
      expect(both(null, null, [29.99996, 0])).toBe('globes shot row: globes two and three stand 119.99996 mm apart, nearer than the 120 mm one globe is wide')
    })

    it('holds the example of the form, which stands at the limit: a millimetre nearer is refused', () => {
      const text = fs.readFileSync(path.resolve(__dirname, '..', 'cut', 'FORM.md'), 'utf8')
      const part = text.slice(text.indexOf('## A `globes` shot'))
      const shot = JSON.parse(part.slice(part.indexOf('```json') + 7, part.indexOf('```', part.indexOf('```json') + 7))) as GlobesShot
      const made = (change: (g: Globe[]) => void = () => {}): Plan => {
        const p = JSON.parse(JSON.stringify({ ...plan, id: 'form', shots: [plan.shots[0], shot, ...plan.shots.slice(2)] })) as Plan
        change((p.shots[1] as GlobesShot).globes as Globe[])
        return p
      }
      expect(planProblems(made(), rules)).toEqual([])
      expect(cutProblems(buildCut(null, fps, made()))).toEqual([])
      expect(shot.room).toBe('winter')
      const shaken = shot.globes.filter((g) => g.shake)
      expect(shaken.map((g) => [g.id, g.shake!.beat])).toEqual([
        ['two', 4],
        ['three', 6],
      ])
      expect(shot.globes.map((g) => [g.xMm, g.zMm])).toEqual([
        [-341, 550],
        [-101, 550],
        [139, 550],
        [379, 550],
      ])
      expect(planProblems(made((g) => (g[2]!.xMm = 138)), rules)).toEqual([
        'globes shot four: globes two and three move in the same frames, shaken from beat 4 and from beat 6 for one bar each and rocking for less than a beat after the landing, and stand 239 mm apart from axis to axis, nearer than the 240 mm that two globes moving at once keep',
      ])
    })
  })

  it('says what is wrong with the words of a globes shot', () => {
    expect(problems((r) => delete r.music)).toMatch(/globes shot row does not name its music, the season whose track plays under it: undefined/)
    expect(problems((r) => (r.music = 'monsoon'))).toMatch(/does not name its music/)
    expect(problems((r) => (r.ambience = 'rain'))).toMatch(/globes shot row names an ambience that is not a season's: rain/)
    expect(problems((r) => (r.musik = 'spring'))).toMatch(/globes shot row has a field that is not a globes shot's: musik/)
    expect(problems((r) => ((r.takes as { beats: number }[])[1]!.beats = 3))).toMatch(/the takes of row add up to 11 beats, not to its 3 bars \(12 beats\)/)
    expect(problems((r) => (r.globes = [(r.globes as unknown[])[0]]))).toMatch(/globes shot row holds fewer than two globes/)
    expect(problems((r) => ((r.globes as { xMm: number }[])[1]!.xMm = -200))).toMatch(/globes one and two stand 70 mm apart, nearer than the 120 mm one globe is wide/)
    expect(problems((r) => ((r.globes as { shake?: { beat: number } }[])[1]!.shake = { beat: 9 }))).toMatch(/globe two: its shake begins on beat 9 and is one bar long, so it does not land inside the 3 bars of the shot/)
    expect(problems((r) => ((r.globes as { season: string }[])[3]!.season = 'monsoon'))).toMatch(/globe four names a season that does not exist: monsoon/)
    expect(problems((r) => ((r.globes as { id: string }[])[3]!.id = 'one'))).toMatch(/globe one is there twice/)
    expect(problems((r) => delete r.shows)).toMatch(/globes shot row does not say what it shows/)
  })
})

describe('a globes shot: the cut list', () => {
  const list = cutList(cut, cameraKeys(cut), loopCamera(), takeCameras(cut)) as {
    version: number
    shots: { id: string; kind: string; room?: string }[]
    globes: { shot: string; room: string; music: string; ambience: string | null; takes: string[]; globes: { id: string }[] }[]
    takes: { id: string; shot: string; kind: string; cut: boolean; cameras?: { from: { distanceMm: number; aimXMm: number } }; keys: { frame: number; take?: string }[] }[]
    cuts: { frame: number; from: string; to: string }[]
    sections: { season: string; music: string; shot?: string; room?: string }[]
    cues: { cue: string; frame: number; globe?: string }[]
    notes: string[]
  }

  it('names the room in the cut list on the shot, on its section and on its globes, and the film of today holds the word nowhere', () => {
    expect(list.shots.map((s) => [s.id, s.kind, s.room])).toEqual([
      ['open', 'hold', undefined],
      ['row', 'globes', 'winter'],
      ['back', 'hold', undefined],
      ['shake-1', 'shake', undefined],
    ])
    expect(list.sections.map((s) => [s.season, s.shot, s.room])).toEqual([
      ['winter', undefined, undefined],
      ['globes', 'row', 'winter'],
      ['winter', undefined, undefined],
    ])
    expect(list.globes.map((g) => [g.shot, g.room])).toEqual([['row', 'winter']])
    expect(JSON.stringify(list)).toContain('"room":"winter"')
    const today = buildCut(audioMap)
    const ofToday = cutList(today, cameraKeys(today), loopCamera(), takeCameras(today))
    expect(JSON.stringify(ofToday)).not.toContain('"room"')
    expect(`${JSON.stringify(ofToday, null, 2)}\n`).toBe(fs.readFileSync(path.resolve(__dirname, '..', 'cut', 'CUTLIST.json'), 'utf8'))
  })

  it('holds the globes, the takes of the shot with their cameras in full, and the cuts onto and out of it', () => {
    expect(list.version).toBe(2)
    expect(list.globes.map((g) => [g.shot, g.music, g.ambience, g.takes, g.globes.length])).toEqual([['row', 'spring', 'spring', ['row-wide', 'row-end'], 4]])
    const end = list.takes.find((t) => t.id === 'row-end')!
    expect(end).toMatchObject({ shot: 'row', kind: 'globes', cut: true })
    expect(end.cameras!.from).toMatchObject({ distanceMm: 700, aimXMm: -270 })
    expect(end.keys.every((k) => k.take === 'row-end')).toBe(true)
    expect(list.cuts.map((c) => [c.frame, c.from, c.to])).toEqual([
      [3 * bar, 'wide', 'row-wide'],
      [3 * bar + 8 * beat, 'row-wide', 'row-end'],
      [6 * bar, 'row-end', 'back-wide'],
    ])
    expect(list.sections.map((s) => s.music)).toEqual(['winter', 'spring', 'winter'])
  })

  it("gives the cues of a globe's own shake the globe's id, in the order of their frames, and none to the film's own", () => {
    const own = list.cues.filter((c) => c.globe)
    const first = 3 * bar + 2 * beat
    expect(own.filter((c) => c.globe === 'two').map((c) => [c.cue, c.frame])).toEqual([
      ['lift', first],
      ['shake-summer', first],
      ['land-summer', first + bar],
      ['glass-clink', first + bar],
    ])
    expect(own.filter((c) => c.globe === 'three').map((c) => c.cue)).toEqual(['lift', 'shake-fall', 'land-fall', 'glass-clink'])
    for (let i = 1; i < list.cues.length; i++) expect(list.cues[i]!.frame).toBeGreaterThanOrEqual(list.cues[i - 1]!.frame)
    expect(list.cues.filter((c) => !c.globe).map((c) => c.cue)).toEqual(['music-box', 'lift', 'shake-spring'])
  })

  it('leaves out the cues of a landing on the frame after the last one, and says so', () => {
    const { cues, left } = cuesOf(cut)
    for (const c of cues) expect(c.frame).toBeLessThan(cut.frameCount)
    expect(left.map((c) => [c.cue, c.frame])).toEqual([
      ['land-spring', cut.frameCount],
      ['glass-clink', cut.frameCount],
    ])
    expect(list.notes.join('\n')).toMatch(/the film ends on a landing, so land-spring, glass-clink at frame \d+ would begin on the frame after the last one and are not in the cues/)
    expect(cuesOf(buildCut(null)).left).toEqual([])
  })

  it('holds no music-box cue at the end of the film, and the one at frame 0', () => {
    for (const c of [cut, buildCut(null)]) {
      const box = cuesOf(c).cues.filter((q) => q.cue === 'music-box')
      expect(box.map((q) => q.frame)).toEqual([0])
    }
  })
})

describe('a globes shot: the ambience', () => {
  const at = (frame: number) => Math.round((frame / fps) * 1e4) / 1e4
  const beatSec = beat / fps

  it('ends the bed before the shot on its first frame and begins its own there, each with a fade of one beat', () => {
    expect(cuesOf(cut).ambience).toEqual([
      { cue: 'amb-winter', from: 0, to: at(3 * bar), fadeIn: 0, fadeOut: beatSec },
      { cue: 'amb-spring', from: at(3 * bar), to: at(6 * bar), fadeIn: beatSec, fadeOut: beatSec },
      { cue: 'amb-winter', from: at(6 * bar), to: at(9 * bar), fadeIn: beatSec, fadeOut: bar / fps },
      { cue: 'amb-spring', from: at(8 * bar), to: at(9 * bar), fadeIn: bar / fps, fadeOut: 0 },
    ])
  })

  it('holds no ambience for a shot that names none', () => {
    const none = buildCut(null, fps, withRow((r) => delete r.ambience))
    expect(none.globes[0]!.ambience).toBeNull()
    expect(cuesOf(none).ambience.map((b) => [b.cue, b.from, b.to])).toEqual([
      ['amb-winter', 0, at(3 * bar)],
      ['amb-winter', at(6 * bar), at(9 * bar)],
      ['amb-spring', at(8 * bar), at(9 * bar)],
    ])
  })

  it('lets the bed of a shot run on through a shake that lands in its season', () => {
    const p = withRow(() => undefined)
    p.shots.splice(2, 1)
    expect(planProblems(p, rules)).toEqual([])
    const c = buildCut(null, fps, p)
    expect(cutProblems(c)).toEqual([])
    expect(c.sections.map((s) => [s.season, s.music, s.bars])).toEqual([
      ['winter', 'winter', 3],
      ['globes', 'spring', 4],
    ])
    const wrong = withRow(() => undefined)
    wrong.shots.splice(2, 1)
    ;(wrong.shots[2] as { from: string }).from = 'fall'
    expect(planProblems(wrong, rules).join('\n')).toMatch(/shake shake-1 starts from fall where the film is in winter: a globes shot does not change the season of the one globe/)
    expect(cuesOf(c).ambience).toEqual([
      { cue: 'amb-winter', from: 0, to: at(3 * bar), fadeIn: 0, fadeOut: beatSec },
      { cue: 'amb-spring', from: at(3 * bar), to: at(7 * bar), fadeIn: beatSec, fadeOut: 0 },
    ])
  })

  it('lays no bed that would live only in the bar of a shake before a shot of another ambience', () => {
    const p: Plan = { id: 'shake-then-globes', shots: [plan.shots[0]!, { id: 'shake-0', kind: 'shake', from: 'winter', to: 'spring', bars: 1 }, { ...row, ambience: 'fall' }, { id: 'after', kind: 'hold', season: 'spring', bars: 1 }] }
    expect(planProblems(p, rules)).toEqual([])
    const c = buildCut(null, fps, p)
    expect(cuesOf(c).ambience.map((b) => [b.cue, b.from, b.to, b.fadeIn, b.fadeOut])).toEqual([
      ['amb-winter', 0, at(4 * bar), 0, bar / fps],
      ['amb-fall', at(4 * bar), at(7 * bar), beatSec, beatSec],
      ['amb-spring', at(7 * bar), at(8 * bar), beatSec, 0],
    ])
  })

  it('lets the bed run on through a shot that names the ambience that is playing', () => {
    const same = buildCut(null, fps, withRow((r) => (r.ambience = 'winter')))
    expect(cuesOf(same).ambience.map((b) => [b.cue, b.from, b.to, b.fadeIn, b.fadeOut])).toEqual([
      ['amb-winter', 0, at(9 * bar), 0, bar / fps],
      ['amb-spring', at(8 * bar), at(9 * bar), bar / fps, 0],
    ])
  })
})

describe('a globes shot: what cannot be drawn yet', () => {
  it('judges no frame inside a globes shot and none past the last frame, and one frame in the middle of every take of a hold', () => {
    const list = judgedList(cut, openingPlan(fps))
    const film = list.filter((e) => e.kind === 'film')
    for (const e of film) {
      expect(e.frame! < cut.frameCount, e.id).toBe(true)
      expect(e.frame! >= 3 * bar && e.frame! < 6 * bar, e.id).toBe(false)
    }
    const ids = film.map((e) => e.id)
    expect(ids).toEqual(['film-first', 'film-hook', 'film-reveal', 'film-take-pull', 'film-take-wide', 'film-take-back-wide', 'film-shake-1-swap', 'film-last'])
    expect(film.find((e) => e.id === 'film-take-wide')!.frame).toBe(Math.floor((8 * beat + 3 * bar - 1) / 2))
    expect(new Set(list.map((e) => e.id)).size).toBe(list.length)
  })

  it('judges the film of today as before: the middle of every hold, three frames of every shake', () => {
    const today = buildCut(null)
    const ids = judgedList(today, openingPlan(fps)).filter((e) => e.kind === 'film').map((e) => e.id)
    const want = ['film-first', 'film-hook', 'film-reveal']
    for (const s of today.spans) want.push(...(s.shot.kind === 'hold' ? [`film-hold-${s.shot.id}`] : [`film-${s.shot.id}-swap`, `film-${s.shot.id}-landing`, `film-${s.shot.id}-landed`]))
    expect(ids).toEqual([...want, 'film-last'])
  })

  it('writes the shot into the notes of the shots in words', () => {
    const note = shotNotes(cut).find((n) => n.shot === 'row')!
    expect(note.role).toBe('globes')
    expect(note.move).toMatch(/^Several globes in one picture\. Cut into 2 takes/)
    expect(note.keys.map((k) => k.what)).toEqual(['take row-wide: first frame', 'take row-wide: last frame', 'take row-end: first frame', 'take row-end: last frame'])
  })

  it('gives the film tool the frames without those of a globes shot, and the words that say so', () => {
    const shots = cut.spans.map((s) => ({ id: s.shot.id, kind: s.shot.kind, first: s.first, last: s.last }))
    const whole = withoutGlobes(shots, shots)
    expect(whole.left).toEqual(['row'])
    expect(whole.spans.map((s: { id: string }) => s.id)).toEqual(['open', 'back', 'shake-1'])
    const range = withoutGlobes([{ id: 'range', first: bar, last: 7 * bar }], shots)
    expect(range.spans).toEqual([
      { id: 'range', first: bar, last: 3 * bar - 1 },
      { id: 'range', first: 6 * bar, last: 7 * bar },
    ])
    expect(withoutGlobes([shots[1]], shots)).toEqual({ spans: [], left: ['row'] })
    expect(withoutGlobes(shots.slice(0, 1), shots)).toEqual({ spans: [shots[0]], left: [] })
    expect(globesLine(['row'])).toBe('the shot row holds several globes in one picture, and a picture of several globes cannot be drawn yet: its frames are left out and the film that is joined is not the whole film')
  })
})
