import fs from 'node:fs'
import sharp from 'sharp'
import { afterAll, describe, expect, it } from 'vitest'
import { cameraById, config } from '../src/config'
import { figureOf } from '../tools/lib/globes.mjs'
import { engineHash } from '../tools/lib/hashes.mjs'
import { Session, renderBusy } from '../tools/lib/page.mjs'
import { readJson, rel } from '../tools/lib/paths.mjs'

type Any = Record<string, any>
type Picture = { rgb: Uint8Array; width: number; height: number }
const FORMAT = config.formats.preview.id
const TIER = 'draft'
const LONG = 20 * 60 * 1000
const RAD = Math.PI / 180

/** The small ball is this many times smaller on the picture than the hero camera shows it: about the ball of a picture of four globes. */
const SMALL = 3
/** The light of a place is the mean over a square of this many pixels of the small picture: wider than a petal, a leaf or an ember in focus, and no wider than the cloud a near ember stood as. */
const PLACE = 21
/** Inside this share of the ball's radius on the picture, so that the glass's own rim is left out. */
const INSIDE = 0.85
/** A place differs where one of its three colours stands this many levels from the hero camera's picture, once the whole dome's mean difference is taken off: a dome that is a little lighter all over is no cloud. */
const LEVELS = 16
/** As much of the dome may differ. MEASURED where a near width was the same number of pixels in a ball of any size: 3.3 in 100 in fall and 4.5 in spring. Where it follows the ball's size: 0.0 and 0.4. */
const MOST = 0.015

/** The mean of each colour over a square of `PLACE` pixels about every pixel. */
function places(src: Float32Array, width: number, height: number): Float32Array {
  const r = (PLACE - 1) / 2
  const rows = new Float32Array(src.length)
  const out = new Float32Array(src.length)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = Math.max(0, x - r)
      const to = Math.min(width - 1, x + r)
      for (let c = 0; c < 3; c++) {
        let sum = 0
        for (let xx = from; xx <= to; xx++) sum += src[(y * width + xx) * 3 + c]!
        rows[(y * width + x) * 3 + c] = sum / (to - from + 1)
      }
    }
  }
  for (let y = 0; y < height; y++) {
    const from = Math.max(0, y - r)
    const to = Math.min(height - 1, y + r)
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        let sum = 0
        for (let yy = from; yy <= to; yy++) sum += rows[(yy * width + x) * 3 + c]!
        out[(y * width + x) * 3 + c] = sum / (to - from + 1)
      }
    }
  }
  return out
}

/**
 * The picture of the small ball beside the hero camera's picture made `SMALL` times smaller, inside the dome: how many
 * places are seen, the share of them that differ, and the place that differs the most.
 */
function apart(large: Picture, small: Picture, figure: { centre: number[]; radius: number }): { seen: number; share: number; most: number; x: number; y: number } {
  const { width, height } = small
  const w = width / SMALL
  const h = height / SMALL
  const x0 = (width - w) / 2
  const y0 = (height - h) / 2
  // the two cameras stand at one place and look the same way, so the small picture's middle is the large one made smaller
  const down = new Float32Array(w * h * 3)
  const crop = new Float32Array(w * h * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) down[(Math.floor(y / SMALL) * w + Math.floor(x / SMALL)) * 3 + c]! += large.rgb[(y * width + x) * 3 + c]! / (SMALL * SMALL)
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) crop[(y * w + x) * 3 + c] = small.rgb[((y + y0) * width + x + x0) * 3 + c]!
    }
  }
  const a = places(down, w, h)
  const b = places(crop, w, h)
  const inside = (x: number, y: number): boolean => Math.hypot(x + x0 + 0.5 - figure.centre[0]!, y + y0 + 0.5 - figure.centre[1]!) <= INSIDE * figure.radius
  const mean = [0, 0, 0]
  let seen = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!inside(x, y)) continue
      seen++
      for (let c = 0; c < 3; c++) mean[c]! += b[(y * w + x) * 3 + c]! - a[(y * w + x) * 3 + c]!
    }
  }
  const found = { seen, share: 0, most: 0, x: 0, y: 0 }
  let differ = 0
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!inside(x, y)) continue
      let d = 0
      for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(b[(y * w + x) * 3 + c]! - a[(y * w + x) * 3 + c]! - mean[c]! / seen))
      if (d >= LEVELS) differ++
      if (d > found.most) Object.assign(found, { most: d, x: x + x0, y: y + y0 })
    }
  }
  found.share = differ / Math.max(seen, 1)
  return found
}

