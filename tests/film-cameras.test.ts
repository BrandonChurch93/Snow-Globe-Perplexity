import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import raw from '../config/showcase.json'
import { configProblems } from '../src/configCheck'
import { idleCameras } from '../src/film/cut'
import { planProblems, type ShotRules } from '../src/film/shots'

type Any = Record<string, any>
const file = (...parts: string[]): string => fs.readFileSync(path.resolve(__dirname, '..', 'cut', ...parts), 'utf8')
const present = raw.keys.map((k) => k.image)
const copy = <T>(v: T): T => JSON.parse(JSON.stringify(v))
const text = (list: unknown): string => `${JSON.stringify(list, null, 2)}\n`
const rules: ShotRules = { seasons: raw.seasons, cameras: Object.keys(raw.cameras), beatsPerBar: raw.film.beatsPerBar, globeMm: Math.max(raw.globe.sphereDiameterMm, raw.globe.baseDiameterMm) }

const trial: Any = JSON.parse(file('TRIAL-451.json'))

/** The config with a plan as its film: `shots` and `cameras` copied as they are, and nothing else. */
function filmOf(plan: Any): Any {
  const c: Any = copy(raw)
  c.film.shots = copy(plan.shots)
  if ('cameras' in plan) c.film.cameras = copy(plan.cameras)
  return c
}

/** The cut list as `npm run cut` writes it, of a plan on the config as it stands, or of the film of a config made here. */
async function listOf(made: Any | null, plan: Any | null): Promise<Any> {
  vi.resetModules()
  if (made) vi.doMock('../config/showcase.json', () => ({ default: made }))
  const config = await import('../src/config')
  const cut = await import('../src/film/cut')
  const moves = await import('../src/film/moves')
  if (made) expect(config.shots, 'the film of the config made here is the one that is cut').toEqual(made.film.shots)
  const c = cut.buildCut(null, config.config.film.fps, plan as never)
  expect(moves.cutProblems(c)).toEqual([])
  return cut.cutList(c, moves.cameraKeys(c), moves.loopCamera(), moves.takeCameras(c))
}

afterEach(() => {
  vi.doUnmock('../config/showcase.json')
  vi.resetModules()
})

