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

const { assetsOf, drawFrames, frameName } = await import('../tools/lib/drawn.mjs')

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
