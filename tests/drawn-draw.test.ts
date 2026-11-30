import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { config } from '../src/config'
import { buildCut, cutList, type Plan } from '../src/film/cut'
import { cameraKeys, loopCamera, takeCameras } from '../src/film/moves'

// The drawing of an animatic's frames, with a session and a page that stand in for the browser: `page.evaluate` runs the
// tool's own function against a `window.showcase` of this test, and the picture of frame i is a small png of its own.
const box = vi.hoisted(() => ({ session: null as unknown }))

vi.mock('../tools/lib/page.mjs', async (original) => ({ ...(await original<Record<string, unknown>>()), Session: { open: async () => box.session } }))

const { assetsOf, drawFrames, drawnAnimatic, frameName } = await import('../tools/lib/drawn.mjs')

type Any = Record<string, any>
const plan: Plan = { id: 'test-draw', shots: [{ id: 'open', kind: 'hold', season: 'winter', bars: 1, takes: [{ id: 'low', beats: 4, shows: 'the globe from below', camera: 'low' }] }] }
const cut = buildCut(null, config.film.fps, plan)
const list = cutList(cut, cameraKeys(cut), loopCamera(), takeCameras(cut)) as Any
const sha256 = (data: Buffer | string): string => crypto.createHash('sha256').update(data).digest('hex')
const SHA = sha256(JSON.stringify(plan))
const INFO = { engineHash: 'eeeeeeeeeeeeeeee', assets: 'web', seasonHashes: { winter: '1111111111111111', spring: '2222222222222222' } }
const MADE = { renderer: 'a renderer of this test', browser: 'A Browser 1.2' }
const ASKED = [0, 72, 143, 12, 24, 36, 48, 60, 84, 96, 108, 120, 132]
const picture = (i: number, tint = 0): Promise<Buffer> => sharp({ create: { width: 8, height: 8, channels: 3, background: { r: i, g: 80 + tint, b: 120 } } }).png().toBuffer()

let root = ''
const at = (...parts: string[]): string => path.join(root, ...parts)

function standIn(change: { info?: Any; record?: Any; tint?: number } = {}): { drawn: number[] } {
  const drawn: number[] = []
  let now = -1
  const showcase = {
    dev: { usePlan: () => undefined, cut: () => ({ list, problems: [] }) },
    info: () => ({ ...INFO, ...change.info }),
    renderFilmFrame: (i: number) => {
      now = i
      drawn.push(i)
    },
    filmState: () => ({ camera: [0, 0, 0, 0, 0, 0, 16], shot: 'open', season: 'winter' }),
  }
  const page = {
    errors: [] as string[],
    evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => {
      ;(globalThis as Any).window = { showcase }
      return fn(arg)
    },
  }
  box.session = { page: async () => page, grab: async () => picture(now, change.tint), record: () => ({ ...MADE, ...change.record }), close: async () => undefined }
  return { drawn }
}

const draw = (dir: string): Promise<Any> => drawFrames({ plan, sha: SHA, tier: 'draft', format: 'preview', step: 12, coarse: 72, dir, say: () => {} })
const refusal = (run: Promise<unknown>): Promise<string> => run.then(() => 'it drew', (err: Error) => err.message)

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'drawn-draw-'))
})

afterAll(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true })
  delete (globalThis as Any).window
})

describe('the record of a drawn folder names what drew it (order 466 should 1, with order 461 point 5-1)', () => {
  it('names the renderer, the browser and the assets the page drew from, beside the engine, the plan, the tier and the format', async () => {
    const { drawn } = standIn()
    const { record } = await draw(at('names'))
    expect(drawn).toEqual(ASKED)
    expect(list.frameCount).toBe(144)
    const assets = sha256(JSON.stringify([INFO.assets, INFO.seasonHashes])).slice(0, 16)
    expect(assetsOf(INFO)).toBe(assets)
    const { frames, list: has, ...head } = JSON.parse(fs.readFileSync(at('names', 'frames.json'), 'utf8'))
    expect(head).toEqual({ plan: 'test-draw', planSha256: SHA, engineHash: INFO.engineHash, tier: 'draft', format: 'preview', fps: list.fps, frameCount: 144, renderer: MADE.renderer, browser: MADE.browser, assets })
    expect(has).toEqual(JSON.parse(JSON.stringify(list)))
    expect(Object.keys(frames).map(Number)).toEqual([...ASKED].sort((a, b) => a - b))
    expect(record.frames[72].sha256).toBe(sha256(await picture(72)))
  })

  it('does not draw into a folder that another renderer, another browser or other assets drew, or whose record names none, and says which', async () => {
    const dir = at('other')
    standIn()
    await draw(dir)
    const before = fs.readFileSync(path.join(dir, 'frames.json'), 'utf8')
    for (const [change, why] of [
      [{ record: { renderer: 'another renderer' } }, 'renderer (a renderer of this test in its record, another renderer now)'],
      [{ record: { browser: 'A Browser 9.9' } }, 'browser (A Browser 1.2 in its record, A Browser 9.9 now)'],
      [{ info: { seasonHashes: { ...INFO.seasonHashes, spring: '3333333333333333' } } }, `assets (${assetsOf(INFO)} in its record, ${assetsOf({ ...INFO, seasonHashes: { ...INFO.seasonHashes, spring: '3333333333333333' } })} now)`],
      [{ info: { engineHash: 'ffffffffffffffff' } }, 'engineHash (eeeeeeeeeeeeeeee in its record, ffffffffffffffff now)'],
    ] as [Any, string][]) {
      const { drawn } = standIn(change)
      fs.rmSync(path.join(dir, frameName(12)), { force: true })
      expect(await refusal(draw(dir))).toBe(`${dir} is not drawn into: its frames are another film's, by ${why}. Remove it, or name another folder with --frames.`)
      expect(drawn).toEqual([])
    }
    expect(fs.readFileSync(path.join(dir, 'frames.json'), 'utf8')).toBe(before)
    const old = JSON.parse(before)
    for (const k of ['renderer', 'browser', 'assets']) delete old[k]
    fs.writeFileSync(path.join(dir, 'frames.json'), `${JSON.stringify(old, null, 2)}\n`)
    const { drawn } = standIn()
    expect(await refusal(draw(dir))).toBe(`${dir} is not drawn into: its frames are another film's, by renderer (not named in its record, a renderer of this test now), browser (not named in its record, A Browser 1.2 now), assets (not named in its record, ${assetsOf(INFO)} now). Remove it, or name another folder with --frames.`)
    expect(drawn).toEqual([])
  })
})

