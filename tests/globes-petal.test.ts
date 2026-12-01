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

/** The room beyond the table is one picture whichever globe stands before it: two globes at rest differ there by two levels at the most (MEASURED), so this many levels are a thing a globe has put past its glass. */
const LEVELS = 3
/** As far from a globe's body, in pixels, its outline is left out. A petal's tip stood 3 to 4 pixels past it (MEASURED), so the margin is less than the 8 of tests/globes-ember.test.ts. */
const MARGIN = 2
/** As far from the table and from what lies on it, in pixels: the table's far edge is out of focus, and a globe's own petals lie on it. */
const TABLE = 16
/** The least of the room beyond the table that a globe must have over it and beside it for the measure to say anything. */
const SEEN = 10000

/** Every pixel that has, within `margin` pixels of it, a part that `has` takes. */
function near(ids: Picture, margin: number, has: (part: number) => boolean): Uint8Array {
  const { width, height, rgb } = ids
  const row = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3
      if (!has((rgb[i]! << 16) | (rgb[i + 1]! << 8) | rgb[i + 2]!)) continue
      for (let xx = Math.max(0, x - margin); xx <= Math.min(width - 1, x + margin); xx++) row[y * width + xx] = 1
    }
  }
  const out = new Uint8Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (row[y * width + x] === 0) continue
      for (let yy = Math.max(0, y - margin); yy <= Math.min(height - 1, y + margin); yy++) out[yy * width + x] = 1
    }
  }
  return out
}

/**
 * The room beyond the table over a globe and beside it down to the table, in its own picture and in the picture of
 * another globe of the frame: how much of it is seen, and the pixels the two pictures do not share.
 */
function past(own: Picture, ids: Picture, other: Picture, otherIds: Picture, body: number[][], backdrop: number, figure: { centre: number[]; radius: number }): { seen: number; count: number; most: number; x: number; y: number } {
  const { width, height } = own
  const keys = new Set(body.map((c) => (c[0]! << 16) | (c[1]! << 8) | c[2]!))
  const isBody = (k: number): boolean => keys.has(k)
  const isTable = (k: number): boolean => k !== backdrop && !keys.has(k)
  const out = [near(ids, MARGIN, isBody), near(otherIds, MARGIN, isBody), near(ids, TABLE, isTable), near(otherIds, TABLE, isTable)]
  const part = (p: Picture, i: number): number => (p.rgb[i]! << 16) | (p.rgb[i + 1]! << 8) | p.rgb[i + 2]!
  const found = { seen: 0, count: 0, most: 0, x: 0, y: 0 }
  const [cx, cy] = figure.centre as [number, number]
  for (let y = Math.max(0, Math.round(cy - 2.4 * figure.radius)); y <= Math.min(height - 1, Math.round(cy + figure.radius)); y++) {
    for (let x = Math.max(0, Math.round(cx - 2.6 * figure.radius)); x <= Math.min(width - 1, Math.round(cx + 2.6 * figure.radius)); x++) {
      const at = y * width + x
      const i = at * 3
      if (out.some((o) => o[at] === 1) || part(ids, i) !== backdrop || part(otherIds, i) !== backdrop) continue
      found.seen++
      const d = Math.max(Math.abs(own.rgb[i]! - other.rgb[i]!), Math.abs(own.rgb[i + 1]! - other.rgb[i + 1]!), Math.abs(own.rgb[i + 2]! - other.rgb[i + 2]!))
      if (d >= LEVELS) found.count++
      if (d > found.most) Object.assign(found, { most: d, x, y })
    }
  }
  return found
}

const built = fs.existsSync(rel('dist', 'build.json')) && readJson(rel('dist', 'build.json')).engineHash === engineHash()

describe.skipIf(!built || renderBusy() !== null)("a petal and a leaf in a picture of several globes end at their ball's outline (ruling 508), where the workspace holds a build of this source and no render runs", () => {
  let session: Any | null = null

  afterAll(async () => {
    if (session) await session.close()
  })

  it(
    'the room beyond the table is one picture beside a globe and behind the globe next to it: spring at rest with its petals in the air, and fall two beats after its landing with its leaves in the air',
    async () => {
      const plan = readJson(rel('tests', 'fixtures', 'fall-among-four.json')) as Plan
      session = await Session.open({ what: 'tests/globes-petal.test.ts', say: () => {} })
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
      // spring at rest before any globe is shaken, a petal near the eye at its right limb, beside winter at rest; and the third globe two beats after it landed in fall, its dome full of leaves, beside the second at rest
      const cases = [
        { frame: first + Math.round((7 * beat) / 3), globe: 1, other: 0, season: 'spring' },
        { frame: first + 16 * beat, globe: 2, other: 1, season: 'fall' },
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
        const found = past(own, ids, other, otherIds, body, backdrop, figureOf(shot.globes[c.globe], shot.camera, own.width, own.height))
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
