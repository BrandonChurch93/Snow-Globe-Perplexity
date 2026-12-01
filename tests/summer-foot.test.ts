import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import * as THREE from 'three'
import { expect, it, vi } from 'vitest'
import { KNOT, turnBack, underKnot } from '../assets-src/trunk/turn.mjs'
import { Assets, type AssetIndex } from '../src/core/assets'
import { geometry, setMeshLevel } from '../src/core/models'
import { levels } from '../src/core/quality'
import { prepareGroup } from '../src/core/textures'
import { buildTrunk, foot, trunkAxis, trunkShape } from '../src/miniature/trunk'
import { whole } from '../src/scene/steps'
import * as tree from '../src/seasons/summer/mini/tree'

const root = new URL('../public/assets/', import.meta.url)
const TAU = Math.PI * 2

// Summer moves the foot of the shared trunk out along its normals while the season is made (`FOOT_FLARE` in
// src/seasons/summer/mini/tree.ts: 3.1 mm from 1.9 mm over the ground down, less above, nothing from 7.8 mm up). The trunk
// make measures the foot it writes and never sees that push, so the foot is measured here as summer draws it, and before
// the push as well: the outline of the wood at each height, from the join down to the ground, in millimetres.
// Both are measured about the trunk's own axis, so the slow S that summer bends the stem in is part of the second.
// `wood` are the trunk make's own limits with the bark on: these meshes give 0.351 mm at most and, under the knot that
// stays, 0.491 mm. `flared` lies between this foot, 0.205 mm at the finest level and 0.286 mm at the coarsest, and the
// foot that had a ball on every chain point, 0.418 mm at the finest level. `out` is how far the push moves the outline:
// 0.189 mm at the join and 3.876 mm at the ground at the finest level, more than the 3.1 mm along the normal because
// the foot leans out there.
const FOOT = {
  from: trunkShape.rise,
  stepMm: 0.02,
  around: 1440,
  skinToMm: 9,
  wood: { most: 0.44, knot: 0.54 },
  flared: { most: 0.35 },
  out: { join: [0.14, 0.24], ground: [3.1, 4.5] },
} as const

type Corners = THREE.BufferAttribute | THREE.InterleavedBufferAttribute

/** How far from the axis the surface reaches at one height, in each direction: the farthest place where a face crosses that level. */
function outline(at: Corners, index: THREE.BufferAttribute, faces: readonly number[], axis: readonly [number, number], y: number, around: number): Float64Array {
  const reach = new Float64Array(around)
  const cut: number[] = []
  for (const f of faces) {
    cut.length = 0
    for (let e = 0; e < 3; e++) {
      const a = index.getX(f * 3 + e)
      const b = index.getX(f * 3 + ((e + 1) % 3))
      const ya = at.getY(a) - y
      const yb = at.getY(b) - y
      if (ya > 0 === yb > 0) continue
      const s = ya / (ya - yb)
      cut.push(at.getX(a) + (at.getX(b) - at.getX(a)) * s - axis[0], at.getZ(a) + (at.getZ(b) - at.getZ(a)) * s - axis[1])
    }
    if (cut.length < 4) continue
    const px = cut[0]!
    const pz = cut[1]!
    const dx = cut[2]! - px
    const dz = cut[3]! - pz
    const from = Math.atan2(pz, px)
    let turn = Math.atan2(cut[3]!, cut[2]!) - from
    turn -= TAU * Math.round(turn / TAU)
    const first = Math.ceil((Math.min(from, from + turn) / TAU) * around)
    const last = Math.floor((Math.max(from, from + turn) / TAU) * around)
    for (let i = first; i <= last; i++) {
      const phi = (i / around) * TAU
      const across = Math.cos(phi) * dz - Math.sin(phi) * dx
      if (Math.abs(across) < 1e-12) continue
      const far = (px * dz - pz * dx) / across
      const j = ((i % around) + around) % around
      if (far > reach[j]!) reach[j] = far
    }
  }
  return reach
}