describe('a resumed draw and its record (order 466 should 2, with order 461 point 5-1)', () => {
  const recorded = (dir: string): number[] => Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'frames.json'), 'utf8')).frames).map(Number)
  const sorted = [...ASKED].sort((a, b) => a - b)

  it('holds every saved picture against its record before it skips it: one with other bytes and one that is not there are drawn again, and no other', async () => {
    const dir = at('resume')
    standIn()
    await draw(dir)
    fs.writeFileSync(path.join(dir, frameName(24)), await picture(24, 9))
    fs.rmSync(path.join(dir, frameName(96)))
    const said: string[] = []
    const { drawn } = standIn()
    const { record } = await drawFrames({ plan, sha: SHA, tier: 'draft', format: 'preview', step: 12, coarse: 72, dir, say: (line: string) => void said.push(line) })
    expect(said[0]).toBe('2 frames that the record names are not in the folder with the bytes the record names: they are out of the record, and drawn again where they are asked (24, 96)')
    expect(drawn).toEqual([24, 96])
    expect(sha256(fs.readFileSync(path.join(dir, frameName(24))))).toBe(sha256(await picture(24)))
    expect(record.frames[24].sha256).toBe(sha256(await picture(24)))
    expect(recorded(dir)).toEqual(sorted)
    const third = standIn()
    await draw(dir)
    expect(third.drawn).toEqual([])
  })

  it('takes a picture that is gone out of the record also where this run is not asked to draw it', async () => {
    const dir = at('range')
    standIn()
    await draw(dir)
    fs.rmSync(path.join(dir, frameName(96)))
    const said: string[] = []
    const { drawn } = standIn()
    await drawFrames({ plan, sha: SHA, tier: 'draft', format: 'preview', step: 12, coarse: 72, first: 0, last: 60, dir, say: (line: string) => void said.push(line) })
    expect(drawn).toEqual([])
    expect(said[0]).toBe('frame 96, which the record names, is not in the folder with the bytes the record names: it is out of the record, and drawn again where it is asked')
    expect(recorded(dir)).toEqual(sorted.filter((i) => i !== 96))
  })

  it('writes the record beside itself and renames it after every frame, so that a write that is stopped leaves the record that was there', async () => {
    const dir = at('beside')
    const file = path.join(dir, 'frames.json')
    standIn()
    const write = vi.spyOn(fs, 'writeFileSync')
    const rename = vi.spyOn(fs, 'renameSync')
    let writes = 0
    const real = fs.writeSync
    const stop = vi.spyOn(fs, 'writeSync').mockImplementation(((...args: Parameters<typeof fs.writeSync>) => {
      if (typeof args[1] === 'string' && ++writes === 3) throw new Error('the disk is full')
      return real(...args)
    }) as typeof fs.writeSync)
    try {
      expect(await refusal(draw(dir))).toBe('the disk is full')
      expect(write.mock.calls.filter(([to]) => to === file), 'the record is not written in its place').toEqual([])
      expect(rename.mock.calls.map(([from, to]) => [from, to])).toEqual([
        [`${file}.part`, file],
        [`${file}.part`, file],
      ])
    } finally {
      stop.mockRestore()
      write.mockRestore()
      rename.mockRestore()
    }
    expect(recorded(dir), 'the record of the two frames before the stop is whole').toEqual([0, 72])
    const { drawn } = standIn()
    await draw(dir)
    expect(drawn).toEqual(ASKED.slice(2))
    expect(recorded(dir)).toEqual(sorted)
    expect(fs.readdirSync(dir).sort()).toEqual([...ASKED.map(frameName), 'frames.json'].sort())
  })
})

