import fs from 'node:fs'
import sharp from 'sharp'
import { afterAll, describe, expect, it } from 'vitest'
import { config } from '../src/config'
import type { Plan } from '../src/film/cut'
import { bodyColours, figureOf } from '../tools/lib/globes.mjs'
import { shotRules } from '../tools/lib/globes-shot.mjs'
import { engineHash } from '../tools/lib/hashes.mjs'
import { Session, renderBusy } from '../tools/lib/page.mjs'
import { readJson, rel } from '../tools/lib/paths.mjs'

type Any = Record<string, any>
const fps = config.film.fps
const beat = Math.round((60 / config.film.defaultBpm) * fps)
const bar = beat * config.film.beatsPerBar
const FORMAT = config.formats.preview.id
const TIER = 'draft'
const LONG = 20 * 60 * 1000

/** The dark beside a globe is every pixel that has no part of the globe's body within this many pixels, so the ball's own outline and the lens's glow round it are left out. */
const MARGIN = 8
/** A hard step: a pixel that stands this many levels of red above or under its neighbour across a line, and this many times what the picture changes by on either side of the step. */
const STEP = 5
const HARD = 1.5
/** A straight edge: as many hard steps of one sign side by side along one row or one column. */
const EDGE = 8

type Run = { run: number; x: number; y: number }

/**
 * The longest straight hard step in the dark beside a globe, along a row and along a column, inside a window.
 * `own` is the globe's own picture and `ids` its picture of the parts, both as rows of red, green and blue.
 */
function straightSteps(own: Uint8Array, ids: Uint8Array, width: number, height: number, body: number[][], win: { x0: number; x1: number; y0: number; y1: number }): { level: Run; upright: Run } {
  const keys = new Set(body.map((c) => (c[0]! << 16) | (c[1]! << 8) | c[2]!))
  const near = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3
      if (!keys.has((ids[i]! << 16) | (ids[i + 1]! << 8) | ids[i + 2]!)) continue
      for (let dy = -MARGIN; dy <= MARGIN; dy++) {
        for (let dx = -MARGIN; dx <= MARGIN; dx++) {
          const xx = x + dx
          const yy = y + dy
          if (xx >= 0 && yy >= 0 && xx < width && yy < height) near[yy * width + xx] = 1
        }
      }
    }
  }
  const v = (x: number, y: number): number => own[(y * width + x) * 3]!
  const dark = (x: number, y: number): boolean => near[y * width + x] === 0
  // four pixels in a line across the edge: the step is between the middle two
  const hard = (a: number, b: number, c: number, d: number): number => {
    const step = c - b
    return Math.abs(step) >= STEP && Math.abs(step) >= HARD * Math.max(Math.abs(b - a), Math.abs(d - c)) ? Math.sign(step) : 0
  }
  let level: Run = { run: 0, x: 0, y: 0 }
  let upright: Run = { run: 0, x: 0, y: 0 }
  for (let y = win.y0; y <= win.y1; y++) {
    let run = 0
    let sign = 0
    for (let x = win.x0; x <= win.x1; x++) {
      const g = dark(x, y) && dark(x, y - 1) ? hard(v(x, y - 2), v(x, y - 1), v(x, y), v(x, y + 1)) : 0
      run = g !== 0 && g === sign ? run + 1 : g !== 0 ? 1 : 0
      sign = g
      if (run > level.run) level = { run, x: x - run + 1, y }
    }
  }
  for (let x = win.x0; x <= win.x1; x++) {
    let run = 0
    let sign = 0
    for (let y = win.y0; y <= win.y1; y++) {
      const g = dark(x, y) && dark(x - 1, y) ? hard(v(x - 2, y), v(x - 1, y), v(x, y), v(x + 1, y)) : 0
      run = g !== 0 && g === sign ? run + 1 : g !== 0 ? 1 : 0
      sign = g
      if (run > upright.run) upright = { run, x, y: y - run + 1 }
    }
  }
  return { level, upright }
}

/** The plan `four-v2` out of cut/globes set into a film after one hold, as the trial tool sets it. */
const open: Plan['shots'][number] = {
  id: 'open',
  kind: 'hold',
  season: 'winter',
  bars: 2,
  takes: [
    { id: 'pull', beats: 6, shows: 'the pull back from the macro camera', from: 'macro', to: 'hero', ease: 'pull' },
    { id: 'wide', beats: 2, shows: 'the whole globe', camera: 'hero' },
  ],
}