const built = fs.existsSync(rel('dist', 'build.json')) && readJson(rel('dist', 'build.json')).engineHash === engineHash()

describe.skipIf(!built || renderBusy() !== null)('what stands near the lens out of focus is as wide in a small ball as the ball is small (ruling 508), where the workspace holds a build of this source and no render runs', () => {
  let session: Any | null = null

  afterAll(async () => {
    if (session) await session.close()
  })

  it(
    `a ball ${SMALL} times smaller on the picture is the hero camera's picture made ${SMALL} times smaller, in the light of each place of its dome: fall's embers at rest, and spring's petals`,
    async () => {
      const hero = cameraById('hero')
      const aim: [number, number, number] = [0, hero.aimHeightMm, 0]
      const position: [number, number, number] = [
        Math.sin(hero.yawDeg * RAD) * Math.cos(hero.pitchDeg * RAD) * hero.distanceMm,
        hero.aimHeightMm + Math.sin(hero.pitchDeg * RAD) * hero.distanceMm,
        Math.cos(hero.yawDeg * RAD) * Math.cos(hero.pitchDeg * RAD) * hero.distanceMm,
      ]
      // the same place and the same aim, and a lens that many times wider: the picture is the same one, smaller
      const large = { position, aim, fovDeg: hero.fovDeg, focusMm: hero.distanceMm, apertureMm: 1.2 }
      const small = { ...large, fovDeg: (2 * Math.atan(SMALL * Math.tan((hero.fovDeg * RAD) / 2))) / RAD }
      session = await Session.open({ what: 'tests/globes-cloud.test.ts', say: () => {} })
      const page = await session!.page({ format: FORMAT })
      // one globe at rest as a picture of several globes draws it, in the room such a picture has
      const draw = async (season: string, camera: Any): Promise<Picture> => {
        await page.evaluate((spec: Any) => (window as Any).showcase.dev.placed.still(spec), { season, state: 'rest', at: [0, 0], camera, tier: TIER, room: 'winter', lamps: 'own' })
        const raw = await sharp(await session!.grab(page)).removeAlpha().raw().toBuffer({ resolveWithObject: true })
        return { rgb: new Uint8Array(raw.data), width: raw.info.width, height: raw.info.height }
      }
      const said: string[] = []
      const want: string[] = []
      for (const season of ['fall', 'spring']) {
        const a = await draw(season, large)
        const b = await draw(season, small)
        expect(b.width % SMALL).toBe(0)
        expect(b.height % SMALL).toBe(0)
        const figure = figureOf({ at: [0, 0] }, small, b.width, b.height)
        expect(figureOf({ at: [0, 0] }, large, a.width, a.height).radius / figure.radius).toBeCloseTo(SMALL, 6)
        const found = apart(a, b, figure)
        expect(found.seen).toBeGreaterThan(8000)
        want.push(`${season}: no more than ${100 * MOST} in 100 of the dome`)
        said.push(
          found.share <= MOST
            ? `${season}: no more than ${100 * MOST} in 100 of the dome`
            : `${season}: ${(100 * found.share).toFixed(1)} in 100 of the ${found.seen} places of the dome differ by ${LEVELS} levels or more from the hero camera's picture made ${SMALL} times smaller, the most ${found.most.toFixed(1)} at ${found.x}, ${found.y}`,
        )
      }
      expect(said).toEqual(want)
    },
    LONG,
  )
})
