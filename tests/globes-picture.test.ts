import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { BASE_HALF_MM, BASE_HEIGHT_MM, figureOf, laid, projector, rgbOf } from '../tools/lib/globes.mjs'

type Any = Record<string, any>
const W = 320
const H = 180
const GROUND = [30, 30, 30]
const BODY = [9, 200, 9]
// A body is laid by a soft edge of a few px: pixels this far inside its outline are its own alone.
const IN = 6

const camera = { position: [0, 70, 1000], aim: [0, 70, 0], fovDeg: 16, focusMm: 600, apertureMm: 3 }
const near = { id: 'near', at: [45, 400], colour: [200, 40, 40] }
const far = { id: 'far', at: [-40, 0], colour: [40, 40, 200] }

const png = (rgb: Uint8Array): Promise<Buffer> => sharp(Buffer.from(rgb), { raw: { width: W, height: H, channels: 3 } }).png().toBuffer()

/** How far a pixel lies inside a globe's body on the picture, its ball or its base, under 0 outside it. */
function insideOf(g: Any): (x: number, y: number) => number {
  const f = figureOf(g, camera, W, H)
  const lip = projector(camera, W, H).project([g.at[0], BASE_HEIGHT_MM, g.at[1]])
  const half = BASE_HALF_MM * f.scale
  return (x, y) => Math.max(f.radius - Math.hypot(x + 0.5 - f.centre[0], y + 0.5 - f.centre[1]), Math.min(half - Math.abs(x + 0.5 - f.foot[0]), y + 0.5 - lip[1], f.foot[1] - (y + 0.5)))
}

/** A globe as the page hands it over: its own picture, the body in one colour on the ground, and the picture of its parts. */
async function drawnOf(g: Any): Promise<Any> {
  const inside = insideOf(g)
  const own = new Uint8Array(W * H * 3)
  const parts = new Uint8Array(W * H * 3)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const within = inside(x, y) > 0
      own.set(within ? g.colour : GROUND, (y * W + x) * 3)
      if (within) parts.set(BODY, (y * W + x) * 3)
    }
  }
  return { png: await png(own), samples: 1, parts: await png(parts), body: [BODY] }
}

describe('two globes laid together, one before the other', () => {
  it.each([
    ['the far one named first', [far, near]],
    ['the near one named first', [near, far]],
  ])('shows the near one where the two bodies lie over one another, and each one alone inside its own: %s', async (_, globes) => {
    const figures = globes.map((g) => figureOf(g, camera, W, H))
    expect(figures[globes.indexOf(near)]!.depth).toBeCloseTo(600, 6)
    expect(figures[globes.indexOf(far)]!.depth).toBeCloseTo(1000, 6)
    const out = await laid({ globes, camera, width: W, height: H, softness: 0.6, soften: 1, even: true, drawn: await Promise.all(globes.map(drawnOf)) })
    const rgb = await rgbOf(out.png)
    const [inNear, inFar] = [insideOf(near), insideOf(far)]
    const seen = { both: 0, near: 0, far: 0 }
    const wrong: string[] = []
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const [n, f] = [inNear(x, y), inFar(x, y)]
        const want = n > IN ? near : f > IN && n < -IN ? far : null
        if (!want) continue
        seen[want === far ? 'far' : f > IN ? 'both' : 'near']++
        const got = [...rgb.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)]
        if (got.some((v, c) => v !== want.colour[c])) wrong.push(`${x}, ${y} shows ${got.join(' ')}, where the ${want.id} globe's ${want.colour.join(' ')} stands${want === near && f > IN ? ' before the far one' : ''}`)
      }
    }
    expect(seen.both, 'pixels inside both bodies').toBeGreaterThan(400)
    expect(seen.near, 'pixels inside the near body alone').toBeGreaterThan(8000)
    expect(seen.far, 'pixels inside the far body alone').toBeGreaterThan(2000)
    expect(wrong.slice(0, 4), `${wrong.length} pixels are not their body's`).toEqual([])
  })
})
