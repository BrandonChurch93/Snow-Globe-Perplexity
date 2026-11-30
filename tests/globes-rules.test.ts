import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { JOINS, SHAKEN_APART_MM, drawnWith, shotLayout, shotRules } from '../tools/lib/globes-shot.mjs'
import { loadConfig, readJson, rel } from '../tools/lib/paths.mjs'

const cfg = loadConfig()
const BAR = cfg.film.beatsPerBar as number
const CAMERA = { fovDeg: 16, distanceMm: 2280, yawDeg: 0, pitchDeg: 4.5, aimHeightMm: 100, aimXMm: 19, aimZMm: 550, apertureMm: 3, focusShiftMm: 0 }
const MOVE = { from: CAMERA, to: { ...CAMERA, yawDeg: 9, aimXMm: 156 }, ease: 'linear' }
const IDS = ['one', 'two', 'three', 'four']

type Beat = number | null
const row = (gapMm: number, beats: Beat[]) => beats.map((beat, k) => ({ id: IDS[k], season: cfg.seasons[k], xMm: -341 + k * gapMm, zMm: 550, ...(beat === null ? {} : { shake: { beat } }) }))
const locked = (over: Record<string, unknown> = {}) => ({ id: 'row', kind: 'globes', bars: 2, music: 'winter', room: 'winter', camera: CAMERA, globes: row(240, [null, null, null, null]), ...over })
const moving = (over: Record<string, unknown> = {}) => ({ id: 'row', kind: 'globes', bars: 2, music: 'winter', room: 'winter', ...MOVE, globes: row(240, [null, null, null, null]), ...over })
const without = (shot: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(shot).filter(([k]) => k !== key))

const pair = (mm: number, a: Beat, b: Beat, zMm = 0) => [
  { id: 'one', at: [0, 0], shake: a === null ? null : { first: a, landing: a + BAR } },
  { id: 'two', at: [mm, zMm], shake: b === null ? null : { first: b, landing: b + BAR } },
]
const rules = (over: Record<string, unknown> = {}) => shotRules({ id: 'row', room: 'winter', moves: false, globes: pair(240, null, null), ...over })

describe('the rules of a globes shot', () => {
  it('refuses a shot without a room, and a room that is no season', () => {
    expect(() => rules({ room: undefined })).toThrow(/^row: a globes shot names its room, .* and this one names none$/)
    expect(() => rules({ room: 'autumn' })).toThrow(/this one names autumn$/)
    expect(() => rules({ room: 'own' })).toThrow(/this one names own$/)
    for (const season of cfg.seasons) expect(rules({ room: season }).room).toBe(season)
  })

  it("gives every globe the room's lamps where a take moves, and its own where none does", () => {
    expect(rules({ moves: true }).lamps).toBe('room')
    expect(rules({ moves: false }).lamps).toBe('own')
  })

  it('takes the wider joins and one wide light where a globe is shaken', () => {
    expect(JOINS).toEqual({ atRest: 0.25, shaken: 0.6 })
    expect(rules()).toEqual({ room: 'winter', lamps: 'own', softness: 0.25, soften: 1, even: 'no' })
    expect(rules({ globes: pair(240, 0, null) })).toEqual({ room: 'winter', lamps: 'own', softness: 0.6, soften: 1, even: 'yes' })
    expect(rules({ moves: true, globes: pair(240, null, 4) })).toEqual({ room: 'winter', lamps: 'room', softness: 0.6, soften: 1, even: 'yes' })
  })

  it('softens a globe far out of focus in every shot', () => {
    for (const moves of [false, true]) for (const beat of [null, 0]) expect(rules({ moves, globes: pair(240, beat, beat) }).soften).toBe(1)
  })

  it('refuses two globes that move in the same frames and stand nearer than 240 mm, and names both and the distance', () => {
    expect(SHAKEN_APART_MM).toBe(240)
    expect(() => rules({ globes: pair(239.9, 0, 0) })).toThrow('row: globes one and two move in the same frames and stand 239.9 mm apart from axis to axis, nearer than the 240 mm that two globes moving at once keep')
    expect(() => rules({ globes: pair(200, 0, 0) })).toThrow(/stand 200 mm apart/)
    expect(() => rules({ globes: pair(239.99996, 0, 0) })).toThrow(/stand 239\.99996 mm apart/)
    expect(rules({ globes: pair(240, 0, 0) }).softness).toBe(0.6)
    expect(rules({ globes: pair(240.1, 0, 0) }).softness).toBe(0.6)
  })

  it('measures the distance across and into the depth together', () => {
    expect(rules({ globes: pair(144, 0, 0, 192) }).even).toBe('yes')
    expect(() => rules({ globes: pair(143, 0, 0, 192) })).toThrow(/stand 239\.4 mm apart/)
  })

  it('counts two globes as moving at once where the shake of the one begins on or before the landing of the other, in whose frame the landed globe rocks on', () => {
    for (const second of [1, 2, 3, BAR]) expect(() => rules({ globes: pair(200, 0, second) })).toThrow(/move in the same frames/)
    expect(() => rules({ globes: pair(200, 3, 0) })).toThrow(/move in the same frames/)
    expect(() => rules({ globes: pair(200, BAR, 0) })).toThrow(/move in the same frames/)
    expect(rules({ globes: pair(200, 0, BAR + 1) }).softness).toBe(0.6)
    expect(rules({ globes: pair(200, BAR + 1, 0) }).softness).toBe(0.6)
    const frames = [
      { id: 'one', at: [0, 0], shake: { first: 4032, landing: 4176 } },
      { id: 'two', at: [200, 0], shake: { first: 4175, landing: 4319 } },
    ]
    expect(() => rules({ globes: frames })).toThrow(/move in the same frames/)
    frames[1]!.shake = { first: 4176, landing: 4320 }
    expect(() => rules({ globes: frames })).toThrow(/move in the same frames/)
    frames[1]!.shake = { first: 4212, landing: 4356 }
    expect(rules({ globes: frames }).even).toBe('yes')
  })

  it('holds a globe at rest, and two at rest, to no such distance', () => {
    expect(rules({ globes: pair(200, 0, null) }).softness).toBe(0.6)
    expect(rules({ globes: pair(200, null, null) }).softness).toBe(0.25)
  })

  it('names the first pair that stands too near among several', () => {
    const globes = [0, 240, 440, 680].map((x, k) => ({ id: IDS[k], at: [x, 0], shake: { first: 0, landing: BAR } }))
    expect(() => rules({ globes })).toThrow(/globes two and three .* stand 200 mm apart/)
  })
})

