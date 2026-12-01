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
type Picture = { state: Any; rgb: Uint8Array; width: number; height: number }
const fps = config.film.fps
const beat = Math.round((60 / config.film.defaultBpm) * fps)
const bar = beat * config.film.beatsPerBar
const FORMAT = config.formats.preview.id
const TIER = 'draft'
const LONG = 20 * 60 * 1000

/** The room beyond the table is one picture whichever globe stands before it: two globes at rest differ there by one level at the most (MEASURED), so this many levels are light a globe has thrown past its glass. */
const LEVELS = 3
/** As far from a globe's body, in pixels, its outline and the lens's glow round it are left out. */
const MARGIN = 8
/** The least of the room beyond the table that a globe must have over it and beside it for the measure to say anything. */
const SEEN = 10000

/** Every pixel that has a part of a globe's body within MARGIN pixels of it. */
function nearBody(ids: Picture, body: number[][]): Uint8Array {
  const { width, height, rgb } = ids
  const keys = new Set(body.map((c) => (c[0]! << 16) | (c[1]! << 8) | c[2]!))
  const row = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3
      if (!keys.has((rgb[i]! << 16) | (rgb[i + 1]! << 8) | rgb[i + 2]!)) continue
      for (let xx = Math.max(0, x - MARGIN); xx <= Math.min(width - 1, x + MARGIN); xx++) row[y * width + xx] = 1
    }
  }
  const near = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (row[y * width + x] === 0) continue
      for (let yy = Math.max(0, y - MARGIN); yy <= Math.min(height - 1, y + MARGIN); yy++) near[yy * width + x] = 1
    }
  }
  return near
}

/**
 * The room beyond the table over a globe and beside it, in its own picture and in the picture of another globe of the
 * frame: how much of it is seen, and the pixels the two pictures do not share.
 */
function thrown(own: Picture, ids: Picture, other: Picture, otherIds: Picture, body: number[][], backdrop: number, figure: { centre: number[]; radius: number }): { seen: number; count: number; most: number; x: number; y: number } {
  const { width } = own
  const mine = nearBody(ids, body)
  const theirs = nearBody(otherIds, body)
  const part = (p: Picture, i: number): number => (p.rgb[i]! << 16) | (p.rgb[i + 1]! << 8) | p.rgb[i + 2]!
  const found = { seen: 0, count: 0, most: 0, x: 0, y: 0 }
  const [cx, cy] = figure.centre as [number, number]
  for (let y = Math.max(0, Math.round(cy - 2.4 * figure.radius)); y <= Math.round(cy - 0.2 * figure.radius); y++) {
    for (let x = Math.max(0, Math.round(cx - 2.6 * figure.radius)); x <= Math.min(width - 1, Math.round(cx + 2.6 * figure.radius)); x++) {
      const at = y * width + x
      const i = at * 3
      if (mine[at] === 1 || theirs[at] === 1 || part(ids, i) !== backdrop || part(otherIds, i) !== backdrop) continue
      found.seen++
      const d = Math.max(Math.abs(own.rgb[i]! - other.rgb[i]!), Math.abs(own.rgb[i + 1]! - other.rgb[i + 1]!), Math.abs(own.rgb[i + 2]! - other.rgb[i + 2]!))
      if (d >= LEVELS) found.count++
      if (d > found.most) Object.assign(found, { most: d, x, y })
    }
  }
  return found
}

const built = fs.existsSync(rel('dist', 'build.json')) && readJson(rel('dist', 'build.json')).engineHash === engineHash()

describe.skipIf(!built || renderBusy() !== null)("an ember's light in a picture of several globes ends at its ball's outline (order 496), where the workspace holds a build of this source and no render runs", () => {
  let session: Any | null = null

  afterAll(async () => {
    if (session) await session.close()
  })

  it(
    'the room beyond the table is one picture behind fall and behind the globe beside it: while fall stands at rest, and four beats after another globe has landed in fall',
    async () => {
      const plan = readJson(rel('tests', 'fixtures', 'fall-among-four.json')) as Plan
      session = await Session.open({ what: 'tests/globes-ember.test.ts', say: () => {} })
      const page = await session!.page({ format: FORMAT })
      await page.evaluate((q: unknown) => (window as Any).showcase.dev.usePlan(q), plan)
      const shotAt = (i: number): Promise<Any> => page.evaluate((j: number) => (window as Any).showcase.dev.placed.shot(j), i)
      const parts = await page.evaluate(() => (window as Any).showcase.dev.parts())
      const body = bodyColours(parts)
      const backdrop = parts.find((p: Any) => p.name === 'backdrop').color as number
      // the picture of the parts and then the globe's own, as a frame of several globes draws them
      const draw = async (call: Any, view: string): Promise<Picture> => {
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
      const first = 2 * bar
      const resting = (g: Any, frame: number): boolean => frame < g.shake.first || frame >= g.shake.landing + 2 * beat
      // fall at rest three beats into the first globe's shake, beside summer at rest; and summer landed in fall four beats before, beside the second globe at rest
      const cases = [
        { frame: first + 9 * beat, globe: 3, other: 2, season: 'fall' },
        { frame: first + 18 * beat, globe: 2, other: 1, season: 'fall' },
      ]
      const said: string[] = []
      const want: string[] = []
      for (const c of cases) {
        const shot = await shotAt(c.frame)
        const rules = shotRules({ id: shot.shot, room: shot.room, moves: shot.moves, globes: shot.globes })
        const call = (globe: number): Any => ({ frame: c.frame, globe, room: rules.room, lamps: rules.lamps, tier: TIER })
        expect(resting(shot.globes[c.globe], c.frame)).toBe(true)
        expect(resting(shot.globes[c.other], c.frame)).toBe(true)
        const ids = await draw(call(c.globe), 'ids')
        const own = await draw(call(c.globe), 'none')
        const otherIds = await draw(call(c.other), 'ids')
        const other = await draw(call(c.other), 'none')
        expect(own.state.season).toBe(c.season)
        const found = thrown(own, ids, other, otherIds, body, backdrop, figureOf(shot.globes[c.globe], shot.camera, own.width, own.height))
        expect(found.seen).toBeGreaterThan(SEEN)
        want.push(`frame ${c.frame}, the ${shot.globes[c.globe].id} globe: none`)
        said.push(
          found.count === 0
            ? `frame ${c.frame}, the ${shot.globes[c.globe].id} globe: none`
            : `frame ${c.frame}, the ${shot.globes[c.globe].id} globe: ${found.count} of ${found.seen} pixels of the room beyond the table differ by ${LEVELS} levels or more from the picture of the ${shot.globes[c.other].id} globe, the most ${found.most} at ${found.x}, ${found.y}`,
        )
      }
      expect(said).toEqual(want)
    },
    LONG,
  )
})
