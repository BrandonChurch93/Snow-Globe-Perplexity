import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Plan } from '../src/film/cut'
import { ADOPT_SWITCHES, adoptFrames, adoptLine, alikeFrames, keptFrames, listInputs, pictureInputs, rangesOf } from '../tools/lib/adopt.mjs'
import { assetsOf, cutDifference, drawFrames, frameName, gatherFrames, headOf, planCut, readPlan } from '../tools/lib/drawn.mjs'
import { compositorHash } from '../tools/lib/globes-hash.mjs'
import { engineHash } from '../tools/lib/hashes.mjs'
import { cutOf, folderRecord } from '../tools/lib/pieces.mjs'

const box = vi.hoisted(() => ({ session: null as unknown }))

vi.mock('../tools/lib/page.mjs', async (original) => ({ ...(await original<Record<string, unknown>>()), Session: { open: async () => box.session } }))

type Any = Record<string, any>
const sha256 = (data: Buffer | string): string => crypto.createHash('sha256').update(data).digest('hex')
const ENGINE = 'aaaaaaaaaaaaaaaa'
const LONG = 240_000

/** A film of 432 frames in four takes, on 0, 216, 288 and 360: two of one globe and two of a shot of two globes. */
const planOf = (id: string, low: Any | string = 'low', near = 600, season = 'winter'): Plan =>
  ({
    id,
    shots: [
      {
        id: 'open',
        kind: 'hold',
        season,
        bars: 2,
        takes: [
          { id: 'pull', beats: 6, shows: 'the pull back from the macro camera', from: 'macro', to: 'hero', ease: 'pull' },
          { id: 'low', beats: 2, shows: 'the globe from below', camera: low },
        ],
      },
      {
        id: 'row',
        kind: 'globes',
        bars: 1,
        shows: 'two globes side by side',
        room: 'winter',
        music: 'winter',
        takes: [
          { id: 'row-wide', beats: 2, shows: 'the two from the front', camera: { camera: 'hero', distanceMm: 900, aimHeightMm: 60 } },
          { id: 'row-near', beats: 2, shows: 'closer on the two', camera: { camera: 'hero', distanceMm: near, aimHeightMm: 60 } },
        ],
        globes: [
          { id: 'one', season: 'winter', xMm: -150, zMm: 0 },
          { id: 'two', season: 'spring', xMm: 150, zMm: 0 },
        ],
      },
    ],
  }) as Plan

interface Film {
  file: string
  plan: Any
  sha: string
  list: Any
}

let root = ''
let before: Film
let after: Film
const at = (...parts: string[]): string => path.join(root, ...parts)
const range = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, k) => a + k)
const picture = (i: number): Buffer => Buffer.from(`the picture of frame ${i}, as its machine drew it`)
const recordOf = (dir: string): Any => JSON.parse(fs.readFileSync(path.join(dir, 'frames.json'), 'utf8'))
const pictures = (dir: string): string[] => fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort()

async function film(plan: Plan): Promise<Film> {
  const file = at(`${plan.id}.json`)
  fs.writeFileSync(file, JSON.stringify(plan))
  const read = readPlan(file)
  return { file, plan: read.plan, sha: read.sha, list: await planCut(read.plan) }
}

/** A folder as a machine leaves it: the pictures, and the record that names for every frame its bytes, its shot and its camera. */
async function machine(dir: string, of: Film, frames: number[], change: Any = {}): Promise<string> {
  fs.mkdirSync(dir, { recursive: true })
  const inputs = await pictureInputs(of.plan)
  const record: Any = { plan: of.plan.id, planSha256: of.sha, engineHash: ENGINE, tier: 'draft', format: 'preview', fps: of.list.fps, frameCount: of.list.frameCount, renderer: 'a renderer of this test', browser: 'A Browser 1.2', assets: 'cccccccccccccccc', list: of.list, ...change, frames: {} }
  for (const i of frames) {
    const bytes = picture(i)
    fs.writeFileSync(path.join(dir, frameName(i)), bytes)
    const several = of.list.shots.some((t: Any) => t.kind === 'globes' && i >= t.first && i <= t.last)
    record.frames[i] = { sha256: sha256(bytes), seconds: 1, camera: inputs.cameras[i], shot: inputs.shots[i], season: 'winter', ...(several ? { compositor: compositorHash() } : {}) }
  }
  fs.writeFileSync(path.join(dir, 'frames.json'), `${JSON.stringify(record, null, 2)}\n`)
  return dir
}

type Asked = Parameters<typeof adoptFrames>[0]