describe("the film's own cameras, film.cameras (order 459)", () => {
  it('reads a plan copied into the config as its film without a problem, the takes as they are', () => {
    const made = filmOf(trial)
    expect(configProblems(made, present)).toEqual([])
    expect(made.film.shots).toEqual(trial.shots)
    expect(made.film.cameras).toEqual(trial.cameras)
    expect(Object.keys(made.film).filter((k) => !(k in raw.film))).toEqual(['cameras'])
  })

  it('gives the same cut list for one plan and for the same film in a config, byte for byte but for the one line that names the plan', async () => {
    const ofPlan = await listOf(null, trial)
    const ofFilm = await listOf(filmOf(trial), null)
    const { plan: name, ...rest } = ofPlan
    expect(name).toBe(trial.id)
    expect('plan' in ofFilm).toBe(false)
    expect(text(ofFilm)).toBe(text(rest))
    const saved = file('trial-451', 'CUTLIST.json')
    const line = `  "plan": "${trial.id}",\n`
    expect(saved.split(line).length).toBe(2)
    expect(text(ofPlan)).toBe(saved)
    expect(text(ofFilm)).toBe(saved.replace(line, ''))
    expect(ofFilm.takes.filter((t: Any) => t.cameras).length).toBeGreaterThan(0)
  })

  it('refuses in words a film camera that takes the name of one of the cameras of the config', () => {
    for (const name of Object.keys(raw.cameras)) {
      const made = filmOf(trial)
      made.film.cameras = { ...made.film.cameras, [name]: { camera: 'macro', distanceMm: 120 } }
      expect(configProblems(made, present)).toEqual([`film.cameras.${name} has the name of a camera of the config's cameras, and that name is not given again`])
    }
  })

  it('lets a take name a film camera only when the table holds it, and a film camera name only the cameras above it', () => {
    const none = filmOf({ shots: trial.shots })
    expect(configProblems(none, present).join('\n')).toMatch(/take winter-door: from names a camera that does not exist: door/)
    const late = filmOf(trial)
    late.film.cameras = { near: { camera: 'far', distanceMm: 110 }, far: { camera: 'macro', distanceMm: 140 }, ...late.film.cameras }
    expect(configProblems(late, present)).toEqual(['film.cameras.near names a camera that does not exist: far'])
    const list = filmOf(trial)
    list.film.cameras = []
    expect(configProblems(list, present)).toContain('film.cameras is not a table of names and cameras')
    const half = filmOf(trial)
    half.film.cameras.door = { fovDeg: 16, distanceMm: 120 }
    expect(configProblems(half, present).join('\n')).toMatch(/film\.cameras\.door names no camera, so it is a rig in full, and its yawDeg is missing/)
  })

  it('allows a film camera that no take stands on, as a plan does, and names it in the notes of the cut', async () => {
    const spare = { ...copy(trial), cameras: { ...copy(trial.cameras), spare: { camera: 'hero', yawDeg: 12 } } }
    expect(planProblems(spare, rules)).toEqual([])
    expect(configProblems(filmOf(spare), present)).toEqual([])
    const ofPlan = await listOf(null, spare)
    const ofFilm = await listOf(filmOf(spare), null)
    const note = 'the table of cameras holds spare, which no take stands on'
    expect(ofFilm.notes).toContain(note)
    expect(ofPlan.notes).toContain(note)
    const { plan: _name, ...rest } = ofPlan
    expect(text(ofFilm)).toBe(text(rest))
    const plain = await listOf(filmOf(trial), null)
    expect(plain.notes.join('\n')).not.toMatch(/no take stands on/)
    expect({ ...ofFilm, notes: plain.notes }).toEqual(plain)
  })

  it('counts a camera as stood on when a take names it, or names a camera that is made from it', () => {
    const table = { wide: { camera: 'hero', distanceMm: 400 }, wider: { camera: 'wide', distanceMm: 500 }, aside: { camera: 'macro', yawDeg: 30 }, alias: 'aside' }
    const shots = (camera: unknown): never => [{ id: 'a', kind: 'hold', season: 'winter', bars: 1, takes: [{ id: 'a-1', beats: 4, shows: 'x', camera }] }] as never
    expect(idleCameras(shots('wider'), table)).toEqual(['aside', 'alias'])
    expect(idleCameras(shots({ camera: 'alias', pitchDeg: 3 }), table)).toEqual(['wide', 'wider'])
    expect(idleCameras(shots('hero'), table)).toEqual(['wide', 'wider', 'aside', 'alias'])
    expect(idleCameras(shots('hero'), {})).toEqual([])
    expect(idleCameras([{ id: 's', kind: 'shake', from: 'winter', to: 'spring', bars: 1, camera: 'wide' }] as never, table)).toEqual(['wider', 'aside', 'alias'])
  })

  it('keeps a plan on its own table: a plan does not see the cameras of the film', async () => {
    const bare = { id: 'bare', shots: trial.shots }
    expect(planProblems(bare, rules).join('\n')).toMatch(/take winter-door: from names a camera that does not exist: door/)
    vi.resetModules()
    vi.doMock('../config/showcase.json', () => ({ default: filmOf(trial) }))
    const cut = await import('../src/film/cut')
    expect(Object.keys(cut.buildCut(null, raw.film.fps, null).cameras)).toEqual(Object.keys(trial.cameras))
    expect(cut.buildCut(null, raw.film.fps, bare as never).cameras).toEqual({})
  })

  it('leaves the config as it stands without the key, and its film with no camera of its own', async () => {
    expect('cameras' in raw.film).toBe(false)
    const config = await import('../src/config')
    expect(config.filmCameras).toEqual({})
  })
})