const built = fs.existsSync(rel('dist', 'build.json')) && readJson(rel('dist', 'build.json')).engineHash === engineHash()

describe.skipIf(!built || renderBusy() !== null)("a storm in a picture of several globes ends at its ball's outline (order 485), where the workspace holds a build of this source and no render runs", () => {
  let session: Any | null = null

  afterAll(async () => {
    if (session) await session.close()
  })

  it(
    'no straight edge stands in the dark beside the second globe of four-v2 a beat before it lands, where it glows in its change',
    async () => {
      const file = readJson(rel('cut', 'globes', 'four-v2.json'))
      const plan: Plan = { id: 'test-outline-four-v2', cameras: file.cameras, shots: [open, ...file.shots] }
      session = await Session.open({ what: 'tests/globes-outline.test.ts', say: () => {} })
      const page = await session!.page({ format: FORMAT })
      await page.evaluate((q: unknown) => (window as Any).showcase.dev.usePlan(q), plan)
      const shotAt = (i: number): Promise<Any> => page.evaluate((j: number) => (window as Any).showcase.dev.placed.shot(j), i)
      const K = 1
      const frame = (await shotAt(2 * bar)).globes[K].shake.landing - beat
      const shot = await shotAt(frame)
      const rules = shotRules({ id: shot.shot, room: shot.room, moves: shot.moves, globes: shot.globes })
      const call = { frame, globe: K, room: rules.room, lamps: rules.lamps, tier: TIER }
      // the picture of the parts and then the globe's own, as a frame of several globes draws them
      const draw = async (view: string): Promise<{ state: Any; rgb: Uint8Array; width: number; height: number }> => {
        const state = await page.evaluate(
          async ([c, d]: [Any, string]) => {
            const sc = (window as Any).showcase
            sc.setDiagnostic(d)
            try {
              return await sc.dev.placed.film(c)
            } finally {
              sc.setDiagnostic('none')
            }
          },
          [call, view] as [Any, string],
        )
        const raw = await sharp(await session!.grab(page)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
        return { state, rgb: new Uint8Array(raw.data), width: raw.info.width, height: raw.info.height }
      }
      const ids = await draw('ids')
      const own = await draw('none')
      // the globe is in its change: a beat before it lands the season is the next one, and the cover is on its tail
      expect(own.state.season).toBe(shot.globes[K].shake.to)
      expect(own.state.beat).toBeGreaterThan(3)
      expect(own.state.beat).toBeLessThan(3.1)
      const body = bodyColours(await page.evaluate(() => (window as Any).showcase.dev.parts()))
      const figure = figureOf(shot.globes[K], shot.camera, own.width, own.height)
      // beside the ball and over it: as far as the globe is carried in its shake, and above the ball's middle at rest
      const win = {
        x0: Math.max(2, Math.round(figure.centre[0] - 2.6 * figure.radius)),
        x1: Math.min(own.width - 3, Math.round(figure.centre[0] + 2.6 * figure.radius)),
        y0: Math.max(2, Math.round(figure.centre[1] - 2.4 * figure.radius)),
        y1: Math.round(figure.centre[1] - 0.2 * figure.radius),
      }
      const found = straightSteps(own.rgb, ids.rgb, own.width, own.height, body, win)
      expect(`frame ${frame}: a straight step on ${found.level.run} pixels of row ${found.level.y} from column ${found.level.x}`).toBe(
        found.level.run < EDGE ? `frame ${frame}: a straight step on ${found.level.run} pixels of row ${found.level.y} from column ${found.level.x}` : `frame ${frame}: no straight step on ${EDGE} pixels or more of a row`,
      )
      expect(`frame ${frame}: a straight step on ${found.upright.run} pixels of column ${found.upright.x} from row ${found.upright.y}`).toBe(
        found.upright.run < EDGE ? `frame ${frame}: a straight step on ${found.upright.run} pixels of column ${found.upright.x} from row ${found.upright.y}` : `frame ${frame}: no straight step on ${EDGE} pixels or more of a column`,
      )
    },
    LONG,
  )
})