async function adopt(options: Partial<Asked>): Promise<{ said: string[]; got: Any }> {
  const said: string[] = []
  const got = await adoptFrames({ from: before, to: after, engine: ENGINE, say: (line: string) => void said.push(line), ...options } as Asked)
  return { said, got }
}
const refusal = async (options: Any): Promise<string> => {
  try {
    await adopt(options)
  } catch (err) {
    return String((err as Error).message)
  }
  return 'it was not refused'
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'adopt-'))
  before = await film(planOf('test-adopt-before'))
  after = await film(planOf('test-adopt-after', { camera: 'low', yawDeg: 14 }))
  await machine(at('drawn'), before, range(0, 431))
}, LONG)

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('the frames whose picture a changed plan keeps (order 534)', () => {
  it('has a plan of 432 frames in four takes that begin on 0, 216, 288 and 360', () => {
    expect(before.list.frameCount).toBe(432)
    expect(before.list.takes.map((t: Any) => [t.id, t.first, t.last])).toEqual([
      ['pull', 0, 215],
      ['low', 216, 287],
      ['row-wide', 288, 359],
      ['row-near', 360, 431],
    ])
  })

  it('keeps every frame of a plan that differs by its name alone', async () => {
    const kept = await keptFrames(before.plan, planOf('test-adopt-renamed'))
    expect(kept.alike).toEqual(range(0, 431))
    expect(kept.other).toEqual([])
  }, LONG)

  it('names the frames of a take whose camera is another, and of no other take, by the two cut lists and by the code of the film alike', async () => {
    const low = await keptFrames(before.plan, after.plan)
    expect(rangesOf(low.other)).toEqual([[216, 287]])
    expect(rangesOf(low.byLists)).toEqual([[216, 287]])
    expect(rangesOf(low.byCode)).toEqual([[216, 287]])
    expect(low.alike).toEqual([...range(0, 215), ...range(288, 431)])
    const near = await keptFrames(before.plan, planOf('test-adopt-near', 'low', 500))
    expect(rangesOf(near.other)).toEqual([[360, 431]])
    expect(rangesOf(near.byLists)).toEqual([[360, 431]])
    expect(rangesOf(near.byCode)).toEqual([[360, 431]])
  }, LONG)

  it('keeps no frame of a film that begins in another season', async () => {
    const kept = await keptFrames(before.plan, planOf('test-adopt-spring', 'low', 600, 'spring'))
    expect(kept.alike).toEqual([])
    expect(rangesOf(kept.other)).toEqual([[0, 431]])
  }, LONG)

  it('does not keep a frame that the cut lists name and the code of the film does not: a take whose words alone are others', async () => {
    const told = planOf('test-adopt-words') as Any
    told.shots[0].takes[1].shows = 'the globe from below, in other words'
    const kept = await keptFrames(before.plan, told)
    expect(rangesOf(kept.byLists)).toEqual([[216, 287]])
    expect(kept.byCode).toEqual([])
    expect(rangesOf(kept.other)).toEqual([[216, 287]])
    expect(kept.alike).toHaveLength(360)
  }, LONG)

  it('reads from a cut list what holds for a take and what holds for the film', () => {
    const copy = (): Any => JSON.parse(JSON.stringify(before.list))
    const against = (list: Any): number[][] => rangesOf(alikeFrames(listInputs(before.list), listInputs(list)).other)
    expect(against(copy())).toEqual([])
    const named = copy()
    named.plan = 'another-name'
    expect(against(named)).toEqual([])
    const eased = copy()
    eased.takes[0].ease = 'inOut'
    expect(against(eased)).toEqual([[0, 215]])
    const cued = copy()
    cued.cues.push({ cue: 'a cue of this test', frame: 300, at: 5 })
    expect(against(cued)).toEqual([[288, 359]])
    const keyed = copy()
    keyed.cameraKeys.find((k: Any) => k.frame >= 360).camera[0] += 1
    expect(against(keyed)).toEqual([[360, 431]])
    const paced = copy()
    paced.bpm += 1
    expect(against(paced)).toEqual([[0, 431]])
    const short = copy()
    short.takes.pop()
    expect(against(short)).toEqual([[360, 431]])
    // A take that goes on from the one before it without a cut is not kept where that one changes.
    const on = copy()
    on.takes[1].cut = false
    const off = JSON.parse(JSON.stringify(on))
    off.takes[0].ease = 'inOut'
    expect(rangesOf(alikeFrames(listInputs(on), listInputs(off)).other)).toEqual([[0, 287]])
  })
})