describe("a resumed draw holds the record's cut list against the plan's before it draws (order 476, should 3)", () => {
  const file = (dir: string): string => path.join(dir, 'frames.json')
  const recordOf = (dir: string): Any => JSON.parse(fs.readFileSync(file(dir), 'utf8'))
  const write = (dir: string, record: Any): string => {
    const text = `${JSON.stringify(record, null, 2)}\n`
    fs.writeFileSync(file(dir), text)
    return text
  }

  it('does not draw into a folder whose record holds another cut, says the first place that differs, and leaves the folder and its record as they were', async () => {
    const dir = at('other-cut')
    standIn()
    await draw(dir)
    expect(list.takes[0].last).toBe(143)
    const record = recordOf(dir)
    record.list.takes[0].last = 142
    const before = write(dir, record)
    fs.rmSync(path.join(dir, frameName(96)))
    const held = fs.readdirSync(dir).sort()
    const { drawn } = standIn()
    expect(await refusal(draw(dir))).toBe(`${dir} is not drawn into: its record's cut list is not the plan's own: takes[0].last is 142 in the record and 143 in the plan's cut. Its frames are of another cut. Remove it, or name another folder with --frames.`)
    expect(drawn).toEqual([])
    expect(fs.readFileSync(file(dir), 'utf8')).toBe(before)
    expect(fs.readdirSync(dir).sort()).toEqual(held)
    delete record.list
    write(dir, record)
    const none = standIn()
    expect(await refusal(draw(dir))).toMatch(/^.+ is not drawn into: its record's cut list is not the plan's own: the list is null in the record and /)
    expect(none.drawn).toEqual([])
  })

  it('goes on where the lists are one cut, also where a number that is not whole differs in its last digits, and stops where a whole number has digits after it', async () => {
    const dir = at('same-cut')
    standIn()
    await draw(dir)
    expect(list.seconds).toBe(2.4)
    const record = recordOf(dir)
    record.list.seconds = 2.4 + 1e-12
    write(dir, record)
    fs.rmSync(path.join(dir, frameName(96)))
    const again = standIn()
    await draw(dir)
    expect(again.drawn).toEqual([96])
    expect(recordOf(dir).list.seconds).toBe(2.4 + 1e-12)
    const whole = recordOf(dir)
    whole.list.takes[0].last = 143 + 1e-9
    write(dir, whole)
    fs.rmSync(path.join(dir, frameName(96)))
    const stopped = standIn()
    expect(await refusal(draw(dir))).toBe(`${dir} is not drawn into: its record's cut list is not the plan's own: takes[0].last is ${143 + 1e-9} in the record and 143 in the plan's cut. Its frames are of another cut. Remove it, or name another folder with --frames.`)
    expect(stopped.drawn).toEqual([])
  })
})

describe('the passes of a draw are said as they are (order 461 point 5-5, report 456 point 13)', () => {
  const run = async (coarse: number | undefined, dir: string): Promise<{ drawn: number[]; said: string[] }> => {
    const { drawn } = standIn()
    const said: string[] = []
    fs.writeFileSync(at('plan.json'), `${JSON.stringify(plan, null, 2)}\n`)
    await drawnAnimatic({ plan: at('plan.json'), step: 12, ...(coarse === undefined ? {} : { coarse }), join: 'no', frames: dir }, (line: string) => void said.push(line))
    return { drawn, said }
  }
  const STEP = [0, 12, 24, 36, 48, 60, 72, 84, 96, 108, 120, 132]

  it('says that a --coarse which is not a whole multiple of the step and greater than it does not count, and draws the frames of the step in their order and the take ends after them', async () => {
    for (const coarse of [30, 12, 6]) {
      const { drawn, said } = await run(coarse, at(`coarse-${coarse}`))
      expect(said[0], `--coarse ${coarse}`).toBe(`--coarse ${coarse} is not a whole multiple of the step of 12 frames and greater than it, so no coarse pass is drawn: the frames of the step are drawn in their order`)
      expect(drawn).toEqual([...STEP, 143])
    }
  })

  it('draws the coarse grid first, then the take ends that the step does not draw, then the rest, and says nothing of a --coarse that counts or that is left out', async () => {
    const asked = await run(24, at('coarse-24'))
    expect(asked.drawn).toEqual([0, 24, 48, 72, 96, 120, 143, 12, 36, 60, 84, 108, 132])
    expect(asked.said.some((line) => line.includes('--coarse'))).toBe(false)
    const left = await run(undefined, at('coarse-left-out'))
    expect(left.drawn).toEqual(ASKED)
    expect(left.said.some((line) => line.includes('--coarse'))).toBe(false)
  })
})