function measured(g: THREE.BufferGeometry, faces: readonly number[], heights: readonly number[]) {
  const at = g.getAttribute('position')
  const rings = heights.map((h) => {
    const [x, z] = trunkAxis(h)
    return outline(at, g.index!, faces, [foot[0] + x, foot[2] + z], foot[1] + h, FOOT.around)
  })
  const mean = (k: number): number => rings[k]!.reduce((sum, r) => sum + r, 0) / FOOT.around
  const turn = turnBack((_phi: number, _h: number, i: number, k: number) => rings[k]![i]!, heights, FOOT.around, underKnot) as { back: number; deg: number; passed: number }
  return { ...turn, least: rings.reduce((least, ring) => ring.reduce((l, r) => Math.min(l, r), least), Infinity), join: mean(0), ground: mean(heights.length - 1) }
}

it('keeps the foot from turning back toward the axis on the way down, as the wood comes and as summer flares it', async () => {
  vi.stubGlobal('createImageBitmap', async (image: Blob) => {
    const { width, height } = await sharp(Buffer.from(await image.arrayBuffer())).metadata()
    return { width, height, close() {} }
  })
  try {
    const assets = new Assets()
    assets.use(JSON.parse(await readFile(new URL('index.json', root), 'utf8')) as AssetIndex, 'web')
    assets.fetchFile = async (file) => Uint8Array.from(await readFile(new URL(file, root))).buffer
    await prepareGroup(assets, 'shared')
    await prepareGroup(assets, 'summer')
    await tree.prepare()

    const heights: number[] = []
    for (let k = 0; FOOT.from - k * FOOT.stepMm > -1e-9; k++) heights.push(Math.max(0, FOOT.from - k * FOOT.stepMm))

    for (const level of levels) {
      setMeshLevel(level.id)
      const said = geometry('shared/trunk-wood.glb', 'trunk').getAttribute('position')
      const wood = buildTrunk('miniature-summer').geometry
      let drawn: THREE.BufferGeometry | undefined
      whole(tree.making()).traverse((object) => {
        if (object instanceof THREE.Mesh && (object.geometry as THREE.BufferGeometry).getAttribute('aStem')) drawn = object.geometry as THREE.BufferGeometry
      })
      if (!drawn) throw new Error('summer draws no wood')
      const flared: THREE.BufferGeometry = drawn
      expect(wood.getAttribute('position').count).toBe(said.count)
      expect(flared.getAttribute('position').count).toBe(said.count)
      expect(wood.index!.count).toBe(flared.index!.count)

      // The stem's skin under the lowest limb, by the heights the trunk make gave its corners.
      const index = flared.index!
      const faces: number[] = []
      for (let f = 0; f < index.count / 3; f++) {
        if (Math.max(said.getY(index.getX(f * 3)), said.getY(index.getX(f * 3 + 1)), said.getY(index.getX(f * 3 + 2))) <= FOOT.skinToMm) faces.push(f)
      }
      expect(faces.length).toBeGreaterThan(1000)

      const before = measured(wood, faces, heights)
      const after = measured(flared, faces, heights)
      const told = (m: { back: number; deg: number; passed: number }): string => `at the ${level.id} level: ${m.back.toFixed(3)} mm at ${m.deg.toFixed(1)} degrees, ${m.passed.toFixed(3)} mm under ${KNOT.name}`

      // No direction without wood at any height: a gap would read as no fall at all.
      expect(before.least, `the nearest the wood comes to the axis before the push, at the ${level.id} level`).toBeGreaterThan(2)
      expect(after.least, `the nearest the flared foot comes to the axis, at the ${level.id} level`).toBeGreaterThan(2)

      expect(before.back, `the wood before the push, ${told(before)}`).toBeLessThanOrEqual(FOOT.wood.most)
      expect(before.passed, `the wood before the push, ${told(before)}`).toBeLessThanOrEqual(FOOT.wood.knot)
      expect(Math.max(after.back, after.passed), `the flared foot, ${told(after)}`).toBeLessThanOrEqual(FOOT.flared.most)

      // The push is there, and of the size the season says.
      const atJoin = `how far the push moves the outline at the join, at the ${level.id} level`
      const atGround = `how far the push moves the outline at the ground, at the ${level.id} level`
      expect(after.join - before.join, atJoin).toBeGreaterThan(FOOT.out.join[0])
      expect(after.join - before.join, atJoin).toBeLessThan(FOOT.out.join[1])
      expect(after.ground - before.ground, atGround).toBeGreaterThan(FOOT.out.ground[0])
      expect(after.ground - before.ground, atGround).toBeLessThan(FOOT.out.ground[1])
    }
  } finally {
    setMeshLevel(levels[0]!.id)
    vi.unstubAllGlobals()
  }
})