describe('a globes shot read from the form', () => {
  it('is drawn by its rules: a locked shot at rest', () => {
    const { layout, moves } = shotLayout(locked(), '')
    expect(moves).toBe(false)
    expect(layout).toMatchObject({ id: 'row', room: 'winter', lamps: 'own', softness: 0.25, soften: 1, even: 'no' })
    expect(drawnWith({}, layout)).toEqual({ softness: 0.25, soften: 1, even: false, room: 'winter', lamps: 'own' })
  })

  it("is drawn by its rules: a shot that moves takes the room's lamps", () => {
    const { layout, moves } = shotLayout(moving({ room: 'fall' }), '')
    expect(moves).toBe(true)
    expect(drawnWith({}, layout)).toEqual({ softness: 0.25, soften: 1, even: false, room: 'fall', lamps: 'room' })
  })

  it('is drawn by its rules: one take of several that moves is enough', () => {
    const takes = [
      { id: 'a', beats: 4, camera: CAMERA },
      { id: 'b', beats: 4, ...MOVE },
    ]
    expect(drawnWith({}, shotLayout(without(locked({ takes }), 'camera'), '').layout).lamps).toBe('room')
    const still = takes.map((t) => ({ id: t.id, beats: t.beats, camera: CAMERA }))
    expect(drawnWith({}, shotLayout(without(locked({ takes: still }), 'camera'), '').layout).lamps).toBe('own')
  })

  it('is drawn by its rules: a shaken globe', () => {
    const { layout } = shotLayout(locked({ globes: row(240, [null, 4, null, null]) }), '')
    expect(drawnWith({}, layout)).toEqual({ softness: 0.6, soften: 1, even: true, room: 'winter', lamps: 'own' })
    const all = shotLayout(moving({ globes: row(240, [0, 0, 0, 0]) }), '').layout
    expect(drawnWith({}, all)).toEqual({ softness: 0.6, soften: 1, even: true, room: 'winter', lamps: 'room' })
  })

  it('is refused without a room', () => {
    expect(() => shotLayout(without(locked(), 'room'), '')).toThrow(/^row: a globes shot names its room/)
    expect(() => shotLayout(locked({ room: 'night' }), '')).toThrow(/this one names night$/)
  })

  it('is refused where it carries a field for what follows from it', () => {
    for (const [field, value] of [['lamps', 'room'], ['softness', 0.6], ['soften', 1], ['even', 'yes']] as const)
      expect(() => shotLayout(locked({ [field]: value }), '')).toThrow(`row: a globes shot has no field ${field}: the lamps, the wide light, the joins and the softening follow from the shot`)
  })

  it('is refused where globes that move at once stand nearer than 240 mm', () => {
    expect(() => shotLayout(locked({ globes: row(200, [0, 0, 0, 0]) }), '')).toThrow(/globes one and two move in the same frames and stand 200 mm apart/)
    expect(() => shotLayout(locked({ globes: row(239, [null, 2, 4, null]) }), '')).toThrow(/globes two and three .* stand 239 mm apart/)
    expect(() => shotLayout(locked({ globes: row(200, [0, 4, 0, 4]) }), '')).toThrow(/globes one and two move in the same frames and stand 200 mm apart/)
    expect(shotLayout(locked({ bars: 3, globes: row(200, [0, 5, 0, 5]) }), '').layout.softness).toBe(0.6)
    expect(shotLayout(locked({ globes: row(200, [null, 0, null, 1]) }), '').layout.softness).toBe(0.6)
    expect(shotLayout(locked({ globes: row(240, [0, 0, 0, 0]) }), '').layout.softness).toBe(0.6)
  })
})

