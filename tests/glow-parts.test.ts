import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { haloGeometry, haloMaterial, type HaloLook } from '../src/miniature/glow'

const LOOK: HaloLook = { radiusMm: 0.58, strength: 1, hot: 12, pullMm: 0.6, flicker: 0.14, cycles: 5, depthOf: 'light' }
const SOFT = { pullMm: 2.4, fullTo: 0.009, noneFrom: 0.018 }
const EDGE = [0.75, 0.36, 0.08] as const
const CORE = [1, 0.74, 0.4] as const
const AT: [number, number, number][] = [
  [0, 0, 0],
  [1, 2, 3],
  [-4, 5, 6],
]
const KINDS = AT.map((_, i) => ({ size: 0.6 + 0.3 * i, rest: 1, hot: 0.5 + 0.1 * i, bloom: 1 }))
const made = (look: HaloLook) => haloMaterial('light-winter', EDGE, CORE, look, { value: 0 })

describe('a glow drawn in two parts', () => {
  it('has two shells a light, the soft glow first and the hot centre after it, both where the one shell stood', () => {
    const one = haloGeometry(AT, LOOK.radiusMm, KINDS)
    const two = haloGeometry(AT, LOOK.radiusMm, KINDS, 1, 2)
    const n = one.getAttribute('position').count / AT.length
    expect(Number.isInteger(n)).toBe(true)
    expect(one.getAttribute('aHaloPart')).toBeUndefined()
    const part = two.getAttribute('aHaloPart')
    expect(part.count).toBe(2 * AT.length * n)
    for (const name of ['position', 'aHalo', 'aHaloSize']) {
      const was = one.getAttribute(name)
      const is = two.getAttribute(name)
      expect(is.count).toBe(2 * was.count)
      for (let k = 0; k < AT.length; k++) {
        for (let half = 0; half < 2; half++) {
          const from = (2 * k + half) * n * was.itemSize
          expect(Array.from(is.array.slice(from, from + n * was.itemSize))).toEqual(Array.from(was.array.slice(k * n * was.itemSize, (k + 1) * n * was.itemSize)))
        }
      }
    }
    for (let k = 0; k < AT.length; k++) {
      for (let i = 0; i < n; i++) {
        expect(part.getX(2 * k * n + i)).toBe(0)
        expect(part.getX((2 * k + 1) * n + i)).toBe(1)
      }
    }
  })

  it('leaves a look without a soft glow, and one that takes its depth from the shell, with the shader of one part', () => {
    const plain = made(LOOK)
    for (const text of [plain.vertexShader, plain.fragmentShader]) expect(text).not.toMatch(/HaloPart|softGlow/)
    expect(plain.vertexShader).toContain('vec4 haloNear = projectionMatrix * vec4(haloAt * (1.0 - 0.60 * aHaloSize.x / length(haloAt)), 1.0);')
    const shell = made({ ...LOOK, depthOf: 'shell' })
    const shellWithSoft = made({ ...LOOK, depthOf: 'shell', soft: SOFT })
    expect(shellWithSoft.vertexShader).toBe(shell.vertexShader)
    expect(shellWithSoft.fragmentShader).toBe(shell.fragmentShader)
  })

  it('pulls only the soft glow in front of its bulb, in full from afar and not at all close up', () => {
    const m = made({ ...LOOK, soft: SOFT })
    expect(m.vertexShader).toContain('attribute float aHaloPart;')
    expect(m.vertexShader).toContain('vHaloPart = aHaloPart;')
    expect(m.vertexShader).toContain('mix(mix(2.40, 0.60 * aHaloSize.x, smoothstep(0.0090, 0.0180, projectionMatrix[1][1] / (2.0 * length(haloAt)))), 0.60 * aHaloSize.x, aHaloPart)')
    expect(m.fragmentShader).toContain('if (vHaloPart < 0.5) gl_FragColor = softGlow;')
    expect(m.fragmentShader).toContain('float aHot = aSoft < 1.0 ? (a - aSoft) / (1.0 - aSoft) : 1.0;')
    expect(m.fragmentShader).toContain('gl_FragColor = vec4((gl_FragColor.rgb * a - softGlow.rgb * aSoft * (1.0 - aHot)) / aHot, aHot);')
  })

  it('adds up to the one glow where both parts show: the soft glow under, the hot centre over it', () => {
    // The blend the string is drawn with lays a colour c of cover a over what is there as c * a + there * (1 - a).
    const over = (c: number, a: number, there: number): number => c * a + there * (1 - a)
    for (const [all, a, softC, aSoft] of [
      [1.9, 0.8, 0.7, 0.3],
      [12, 1, 0.9, 0.6],
      [0.6, 0.2, 0.6, 0.2],
      [3, 1, 1, 1],
    ] as const) {
      const aHot = aSoft < 1 ? (a - aSoft) / (1 - aSoft) : 1
      for (const there of [0, 0.35, 2]) {
        const one = over(all, a, there)
        const two = aHot < 1e-5 ? over(softC, aSoft, there) : over((all * a - softC * aSoft * (1 - aHot)) / aHot, aHot, over(softC, aSoft, there))
        expect(two).toBeCloseTo(one, 9)
      }
    }
  })

  it("is how winter's string is drawn, and no other glow", () => {
    const winter = readFileSync(join('src', 'seasons', 'winter', 'mini', 'tree.ts'), 'utf8')
    expect(winter).toContain("pullMm: 0.6, soft: { pullMm: 2.4, fullTo: 0.009, noneFrom: 0.018 }")
    expect(winter).toContain('haloGeometry(at, HALO.radiusMm, lamps, 1, 2), haloMaterial(part, HALO_EDGE, HALO_CORE, HALO, clock)')
    for (const file of [
      ['seasons', 'winter', 'mini', 'village.ts'],
      ['seasons', 'fall', 'mini', 'tree.ts'],
      ['seasons', 'fall', 'mini', 'village.ts'],
      ['seasons', 'spring', 'mini', 'village.ts'],
      ['seasons', 'summer', 'mini', 'tree.ts'],
      ['seasons', 'summer', 'mini', 'village.ts'],
    ]) {
      expect(readFileSync(join('src', ...file), 'utf8')).not.toMatch(/soft: \{/)
    }
  })
})
