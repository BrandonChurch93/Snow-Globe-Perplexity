import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import type * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { Assets, type AssetIndex } from '../src/core/assets'
import { prepareGroup } from '../src/core/textures'
import { POOL_RING_RATE, dressing } from '../src/seasons/spring/slab'

// Order 355, addition S8, point a. The rate of the rings of spring's pool is one typed constant. The pool's shader has its
// line for the rings' phase written from that constant, and the card loop's clock reads the same constant. Before this the
// rate was read back out of the shader's text, so a change of that text's spacing alone stopped every build.

const root = path.resolve(__dirname, '..')
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')
const sha256 = (text: string): string => crypto.createHash('sha256').update(text, 'utf8').digest('hex')

/**
 * The sha256 of the two shader strings the pool's material is handed, taken on a5d71829 while the number 8.5 still stood in
 * the shader's text. If the pool's shader is changed on purpose, take the two values again here, in the same commit.
 * The fragment's was taken again with order 454: under a placed globe the pool ends at the table's edge (src/scene/edge.ts).
 */
const HELD = {
  vertex: '25e344dd1bd40493a250ee41b2a2e4a29df7d70885cfb4389cbcdda3139e1c40',
  fragment: '296e3cb48233a05a842887856dab51631d9d12d9dfb9b273476faa2336de030b',
}

describe("the rate of the rings of spring's pool (order 355, S8 a)", () => {
  const slab = read('src/seasons/spring/slab.ts')

  it('is one typed constant, and the shader gets its line for the phase written from it', () => {
    expect(typeof POOL_RING_RATE).toBe('number')
    expect(POOL_RING_RATE).toBeGreaterThan(0)
    expect(slab.split(`export const POOL_RING_RATE: number = ${POOL_RING_RATE}\n`)).toHaveLength(2)
    expect(slab.split('${glslFloat(POOL_RING_RATE)}')).toHaveLength(2)
  })

  it("nothing reads the shader's text: it is handed to the pool's material and to nothing else", () => {
    const uses = slab.split('\n').filter((line) => line.includes('POOL_FRAG'))
    expect(uses).toHaveLength(2)
    expect(uses[0]).toBe('const POOL_FRAG = `')
    expect(uses[1]).toContain('fragment: POOL_FRAG,')
    expect(slab).not.toContain('lines for the phase of its rings')
    for (const file of ['src/seasons/spring/arrival.ts', 'src/seasons/spring/base.ts', 'src/seasons/index.ts']) expect(read(file), file).not.toContain('POOL_FRAG')
  })

  it("the pool's material is handed the same bytes as before, vertex and fragment (sha256)", async () => {
    vi.stubGlobal('createImageBitmap', async (image: Blob) => {
      const { width, height } = await sharp(Buffer.from(await image.arrayBuffer())).metadata()
      return { width, height, close() {} }
    })
    try {
      const assets = new Assets()
      assets.use(JSON.parse(read('public/assets/index.json')) as AssetIndex, 'web')
      assets.fetchFile = async (file) => Uint8Array.from(fs.readFileSync(path.join(root, 'public', 'assets', file))).buffer
      await prepareGroup(assets, 'shared')
      await prepareGroup(assets, 'spring')
      const pools: THREE.ShaderMaterial[] = []
      dressing().traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | undefined
        if (m && o.renderOrder === 3) pools.push(m)
      })
      expect(pools).toHaveLength(1)
      const pool = pools[0]!
      expect(Buffer.byteLength(pool.vertexShader, 'utf8')).toBe(4775)
      expect(Buffer.byteLength(pool.fragmentShader, 'utf8')).toBe(40323)
      expect(sha256(pool.vertexShader)).toBe(HELD.vertex)
      expect(sha256(pool.fragmentShader)).toBe(HELD.fragment)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
