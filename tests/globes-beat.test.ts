import { describe, expect, it } from 'vitest'
import { config } from '../src/config'
import { buildCut, type Plan } from '../src/film/cut'
import { cutProblems } from '../src/film/moves'
import { planProblems, SHAKEN_APART_MM, type ShotRules } from '../src/film/shots'

type Any = Record<string, any>
const fps = config.film.fps
const beats = config.film.beatsPerBar
const rules: ShotRules = { seasons: config.seasons, cameras: Object.keys(config.cameras), beatsPerBar: beats, globeMm: Math.max(config.globe.sphereDiameterMm, config.globe.baseDiameterMm) }
const NEARLY = 4 + 5e-10

const open = {
  id: 'open',
  kind: 'hold',
  season: 'winter',
  bars: 2,
  takes: [
    { id: 'pull', beats: 6, shows: 'the pull back from the macro camera', from: 'macro', to: 'hero', ease: 'pull' },
    { id: 'wide', beats: 2, shows: 'the whole globe', camera: 'hero' },
  ],
}
/** A hold, then two globes `apart` mm from axis to axis: the first shaken from beat 0, the second from `beat`. */
const plan = (bars: number, beat: unknown, apart = SHAKEN_APART_MM, over: Any = {}): Plan =>
  ({
    id: 'test-globes-beat',
    shots: [
      open,
      {
        id: 'pair',
        kind: 'globes',
        bars,
        shows: 'two globes, one shaken after the other',
        room: 'winter',
        music: 'winter',
        camera: { fovDeg: 16, distanceMm: 1500, yawDeg: 0, pitchDeg: 8, aimHeightMm: 70, aimXMm: 0, aimZMm: 300, apertureMm: 2, focusShiftMm: 0 },
        globes: [
          { id: 'first', season: 'winter', xMm: -apart / 2, zMm: 300, shake: { beat: 0 } },
          { id: 'second', season: 'spring', xMm: apart / 2, zMm: 300, shake: { beat } },
        ],
        ...over,
      },
    ],
  }) as unknown as Plan
const said = (p: Plan): string[] => planProblems(p, rules)
const refused = (value: string): string[] => [`globes shot pair: globe second: its shake does not begin on a whole beat of the shot, 0 or later: ${value}`]
/** The cut of a plan that nothing has read first. */
const unread = (p: Plan) => buildCut(null, fps, p).globes[0]!.globes.map((g) => g.shake!)

describe("a shake's beat in a globes shot is a whole number as it is written", () => {
  it('refuses 4 plus 5e-10 inside a shot, with the shot, the globe and the number: unread, the cut would lift that globe on the frame the other lands on, where the two move at once', () => {
    expect(String(NEARLY)).toBe('4.0000000005')
    expect(said(plan(3, NEARLY))).toEqual(refused('4.0000000005'))
    expect(said(plan(3, NEARLY, 200))).toEqual(refused('4.0000000005'))
    const [first, second] = unread(plan(3, NEARLY, 200))
    expect(second!.first).toBe(first!.landing)
    const whole = said(plan(3, 4, 200))
    expect(whole).toHaveLength(1)
    expect(whole[0]).toMatch(/^globes shot pair: globes first and second move in the same frames, shaken from beat 0 and from beat 4 .* and stand 200 mm apart from axis to axis, nearer than the 240 mm that two globes moving at once keep$/)
    expect(said(plan(3, 4))).toEqual([])
    expect(cutProblems(buildCut(null, fps, plan(3, 4)))).toEqual([])
    expect(unread(plan(3, 4)).map((s) => [s.first, s.landing])).toEqual(unread(plan(3, NEARLY)).map((s) => [s.first, s.landing]))
  })

  it("refuses 4 plus 5e-10 at the shot's last beat, where the shake's bar would end past the film: unread, the cut would give its landing no frame", () => {
    expect(said(plan(2, NEARLY))).toEqual(refused('4.0000000005'))
    const [, second] = unread(plan(2, NEARLY))
    expect(second!.landing).toBeNaN()
    expect(said(plan(2, 4))).toEqual([])
    const cut = buildCut(null, fps, plan(2, 4))
    expect(cutProblems(cut)).toEqual([])
    expect(cut.globes[0]!.globes[1]!.shake!.landing).toBe(cut.globes[0]!.last + 1)
    expect(cut.frameCount).toBe(cut.globes[0]!.last + 1)
  })

  it('refuses every beat that is not whole or is under 0 and names what it was given, and takes a whole beat written with a point', () => {
    for (const [beat, value] of [[4 - 5e-10, '3.9999999995'], [1e-10, '1e-10'], [4.5, '4.5'], [-1, '-1'], ['4', '4'], [null, 'null'], [NaN, 'NaN'], [Infinity, 'Infinity']] as const) expect(said(plan(3, beat)), value).toEqual(refused(value))
    expect(said(plan(3, 0, SHAKEN_APART_MM, { globes: [{ id: 'first', season: 'winter', xMm: -120, zMm: 300 }, { id: 'second', season: 'spring', xMm: 120, zMm: 300, shake: 4 }] }))).toEqual(refused('4'))
    expect(said(plan(3, 4.0))).toEqual([])
    expect(said(plan(3, 8))).toEqual([])
    expect(said(plan(3, 9))).toEqual(['globes shot pair: globe second: its shake begins on beat 9 and is one bar long, so it does not land inside the 3 bars of the shot'])
  })

  it('reads bars and the beats of a take by the same whole number: 2 plus 5e-10 bars and a take of 4 plus 5e-10 beats are refused', () => {
    expect(said(plan(2 + 5e-10, 0))).toEqual(['shot pair is not a whole number of bars, one or more: 2.0000000005'])
    const takes = (a: number, b: number): Any => ({ takes: [{ id: 'one', beats: a, shows: 'the two', camera: 'hero' }, { id: 'other', beats: b, shows: 'the two, nearer', camera: 'macro' }] })
    const taken = (a: number, b: number): Plan => {
      const p = plan(2, 4, SHAKEN_APART_MM, takes(a, b))
      delete (p.shots[1] as Any).camera
      return p
    }
    expect(said(taken(4, 4))).toEqual([])
    expect(said(taken(NEARLY, 4))).toEqual(['take one is not a whole number of beats, one or more: 4.0000000005'])
    expect(said(taken(NEARLY, 4 - 5e-10))).toEqual(['take one is not a whole number of beats, one or more: 4.0000000005', 'take other is not a whole number of beats, one or more: 3.9999999995'])
  })
})