describe('the switches of the command line', () => {
  const shaken = shotLayout(moving({ globes: row(240, [0, 0, 0, 0]) }), '').layout

  it('go before the rules, each by itself, for a trial', () => {
    expect(drawnWith({}, shaken)).toEqual({ softness: 0.6, soften: 1, even: true, room: 'winter', lamps: 'room' })
    expect(drawnWith({ soft: '0.3' }, shaken)).toEqual({ softness: 0.3, soften: 1, even: true, room: 'winter', lamps: 'room' })
    expect(drawnWith({ soften: '0' }, shaken)).toEqual({ softness: 0.6, soften: 0, even: true, room: 'winter', lamps: 'room' })
    expect(drawnWith({ even: 'no' }, shaken)).toEqual({ softness: 0.6, soften: 1, even: false, room: 'winter', lamps: 'room' })
    expect(drawnWith({ lamps: 'own' }, shaken)).toEqual({ softness: 0.6, soften: 1, even: true, room: 'winter', lamps: 'own' })
    expect(drawnWith({ room: 'summer' }, shaken)).toEqual({ softness: 0.6, soften: 1, even: true, room: 'summer', lamps: 'room' })
    expect(drawnWith({ room: 'own' }, shaken)).toEqual({ softness: 0.6, soften: 1, even: true, room: null, lamps: 'own' })
  })

  it('leave a layout drawn as it was: it is no shot and has no rules', () => {
    const globes = [{ season: 'winter', at: [0, 0] }, { season: 'spring', at: [240, 0] }]
    expect(drawnWith({}, { globes })).toEqual({ softness: 0.25, soften: 0, even: false, room: null, lamps: 'own' })
    expect(drawnWith({}, { globes: [{ season: 'winter', at: [0, 0], take: { from: 'winter', to: 'spring', holdSeconds: 1 } }, globes[1]] }).even).toBe(true)
    expect(drawnWith({}, { globes, room: 'fall', lamps: 'room', softness: 0.4, soften: 1, even: 'yes' })).toEqual({ softness: 0.4, soften: 1, even: true, room: 'fall', lamps: 'room' })
    expect(drawnWith({ soften: '1', room: 'winter' }, { globes })).toEqual({ softness: 0.25, soften: 1, even: false, room: 'winter', lamps: 'own' })
    for (const file of fs.readdirSync(rel('cut', 'globes')).filter((f) => f.endsWith('.json'))) {
      const layout = readJson(rel('cut', 'globes', file))
      if (Array.isArray(layout.shots)) continue
      const d = drawnWith({}, layout)
      expect(d.softness, file).toBe(layout.softness ?? 0.25)
      expect(d.soften, file).toBe(layout.soften ?? 0)
      expect(d.room, file).toBe(layout.room ?? null)
      expect(d.lamps, file).toBe(layout.room && layout.lamps === 'room' ? 'room' : 'own')
    }
  })

  it('do not stand in for a missing room, and let no shaken globes stand nearer: the tool stops before it draws', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'globes-rules-'))
    try {
      const run = (shot: Record<string, unknown>, flags: string[]) => {
        const file = path.join(dir, 'shot.json')
        fs.writeFileSync(file, JSON.stringify(shot))
        return spawnSync(process.execPath, [rel('tools', 'globes.mjs'), '--shot', file, '--tier', 'draft', '--format', 'preview', '--out', path.join(dir, 'never.png'), ...flags], { encoding: 'utf8' })
      }
      const noRoom = run(without(locked(), 'room'), ['--room', 'winter'])
      expect(noRoom.status).not.toBe(0)
      expect(noRoom.stderr).toContain('row: a globes shot names its room')
      const near = run(locked({ globes: row(200, [0, 0, 0, 0]) }), ['--soft', '0.6', '--even', 'yes', '--room', 'winter'])
      expect(near.status).not.toBe(0)
      expect(near.stderr).toContain('nearer than the 240 mm that two globes moving at once keep')
      const field = run(locked({ lamps: 'room' }), ['--lamps', 'room'])
      expect(field.status).not.toBe(0)
      expect(field.stderr).toContain('a globes shot has no field lamps')
      expect(fs.readdirSync(dir)).toEqual(['shot.json'])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('the shots of order 469', () => {
  it("are drawn by the rules as their files hold them: the shot four shaken in winter's room, the three seen so far at rest in summer's", () => {
    for (const file of ['four-v1.json', 'four-v2.json']) {
      const { layout, moves } = shotLayout(readJson(rel('cut', 'globes', file)), '')
      expect(moves, file).toBe(true)
      expect(drawnWith({}, layout), file).toEqual({ softness: 0.6, soften: 1, even: true, room: 'winter', lamps: 'room' })
    }
    const { layout, moves } = shotLayout(readJson(rel('cut', 'globes', 'three-seen.json')), '')
    expect(moves).toBe(true)
    expect(drawnWith({}, layout)).toEqual({ softness: 0.25, soften: 1, even: false, room: 'summer', lamps: 'room' })
  })

  it('every file of the folder is a layout or holds a globes shot', () => {
    for (const file of fs.readdirSync(rel('cut', 'globes')).filter((f) => f.endsWith('.json'))) {
      const doc = readJson(rel('cut', 'globes', file))
      expect(Array.isArray(doc.shots) ? doc.shots.some((s: { kind: string }) => s.kind === 'globes') : Array.isArray(doc.globes), file).toBe(true)
    }
  })
})

describe('the shots of the trial', () => {
  const shotsOf = (file: string) => (readJson(rel('cut', 'globes', file)).shots as { id: string }[]).map((s) => s.id)

  it('the row at 240 mm, shaken at once, passes', () => {
    expect(shotsOf('trial-454.json')).toEqual(['four-shaken-240', 'four-shaken-240-plan'])
    for (const id of shotsOf('trial-454.json')) {
      const { layout, moves } = shotLayout(readJson(rel('cut', 'globes', 'trial-454.json')), id)
      expect(moves, id).toBe(false)
      expect(drawnWith({}, layout), id).toEqual({ softness: 0.6, soften: 1, even: true, room: 'winter', lamps: 'own' })
    }
  })

  it("the camera along the row takes the room's lamps without a field", () => {
    const doc = readJson(rel('cut', 'globes', 'trial-450.json'))
    expect(Object.keys(doc.shots.find((s: { id: string }) => s.id === 'row-along'))).not.toContain('lamps')
    const { layout, moves } = shotLayout(doc, 'row-along')
    expect(moves).toBe(true)
    expect(drawnWith({}, layout)).toEqual({ softness: 0.25, soften: 1, even: false, room: 'winter', lamps: 'room' })
  })

  it('the row at 200 mm, shaken at once, is refused', () => {
    expect(() => shotLayout(readJson(rel('cut', 'globes', 'trial-450.json')), 'four-shaken')).toThrow('four-shaken: globes one and two move in the same frames and stand 200 mm apart from axis to axis, nearer than the 240 mm that two globes moving at once keep')
  })

  it('every shot the README runs is one the reader takes, and it runs none with a switch of the rules', () => {
    const text = fs.readFileSync(rel('cut', 'globes', 'README.md'), 'utf8')
    const lines = text.split('\n').filter((l) => l.startsWith('npm run globes -- --shot '))
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) {
      const words = line.split(' ')
      const file = words[words.indexOf('--shot') + 1]!
      const pick = words.includes('--pick') ? words[words.indexOf('--pick') + 1]! : ''
      expect(() => shotLayout(readJson(rel(file)), pick), line).not.toThrow()
      for (const flag of ['--room', '--lamps', '--soft', '--soften', '--even']) expect(words, line).not.toContain(flag)
    }
    expect(text).toContain('A shot drawn for the film takes none of them.')
  })
})
