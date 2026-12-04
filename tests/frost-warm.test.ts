import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { Plan, STEP, type Drawn } from '../src/loader/warm'
import { behindUniforms, dressing, warmBehind } from '../src/seasons/winter/frost'

// The glass of the frost is a mesh of the season's model. What is held here is what it asks of the GPU, not its shape.
vi.mock('../src/core/models', async (original) => {
  const three = await import('three')
  return { ...(await original<Record<string, unknown>>()), geometry: () => new three.BufferGeometry() }
})

/**
 * Everything is loaded up front. The frost of winter looks through a picture of the frame behind it, and that picture was
 * first made in the frame that first drew the frost: one empty picture of the page's size, asked of the GPU in the middle
 * of the first shake into winter. The glass of the frost gives the stage what to make for it while the page loads
 * (`userData.warm`), as the drops of spring do, on a page opened on any season, and the loader counts it as a step.
 */
describe('the picture the frost of winter looks through', () => {
  type Frame = { width: number; height: number; samples: number; texture: { type: THREE.TextureDataType } }
  const glass = (): THREE.Mesh => dressing().glass as THREE.Mesh
  const frameOf = (width: number, height: number, samples: number, type: THREE.TextureDataType = THREE.HalfFloatType): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(width, height, { type, samples })

  const page = () => {
    const textures: THREE.Texture[] = []
    const targets: THREE.WebGLRenderTarget[] = []
    const copied: THREE.Texture[] = []
    const count = { blits: 0 }
    const props = new Map<object, Record<string, unknown>>()
    const of = (o: object): Record<string, unknown> => {
      let p = props.get(o)
      if (!p) props.set(o, (p = {}))
      return p
    }
    let bound: THREE.WebGLRenderTarget | null = null
    const gl = {
      FRAMEBUFFER: 1,
      READ_FRAMEBUFFER: 2,
      DRAW_FRAMEBUFFER: 3,
      SCISSOR_TEST: 4,
      COLOR_BUFFER_BIT: 5,
      NEAREST: 6,
      bindFramebuffer: () => undefined,
      isEnabled: () => false,
      enable: () => undefined,
      disable: () => undefined,
      blitFramebuffer: () => void count.blits++,
    }
    const renderer = {
      properties: { get: of },
      state: { bindFramebuffer: () => undefined },
      getContext: () => gl,
      getRenderTarget: () => bound,
      initTexture: (t: THREE.Texture) => void textures.push(t),
      initRenderTarget: (t: THREE.WebGLRenderTarget) => {
        targets.push(t)
        of(t).__webglFramebuffer = {}
      },
      copyFramebufferToTexture: (t: THREE.Texture) => void copied.push(t),
    }
    /** The frame the page draws: a frame with samples has the buffer the browser keeps them in. */
    const draws = (frame: THREE.WebGLRenderTarget): void => {
      bound = frame
      if (frame.samples > 0) of(frame).__webglMultisampledFramebuffer = {}
      const mesh = glass()
      mesh.onBeforeRender(renderer as unknown as THREE.WebGLRenderer, new THREE.Scene(), new THREE.Camera(), mesh.geometry, mesh.material as THREE.Material, null as unknown as THREE.Group)
    }
    return { renderer: renderer as unknown as THREE.WebGLRenderer, textures, targets, copied, count, draws }
  }

  it('is carried by the glass of the frost for the stage’s hand, and the loader counts it as a step of that hand', () => {
    const mesh = glass()
    expect(mesh.userData.warm).toBe(warmBehind)
    const frost = mesh as unknown as Drawn
    const plain: Drawn = { visible: true, children: [], layers: { test: () => true }, userData: {}, isMesh: true } as unknown as Drawn
    // A program asked for, what the frost has made of its own, the asking that is no step, one draw.
    const plan = new Plan([frost], 0, 1)
    const total = STEP.ask + 2 * STEP.draw
    plan.asked(frost)
    expect(plan.fraction).toBeCloseTo(STEP.ask / total, 12)
    plan.asked(frost)
    expect(plan.fraction).toBeCloseTo((STEP.ask + STEP.draw) / total, 12)
    plan.asked(frost)
    expect(plan.fraction).toBeCloseTo((STEP.ask + STEP.draw) / total, 12)
    plan.asked(frost)
    expect(plan.fraction).toBe(1)
    // A mesh that makes nothing of its own has one step less: the frost's is counted.
    const less = new Plan([plain], 0, 1)
    less.asked(plain)
    expect(less.fraction).toBeCloseTo(STEP.ask / (STEP.ask + STEP.draw), 12)
  })

  it('told a frame without samples, makes the copy that the first draw of the frost copies into: that draw makes none', () => {
    for (const type of [THREE.HalfFloatType, THREE.FloatType, THREE.UnsignedByteType]) {
      const p = page()
      const like: Frame = { width: 1280, height: 720, samples: 0, texture: { type } }
      warmBehind(p.renderer, like)
      expect(p.targets).toHaveLength(0)
      expect(p.textures).toHaveLength(1)
      const copy = p.textures[0] as THREE.FramebufferTexture
      expect(copy.isFramebufferTexture).toBe(true)
      expect([(copy.image as { width: number }).width, (copy.image as { height: number }).height, copy.type]).toEqual([1280, 720, type])
      // The frame that first draws the frost copies into that very picture.
      p.draws(frameOf(1280, 720, 0, type))
      expect(p.copied).toEqual([copy])
      expect(behindUniforms.uBehind.value).toBe(copy)
      expect([behindUniforms.uBehindSize.value.x, behindUniforms.uBehindSize.value.y]).toEqual([1280, 720])
      expect(p.textures).toHaveLength(1)
      expect(p.targets).toHaveLength(0)
    }
  })

  it('told a frame with samples, makes the picture that frame is resolved into, once: the first draw of the frost makes none', () => {
    const p = page()
    const like: Frame = { width: 1920, height: 1080, samples: 4, texture: { type: THREE.HalfFloatType } }
    warmBehind(p.renderer, like)
    expect(p.textures).toHaveLength(0)
    expect(p.targets).toHaveLength(1)
    const made = p.targets[0]!
    expect([made.width, made.height, made.texture.type, made.samples, made.depthBuffer]).toEqual([1920, 1080, THREE.HalfFloatType, 0, false])
    // Told the same frame again, by the hand of another season or after a press, it makes nothing.
    warmBehind(p.renderer, like)
    expect(p.targets).toHaveLength(1)
    p.draws(frameOf(1920, 1080, 4))
    expect(p.targets).toHaveLength(1)
    expect(p.textures).toHaveLength(0)
    expect(p.copied).toHaveLength(0)
    expect(p.count.blits).toBe(1)
    expect(behindUniforms.uBehind.value).toBe(made.texture)
    expect([behindUniforms.uBehindSize.value.x, behindUniforms.uBehindSize.value.y]).toEqual([1920, 1080])
  })

  // The table's mirror is a frame of half the page's size and without samples, where the frost is drawn once more.
  it('makes a picture for each frame it is told, the page’s and the mirror’s, and none where it is told no frame', () => {
    const p = page()
    warmBehind(p.renderer)
    expect([p.textures.length, p.targets.length]).toEqual([0, 0])
    warmBehind(p.renderer, { width: 780, height: 1688, samples: 4, texture: { type: THREE.HalfFloatType } })
    warmBehind(p.renderer, { width: 390, height: 844, samples: 0, texture: { type: THREE.HalfFloatType } })
    expect(p.targets.map((t) => [t.width, t.height])).toEqual([[780, 1688]])
    expect(p.textures.map((t) => [(t.image as { width: number }).width, (t.image as { height: number }).height])).toEqual([[390, 844]])
    p.draws(frameOf(780, 1688, 4))
    p.draws(frameOf(390, 844, 0))
    expect([p.textures.length, p.targets.length]).toEqual([1, 1])
    expect(p.copied).toEqual([p.textures[0]])
  })

  it('asks nothing of a renderer that cannot make a picture ahead of its frame, and draws nothing', () => {
    const bare = { getRenderTarget: () => null } as unknown as THREE.WebGLRenderer
    expect(() => warmBehind(bare, { width: 64, height: 64, samples: 0, texture: { type: THREE.HalfFloatType } })).not.toThrow()
    expect(() => warmBehind(bare, { width: 64, height: 64, samples: 4, texture: { type: THREE.HalfFloatType } })).not.toThrow()
  })
})