describe('frames taken over into a folder of the new plan (order 534)', () => {
  it('takes over every frame outside the changed take with its bytes, refuses the changed take by its range, and writes the record that a draw of the new plan writes', async () => {
    const held = fs.readFileSync(at('drawn', 'frames.json'))
    const { said, got } = await adopt({ dir: at('drawn'), into: at('new') })
    expect(got.faults).toBe(0)
    expect(got.stats.listed).toBe(432)
    expect(got.stats.taken).toBe(360)
    expect(rangesOf(got.stats.changed)).toEqual([[216, 287]])
    expect(got.changed).toEqual([[216, 287]])
    expect(got.lack).toEqual([[216, 287]])
    expect(pictures(at('new'))).toEqual([...range(0, 215), ...range(288, 431)].map((i) => frameName(i)))
    for (const i of [0, 215, 288, 431]) expect(fs.readFileSync(at('new', frameName(i))).equals(picture(i))).toBe(true)
    const record = recordOf(at('new'))
    expect(headOf(record)).toEqual({ plan: 'test-adopt-after', planSha256: after.sha, engineHash: ENGINE, tier: 'draft', format: 'preview', fps: 60, frameCount: 432, renderer: 'a renderer of this test', browser: 'A Browser 1.2', assets: 'cccccccccccccccc' })
    expect(cutDifference(record.list, after.list)).toBe(null)
    expect(Object.keys(record.frames).map(Number)).toEqual([...range(0, 215), ...range(288, 431)])
    const source = recordOf(at('drawn'))
    for (const i of [0, 300]) expect(record.frames[i]).toEqual({ ...source.frames[i], adopted: { plan: 'test-adopt-before', planSha256: before.sha } })
    expect(record.adoptedFrom).toEqual([{ plan: 'test-adopt-before', planSha256: before.sha }])
    expect(said.join('\n')).toContain('432 frames in its record of the plan test-adopt-before, 360 taken over')
    expect(said.join('\n')).toContain('72 not taken over, because the plan test-adopt-after changes their picture (216 to 287)')
    expect(said.join('\n')).toContain('No frame of these is taken over from any folder: they are drawn. The two cut lists and the code of the film name the same frames.')
    expect(said.join('\n')).toContain('holds 360 of the 432 frames of the plan test-adopt-after; not there yet: 216 to 287')
    // The folder that was read is as it was, and pieces of the new plan are made of the new one.
    expect(fs.readFileSync(at('drawn', 'frames.json')).equals(held)).toBe(true)
    expect(pictures(at('drawn'))).toHaveLength(432)
    const of = cutOf({ plan: after.plan, sha: after.sha, list: after.list, engine: ENGINE, tier: 'draft', format: 'preview', fps: 60 })
    expect(Object.keys(folderRecord(at('new'), of, after.list as never).frames)).toHaveLength(360)
    expect(() => folderRecord(at('new'), cutOf({ plan: before.plan, sha: before.sha, list: before.list, engine: ENGINE, tier: 'draft', format: 'preview', fps: 60 }), before.list as never)).toThrow(/another plan/)
  }, LONG)

  it('takes nothing a second time, keeps a frame that the new folder holds with other bytes, and says so with a fault', async () => {
    const again = await adopt({ dir: at('drawn'), into: at('new') })
    expect(again.got.faults).toBe(0)
    expect(again.got.stats.taken).toBe(0)
    expect(again.got.stats.thereAlready).toBe(360)
    const copy = at('new-drawn')
    fs.cpSync(at('new'), copy, { recursive: true })
    const drawn = Buffer.from('frame 100 as the machine drew it under the new plan')
    fs.writeFileSync(path.join(copy, frameName(100)), drawn)
    const record = recordOf(copy)
    record.frames[100] = { sha256: sha256(drawn), seconds: 2, camera: record.frames[100].camera, shot: 'open', season: 'winter' }
    fs.writeFileSync(path.join(copy, 'frames.json'), JSON.stringify(record))
    const { said, got } = await adopt({ dir: at('drawn'), into: copy })
    expect(got.stats.otherBytesThere).toEqual([100])
    expect(got.faults).toBe(1)
    expect(got.stats.taken).toBe(0)
    expect(fs.readFileSync(path.join(copy, frameName(100))).equals(drawn)).toBe(true)
    expect(recordOf(copy).frames[100].adopted).toBeUndefined()
    expect(said.join('\n')).toMatch(/1 that .* holds already with other bytes, kept as they were \(100\)/)
  }, LONG)

  it('lays a picture that is gone from the new folder again, and goes on into a folder that holds the drawn frames of the changed take', async () => {
    const copy = at('new-gone')
    fs.cpSync(at('new'), copy, { recursive: true })
    fs.rmSync(path.join(copy, frameName(7)))
    const drawn = Buffer.from('frame 250 as the machine drew it under the new plan')
    fs.writeFileSync(path.join(copy, frameName(250)), drawn)
    const record = recordOf(copy)
    record.frames[250] = { sha256: sha256(drawn), seconds: 2, camera: [0, 0, 0, 0, 0, 0, 16], shot: 'open', season: 'winter' }
    fs.writeFileSync(path.join(copy, 'frames.json'), JSON.stringify(record))
    const { got } = await adopt({ dir: at('drawn'), into: copy })
    expect(got.faults).toBe(0)
    expect(got.stats.taken).toBe(1)
    expect(got.stats.thereAlready).toBe(359)
    expect(fs.readFileSync(path.join(copy, frameName(7))).equals(picture(7))).toBe(true)
    expect(fs.readFileSync(path.join(copy, frameName(250))).equals(drawn)).toBe(true)
    expect(recordOf(copy).frames[250].sha256).toBe(sha256(drawn))
    expect(got.lack).toEqual([
      [216, 249],
      [251, 287],
    ])
  }, LONG)

  it('shares the file with the folder it was drawn into where --link is given', async () => {
    const { said, got } = await adopt({ dir: at('drawn'), into: at('linked'), link: true })
    expect(got.stats.taken).toBe(360)
    expect(fs.statSync(at('linked', frameName(5))).ino).toBe(fs.statSync(at('drawn', frameName(5))).ino)
    expect(fs.statSync(at('new', frameName(5))).ino).not.toBe(fs.statSync(at('drawn', frameName(5))).ino)
    expect(said[0]).toContain('360 taken over into ')
    expect(said[0]).toContain(' as links')
    expect(said[0]).not.toContain('as copies')
    expect(got.stats.linked).toBe(360)
  }, LONG)

  it('keeps for a frame the plan it was drawn under through a second change of plan, and drops the word where the frame comes back to that plan', async () => {
    const source = recordOf(at('drawn'))
    const drawnUnder = { plan: 'test-adopt-before', planSha256: before.sha }
    await adopt({ dir: at('drawn'), into: at('mid') })
    const third = await film(planOf('test-adopt-third', { camera: 'low', yawDeg: 14 }, 500))
    const { got } = await adopt({ from: after, to: third, dir: at('mid'), into: at('third') })
    expect(got.faults).toBe(0)
    expect(got.stats.taken).toBe(288)
    expect(rangesOf(got.stats.changed)).toEqual([[360, 431]])
    const record = recordOf(at('third'))
    expect([record.plan, record.planSha256]).toEqual(['test-adopt-third', third.sha])
    for (const i of [0, 300]) expect(record.frames[i]).toEqual({ ...source.frames[i], adopted: drawnUnder })
    expect(record.adoptedFrom).toEqual([drawnUnder])
    const back = await adopt({ from: after, to: before, dir: at('mid'), into: at('back') })
    expect(back.got.faults).toBe(0)
    expect(back.got.stats.taken).toBe(360)
    const again = recordOf(at('back'))
    expect(Object.keys(again.frames)).toHaveLength(360)
    for (const i of [0, 300, 431]) expect(again.frames[i]).toEqual(source.frames[i])
    expect(again.adoptedFrom).toBeUndefined()
    expect(cutDifference(again.list, before.list)).toBeNull()
  }, LONG)

  it('copies where a link cannot be laid, as onto another disk, and says how many', async () => {
    const spy = vi.spyOn(fs, 'linkSync').mockImplementation(() => {
      throw Object.assign(new Error('EXDEV: cross-device link not permitted'), { code: 'EXDEV' })
    })
    try {
      const { said, got } = await adopt({ dir: at('drawn'), into: at('other-disk'), link: true })
      expect(got.stats.taken).toBe(360)
      expect(got.stats.linked).toBe(0)
      expect(got.faults).toBe(0)
      expect(said[0]).toContain('360 taken over into ')
      expect(said[0]).toContain(', 0 as links and 360 as copies, since a link could not be laid there')
      expect(fs.statSync(at('other-disk', frameName(5))).ino).not.toBe(fs.statSync(at('drawn', frameName(5))).ino)
      expect(fs.readFileSync(at('other-disk', frameName(5))).equals(fs.readFileSync(at('drawn', frameName(5))))).toBe(true)
    } finally {
      spy.mockRestore()
    }
  }, LONG)

  it('leaves out a frame whose bytes are not its record\'s, one whose record names another camera or shot, one that is not in the folder and one of several globes that another compositor laid, and names each', async () => {
    const dir = await machine(at('marred'), before, range(0, 431))
    fs.writeFileSync(path.join(dir, frameName(10)), Buffer.from('other bytes than the record names'))
    fs.rmSync(path.join(dir, frameName(30)))
    const record = recordOf(dir)
    record.frames[20].camera[0] += 0.01
    record.frames[21].shot = 'row'
    record.frames[300].compositor = 'another compositor'
    delete record.frames[301].compositor
    fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify(record))
    const { said, got } = await adopt({ dir, into: at('mended') })
    expect(got.stats.otherBytesThanRecorded).toEqual([10])
    expect(got.stats.otherRecord).toEqual([20, 21])
    expect(got.stats.notInTheFolder).toEqual(['30'])
    expect(got.stats.otherCompositor).toEqual([300, 301])
    expect(got.faults).toBe(6)
    expect(got.stats.taken).toBe(354)
    for (const i of [10, 20, 21, 30, 300, 301]) {
      expect(fs.existsSync(at('mended', frameName(i)))).toBe(false)
      expect(recordOf(at('mended')).frames[i]).toBeUndefined()
    }
    expect(got.lack).toEqual([
      [10, 10],
      [20, 21],
      [30, 30],
      [216, 287],
      [300, 301],
    ])
    expect(said[0]).toContain('1 named in its record and not in the folder (30)')
    expect(said[0]).toContain('1 whose bytes are not the ones its record names, left out (10)')
    expect(said[0]).toContain('2 whose record names another shot or camera than the plan test-adopt-after gives the frame, left out (20, 21)')
    expect(said[0]).toContain("2 of several globes whose record names another compositor than this checkout's, or none, left out (300, 301)")
  }, LONG)

  it('takes a camera that the page rounded the other way in its last place', async () => {
    const dir = await machine(at('rounded'), before, [3, 4])
    const record = recordOf(dir)
    record.frames[3].camera = record.frames[3].camera.map((v: number) => Math.round((v + 0.001) * 1000) / 1000)
    record.frames[4].camera = record.frames[4].camera.map((v: number) => Math.round((v + 0.002) * 1000) / 1000)
    fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify(record))
    const { got } = await adopt({ dir, into: at('rounded-new') })
    expect(got.stats.taken).toBe(1)
    expect(got.stats.otherRecord).toEqual([4])
  }, LONG)

  it('refuses a folder of another plan, of another engine or of another cut, a folder without a record, the folder itself as its own target and a target of another film, and writes nothing', async () => {
    expect(await refusal({ dir: at('drawn'), into: at('no-1'), from: after })).toMatch(/drawn is of another plan \(test-adopt-before [0-9a-f]{16}, where --from names test-adopt-after [0-9a-f]{16}\): none of its frames is taken over$/)
    expect(await refusal({ dir: at('drawn'), into: at('no-2'), engine: 'bbbbbbbbbbbbbbbb' })).toMatch(/drawn is of another engine \(aaaaaaaaaaaaaaaa, where this checkout's is bbbbbbbbbbbbbbbb, .*\): none of its frames is taken over$/)
    const cut = await machine(at('other-cut'), before, [0, 1], { list: after.list })
    expect(await refusal({ dir: cut, into: at('no-3') })).toMatch(/other-cut is of another cut: its record's cut list is not the one of the plan that --from names: .* None of its frames is taken over$/)
    fs.mkdirSync(at('bare'))
    expect(await refusal({ dir: at('bare'), into: at('no-4') })).toMatch(/bare holds no frames\.json, the record of its frames: none of its frames is taken over$/)
    expect(await refusal({ dir: at('drawn'), into: at('drawn') })).toMatch(/drawn is the folder that the frames lie in: --into names another folder, and the one that is read stays as it is$/)
    for (const n of [1, 2, 3, 4]) expect(fs.existsSync(at(`no-${n}`))).toBe(false)
    const final = await machine(at('other-film'), after, [216], { tier: 'final' })
    const held = fs.readFileSync(path.join(final, 'frames.json'))
    expect(await refusal({ dir: at('drawn'), into: final })).toMatch(/other-film is not taken over into: its frames are another film's, by tier \(final in its record, draft here\)\. Remove it, or name another folder with --into\.$/)
    const drawer = await machine(at('other-machine'), after, [216], { renderer: 'another renderer' })
    expect(await refusal({ dir: at('drawn'), into: drawer })).toMatch(/other-machine is not taken over into: its frames are another film's, by renderer \(another renderer in its record, a renderer of this test here\)/)
    expect(fs.readFileSync(path.join(final, 'frames.json')).equals(held)).toBe(true)
    expect(pictures(final)).toEqual([frameName(216)])
    expect(pictures(at('drawn'))).toHaveLength(432)
  }, LONG)

  it('takes over through the line of the tool with the checkout\'s own engine, and sets the exit code where a frame is left out', async () => {
    const line = async (args: Any): Promise<{ said: string[]; got: Any; code: number | undefined }> => {
      const said: string[] = []
      const was = process.exitCode
      process.exitCode = undefined
      try {
        const got = await adoptLine(args, (l: string) => said.push(l))
        return { said, got, code: process.exitCode as number | undefined }
      } finally {
        process.exitCode = was
      }
    }
    const dir = await machine(at('checkout'), before, range(200, 300), { engineHash: engineHash() })
    const good = await line({ plan: after.file, from: before.file, frames: dir, into: at('checkout-new') })
    expect(good.code).toBeUndefined()
    expect(good.got.stats.taken).toBe(29)
    expect(pictures(at('checkout-new'))).toEqual([...range(200, 215), ...range(288, 300)].map((i) => frameName(i)))
    fs.writeFileSync(path.join(dir, frameName(205)), Buffer.from('other bytes'))
    const marred = await line({ plan: after.file, from: before.file, frames: dir, into: at('checkout-again'), link: true })
    expect(marred.code).toBe(1)
    expect(marred.got.stats.otherBytesThanRecorded).toEqual([205])
    await expect(adoptLine({ plan: after.file, frames: dir, into: at('no-5') }, () => {})).rejects.toThrow(/^--from is not given: node tools\/adopt\.mjs --plan <the new plan> --from <the plan the frames were drawn under> --frames <their folder> --into <the new plan's folder>$/)
    await expect(adoptLine({ plan: after.file, from: before.file, frames: dir, into: true }, () => {})).rejects.toThrow(/^--into is given without its value/)
    await expect(adoptLine({ plan: after.file, from: before.file, frames: dir, into: at('no-5'), link: 'yes' }, () => {})).rejects.toThrow(/^--link stands alone: yes$/)
    expect(fs.existsSync(at('no-5'))).toBe(false)
  }, LONG)

  it('names every switch that the tool reads, and no other, does not know --help, and says so in one line without doing anything', () => {
    const read = (source: string): string[] => [...new Set([...source.matchAll(/\bargs(?:\.([a-zA-Z]+)|\['([a-z-]+)'\])/g)].map((m) => m[1] ?? m[2]!))].sort()
    expect(read(fs.readFileSync(path.join('tools', 'lib', 'adopt.mjs'), 'utf8'))).toEqual([...ADOPT_SWITCHES].sort())
    expect(read(fs.readFileSync(path.join('tools', 'adopt.mjs'), 'utf8'))).toEqual([])
    const help = spawnSync('node', ['tools/adopt.mjs', '--help'], { encoding: 'utf8' })
    expect(help.status).toBe(1)
    expect(help.stdout).toBe('')
    expect(help.stderr).toMatch(/^--help is not known to node tools\/adopt\.mjs: it takes --plan, --from, --frames, --into, --link\. Nothing was written or drawn\.\n$/)
    const stray = spawnSync('node', ['tools/adopt.mjs', '--plan', after.file, '--from', before.file, '--frames', at('drawn'), '--into', at('no-6'), '--force'], { encoding: 'utf8' })
    expect(stray.status).toBe(1)
    expect(stray.stderr).toMatch(/^--force is not known to node tools\/adopt\.mjs: .*Nothing was written or drawn\.\n$/)
    const bare = spawnSync('node', ['tools/adopt.mjs', '--plan', after.file], { encoding: 'utf8' })
    expect(bare.status).toBe(1)
    expect(bare.stderr).toMatch(/^--from is not given: node tools\/adopt\.mjs .*\n$/)
    expect(fs.existsSync(at('no-6'))).toBe(false)
  }, LONG)
})

describe('the folder that is taken over into is read before anything is laid into it (order 574, must 1)', () => {
  it('refuses a link that leads to the folder the frames lie in, and leaves that folder and its record as they were', async () => {
    const held = fs.readFileSync(at('drawn', 'frames.json'))
    const ino = fs.statSync(at('drawn', 'frames.json')).ino
    fs.symlinkSync(at('drawn'), at('drawn-by-link'))
    expect(await refusal({ from: before, to: before, dir: at('drawn'), into: at('drawn-by-link') })).toMatch(/drawn-by-link leads to .*drawn, the folder that the frames lie in: --into names another folder, and the one that is read stays as it is$/)
    expect(fs.readFileSync(at('drawn', 'frames.json')).equals(held)).toBe(true)
    expect(fs.statSync(at('drawn', 'frames.json')).ino).toBe(ino)
    expect(pictures(at('drawn'))).toHaveLength(432)
  }, LONG)

  it('keeps a picture that lies there with other bytes and without a record, names it and ends with a fault, and names one that lies there with the same bytes without laying it again', async () => {
    const dir = at('held')
    fs.mkdirSync(dir)
    const other = Buffer.from('another picture of frame 1, which no record names')
    fs.writeFileSync(path.join(dir, frameName(1)), other)
    fs.writeFileSync(path.join(dir, frameName(2)), picture(2))
    const ino = fs.statSync(path.join(dir, frameName(2))).ino
    const { said, got } = await adopt({ dir: at('drawn'), into: dir, link: true })
    expect(fs.readFileSync(path.join(dir, frameName(1))).equals(other)).toBe(true)
    expect(recordOf(dir).frames[1]).toBeUndefined()
    expect(got.faults).toBe(1)
    expect(got.stats.notNamedThere).toEqual([1])
    expect(got.stats.namedThere).toBe(1)
    expect(fs.statSync(path.join(dir, frameName(2))).ino).toBe(ino)
    expect(recordOf(dir).frames[2]).toEqual({ ...recordOf(at('drawn')).frames[2], adopted: { plan: 'test-adopt-before', planSha256: before.sha } })
    expect([got.stats.taken, got.stats.linked, got.stats.held]).toEqual([358, 358, 359])
    expect(got.lack).toEqual([
      [1, 1],
      [216, 287],
    ])
    expect(said[0]).toMatch(/1 that .*held holds with other bytes and without a line in its record, kept as they were and not taken over \(1\)/)
    expect(said[0]).toContain('1 that lay there with the same bytes and without a line in its record, left as they lay and named in it now')
    expect(said.at(-1)).toContain('holds 359 of the 432 frames of the plan test-adopt-after; not there yet: 1, 216 to 287')
    const src = await machine(at('line-drawn'), before, [1, 2, 3], { engineHash: engineHash() })
    fs.mkdirSync(at('line-held'))
    fs.writeFileSync(at('line-held', frameName(3)), other)
    const was = process.exitCode
    process.exitCode = undefined
    try {
      const line = await adoptLine({ plan: after.file, from: before.file, frames: src, into: at('line-held') }, () => {})
      expect(process.exitCode).toBe(1)
      expect(line.stats.notNamedThere).toEqual([3])
      expect(line.stats.taken).toBe(2)
    } finally {
      process.exitCode = was
    }
    expect(fs.readFileSync(at('line-held', frameName(3))).equals(other)).toBe(true)
  }, LONG)

  it('counts in its last line the frames whose picture lies there with the bytes its record names: one that is gone and one with other bytes are not counted, are named, and the one with other bytes is kept', async () => {
    const dir = at('counted')
    await adopt({ dir: at('drawn'), into: dir })
    const record = recordOf(dir)
    for (const i of range(216, 287)) {
      const drawn = Buffer.from(`frame ${i} as the machine drew it under the new plan`)
      fs.writeFileSync(path.join(dir, frameName(i)), drawn)
      record.frames[i] = { sha256: sha256(drawn), seconds: 2, camera: [0, 0, 0, 0, 0, 0, 16], shot: 'open', season: 'winter' }
    }
    fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify(record))
    const whole = await adopt({ dir: at('drawn'), into: dir })
    expect(whole.said.at(-1)).toMatch(/counted holds all 432 frames of the plan test-adopt-after$/)
    expect(whole.got.faults).toBe(0)
    const marred = Buffer.from('other bytes than the record of the new folder names')
    fs.writeFileSync(path.join(dir, frameName(7)), marred)
    fs.rmSync(path.join(dir, frameName(250)))
    fs.writeFileSync(path.join(dir, frameName(260)), marred)
    const { said, got } = await adopt({ dir: at('drawn'), into: dir })
    expect(said.at(-1)).not.toContain('holds all 432 frames')
    for (const i of [7, 260]) expect(fs.readFileSync(path.join(dir, frameName(i))).equals(marred)).toBe(true)
    expect(got.stats.held).toBe(429)
    expect(whole.got.stats.held).toBe(432)
    expect(got.stats.taken).toBe(0)
    expect(got.stats.notInTheNewFolder).toEqual([250])
    expect(got.stats.otherBytesThanRecordedThere).toEqual([7, 260])
    expect(got.faults).toBe(2)
    expect(got.lack).toEqual([
      [7, 7],
      [250, 250],
      [260, 260],
    ])
    expect(said.at(-1)).toMatch(/counted holds 429 of the 432 frames of the plan test-adopt-after; not there yet: 7, 250, 260; 1 of these is named in its record and not in the folder \(250\); 2 of these lie there with other bytes than its record names, kept as they were \(7, 260\)$/)
    expect(fs.readFileSync(at('drawn', frameName(7))).equals(picture(7))).toBe(true)
  }, LONG)
})

describe('a picture that is drawn or gathered into a folder of linked pictures is a file of its own (order 574, must 2)', () => {
  const INFO = { engineHash: ENGINE, assets: 'web', seasonHashes: { winter: '1111111111111111', spring: '2222222222222222' } }
  const anew = (i: number): Buffer => Buffer.from(`frame ${i}, drawn again under the new plan`)

  /** A page in place of the browser's, which draws the frames it is asked for under the new plan, and says which they were. */
  function standIn(inputs: Any): { drawn: number[] } {
    const drawn: number[] = []
    let now = -1
    const showcase = {
      dev: { usePlan: () => undefined, cut: () => ({ list: after.list, problems: [] }) },
      info: () => INFO,
      renderFilmFrame: (i: number) => {
        now = i
        drawn.push(i)
      },
      filmState: (i: number) => ({ camera: inputs.cameras[i], shot: inputs.shots[i], season: 'winter' }),
    }
    const page = {
      errors: [] as string[],
      evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => {
        ;(globalThis as Any).window = { showcase }
        return fn(arg)
      },
    }
    box.session = { page: async () => page, grab: async () => anew(now), record: () => ({ renderer: 'a renderer of this test', browser: 'A Browser 1.2' }), close: async () => undefined }
    return { drawn }
  }

  /** The folder that is read, as it lies on the disk: every file's name with its bytes. */
  const lies = (dir: string): Record<string, string> => Object.fromEntries(fs.readdirSync(dir).sort().map((f) => [f, sha256(fs.readFileSync(path.join(dir, f)))]))

  /** A folder of the old plan with frames 4 to 9, and a folder of the new plan that shares them as links and whose record has lost the line of frame 7. */
  async function linked(tag: string): Promise<{ src: string; dir: string; was: Record<string, string> }> {
    const src = await machine(at(`${tag}-drawn`), before, range(4, 9), { assets: assetsOf(INFO) })
    const dir = at(`${tag}-new`)
    const { got } = await adopt({ dir: src, into: dir, link: true })
    expect([got.stats.taken, got.stats.linked, got.faults]).toEqual([6, 6, 0])
    expect(fs.statSync(path.join(dir, frameName(7))).ino).toBe(fs.statSync(path.join(src, frameName(7))).ino)
    const record = recordOf(dir)
    delete record.frames[7]
    fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify(record))
    return { src, dir, was: lies(src) }
  }

  afterAll(() => {
    delete (globalThis as Any).window
  })

  it('draws a frame again into the new folder and leaves the picture and the record of the folder it was taken over from as they were', async () => {
    const { src, dir, was } = await linked('redraw')
    const { drawn } = standIn(await pictureInputs(after.plan))
    await drawFrames({ plan: after.plan, sha: after.sha, tier: 'draft', format: 'preview', step: 1, coarse: 72, first: 4, last: 9, dir, say: () => {} })
    expect(drawn).toEqual([7])
    expect(fs.readFileSync(path.join(dir, frameName(7))).equals(anew(7))).toBe(true)
    expect(recordOf(dir).frames[7].sha256).toBe(sha256(anew(7)))
    expect(fs.readFileSync(path.join(src, frameName(7))).equals(picture(7))).toBe(true)
    expect(lies(src)).toEqual(was)
    expect(fs.statSync(path.join(dir, frameName(7))).ino).not.toBe(fs.statSync(path.join(src, frameName(7))).ino)
    expect(fs.statSync(path.join(dir, frameName(8))).ino).toBe(fs.statSync(path.join(src, frameName(8))).ino)
    expect(fs.readdirSync(dir).filter((f) => !f.endsWith('.png')).sort()).toEqual(['frames.json'])
  }, LONG)

  it('gathers a frame that another machine drew into the new folder and leaves the picture and the record of the folder it was taken over from as they were', async () => {
    const { src, dir, was } = await linked('gather')
    const other = await machine(at('gather-machine'), after, [7], { assets: assetsOf(INFO) })
    fs.writeFileSync(path.join(other, frameName(7)), anew(7))
    const theirs = recordOf(other)
    theirs.frames[7].sha256 = sha256(anew(7))
    fs.writeFileSync(path.join(other, 'frames.json'), JSON.stringify(theirs))
    const got = gatherFrames({ plan: after.plan, sha: after.sha, list: after.list, tier: 'draft', format: 'preview', engine: ENGINE, from: [other], dir, say: () => {} })
    expect(got.faults).toBe(false)
    expect(Object.keys(got.record.frames).map(Number)).toEqual(range(4, 9))
    expect(fs.readFileSync(path.join(dir, frameName(7))).equals(anew(7))).toBe(true)
    expect(fs.readFileSync(path.join(src, frameName(7))).equals(picture(7))).toBe(true)
    expect(lies(src)).toEqual(was)
    expect(fs.statSync(path.join(dir, frameName(7))).ino).not.toBe(fs.statSync(path.join(src, frameName(7))).ino)
    expect(fs.readdirSync(dir).filter((f) => !f.endsWith('.png')).sort()).toEqual(['frames.json'])
  }, LONG)
})
