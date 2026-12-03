import * as THREE from 'three'
import { config } from '../config'
import { lensFillOf, type LensFill } from '../core/accumulator'
import type { Assets } from '../core/assets'
import { updateCover } from '../core/chunks/cover'
import { updateVeil } from '../core/chunks/veil'
import type { Gfx } from '../core/gl'
import { MODE, passCount, passStep, setPresence, stageShader, stageUniforms, type Rgb } from '../core/materials'
import type { Sample } from '../core/sampler'
import type { Emitter, Moment, ParticleSource, SdfGrid, Stage, StageQuality } from '../core/stage'
import { hasTexture, preparedBytes, prepareGroup, setAnisotropy, texture } from '../core/textures'
import { FLOW_RANGE_MM_S, LIGHT_RANGE, allParts, viewCode } from '../diagnostics/views'
import { Shell } from '../globe/shell'
import { addSeat, clearSeats } from '../post/post'
import { ParticleDraw } from '../particles/draw/points'
import { kitOf, kits } from '../seasons'
import type { SeasonKit } from '../seasons/kit'
import { changeBloom, changeShown, coverPlace, partChange, veilCrossed } from '../shake/change'
import { AirHold, clearVeil } from './air'
import { Backdrop } from './backdrop'
import { applyPose, type Pose } from './cameras'
import { newFrame, withVeilLeft, type StageFrame } from './frame'
import { fetchGrid } from './gridfile'
import { centreHeightMm, collarY, emitters as layoutEmitters, innerRadiusMm, outerRadiusMm } from './layout'
import { bakeGrid, flickerOf, gridBytes } from './lightgrid'
import { Lighting, shadeFor } from './lighting'
import { drawPasses, mirrorLike, type PassContext } from './passes'
import { FramePace, handIn, Hands, inPieces, seasonsIn, SOON_MS, take, until, Wish, workIn, type Step, type Turn } from './steps'
import { makeSlab, ReflectMix, updateSurface } from './surface'

interface SeasonSet {
  kit: SeasonKit
  objects: THREE.Object3D[]
  lights: THREE.Object3D
  grid: THREE.Data3DTexture
  materials: THREE.Material[]
  arrival: THREE.Material[]
  glass: THREE.Object3D[]
  /** Whether a frame has shown the set: the GPU has what that frame drew of it, and nothing of what the set hid then. */
  shown: boolean
}

type Drawn = THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>

/** What the renderer keeps for a material once it has a program for it. */
interface Linked {
  uniforms?: Record<string, THREE.IUniform | undefined>
}

/** A season's set while it is built: what is still to do, in the order it is done. The last step puts the set in the scene. */
interface Making {
  steps: Step[]
}

/** What one frame spends on handing a season nobody waits for to the GPU: the step that passes it is the frame's last. */
const HAND_MS = 4
/** A layer nothing is on but the lights, which every program counts, and for one draw the mesh that is handed over. */
const HAND_LAYER = 31

const NOTHING = (): void => undefined
/** A wait that has no end: what a stage that was stopped gives to whatever waits for it. */
const NEVER = new Promise<never>(NOTHING)
const NOW = (): number => performance.now()

const materialsOf = (d: Drawn): THREE.Material[] => (Array.isArray(d.material) ? d.material : [d.material])

function picturesOf(m: THREE.Material, linked: Linked['uniforms']): THREE.Texture[] {
  const out: THREE.Texture[] = []
  const take = (v: unknown): void => {
    const t = v as (THREE.Texture & { isFramebufferTexture?: boolean }) | null | undefined
    if (t && t.isTexture && t.image && !t.isRenderTargetTexture && !t.isFramebufferTexture && !(t as THREE.DepthTexture).isDepthTexture) out.push(t)
  }
  for (const v of Object.values(m)) take(v)
  for (const u of Object.values({ ...(m as THREE.ShaderMaterial).uniforms, ...linked })) take(u?.value)
  return out
}

/**
 * Whether a frame that draws what is under `root` draws `o`: neither it nor anything it hangs from below `root` is hidden.
 * The root's own flag is not asked: the root of a season's set is hidden by the frame that does not show the season, and
 * that says nothing of what the frames that showed it drew. With no root, up to the top.
 */
export function inSight(o: THREE.Object3D, root: THREE.Object3D | null = null): boolean {
  for (let up: THREE.Object3D | null = o; up && up !== root; up = up.parent) if (!up.visible) return false
  return true
}

/**
 * The name of the hand that takes what the frames of `season` have not drawn. No season has that name, and a hand is
 * worked on in a shake only for the season pressed for: so no press waits for this one, and none finds it at work.
 */
export const hiddenOf = (season: string): string => `hidden of ${season}`

function drawnUnder(root: THREE.Object3D, take: (d: Drawn) => void): void {
  root.traverse((o) => {
    const d = o as Drawn & { isPoints?: boolean; isLine?: boolean }
    if (d.material && (d.isMesh || d.isPoints || d.isLine)) take(d)
  })
}

const BLUR_CLEAR = new THREE.Color(0, 1, 0.5)

const TURBULENCE_FULL = 260

const SLICE = `
uniform vec4 uSlice;
uniform vec3 uSpin;
uniform vec3 uSlosh;
void main() {
  if (length(vStageLocal) > uGrid.w) discard;
  vec3 col = uSlice.x > 0.5 ? 0.5 + (cross(uSpin, vStageLocal) + uSlosh) / ${(2 * FLOW_RANGE_MM_S).toFixed(1)} : stageGrid(vStageLocal) / ${LIGHT_RANGE.toFixed(1)};
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`

/** The power the light's share of the swap window is raised to. */
const LIGHT_LATE = 2.5

export class GlobeStage implements Stage {
  readonly scene = new THREE.Scene()
  readonly camera = new THREE.PerspectiveCamera()
  private readonly world = new THREE.Group()
  private readonly floor = new THREE.Group()
  private readonly globe = new THREE.Group()
  private readonly inside = new THREE.Group()
  private readonly slab = makeSlab()
  private readonly backdrop = new Backdrop()
  private readonly centre = new THREE.Vector3()
  private readonly collar = new THREE.Vector3()
  private seatSpan = -1
  private readonly shell = new Shell()
  /** The glass as the lens fill's map takes it when the globe itself is in focus: one closed surface with no blur. */
  private readonly keep = new THREE.Mesh(this.shell.shell.geometry, new THREE.MeshBasicMaterial({ color: 0x000000 }))
  private readonly draw = new ParticleDraw(outerRadiusMm)
  private readonly lighting: Lighting
  private readonly slice: THREE.Mesh
  private readonly sets = new Map<string, SeasonSet>()
  private readonly makings = new Map<string, Making>()
  private readonly colliders = new Map<string, SdfGrid>()
  private readonly prepared = new Map<string, Promise<void>>()
  /** The files of each season asked for, read: its models, its pictures, its collider. Nothing of its set is made by then. */
  private readonly loaded = new Map<string, Promise<unknown>>()
  private diag = ''
  private air = true
  private readonly airHeld = new AirHold()
  private quality: StageQuality = { particleFraction: 1, shadowMapPx: config.live.quality.high.shadowMapPx, surfaceReflection: 'planar' }
  private readonly reflect = new ReflectMix()
  private readonly clear = new THREE.Color()
  private readonly frame: StageFrame
  private readonly pass: PassContext
  private readonly up = new THREE.Vector3()
  private readonly turn = new THREE.Quaternion()
  private readonly wish = new Wish()
  /** There from the first press on. A still, a film and the loop are never pressed: their stage has no such member, and their governor hears every frame as it always did. */
  awaited?: () => boolean
  /** The picture the page paints into while it draws one sample a frame; none on a page that captures. */
  private live: THREE.WebGLRenderTarget | null = null
  private stopped = false
  private readonly hands = new Hands((season) => this.hand(season))
  /** The seasons made before the page drew. None has a hand: the frames that show one make what they draw of it. */
  private readonly early = new Set<string>()
  /** What a hand has drawn, so that none is drawn by two. */
  private readonly given = new WeakSet<THREE.Object3D>()
  private readonly pace = new FramePace()
  private readonly scratch = new Map<string, THREE.WebGLRenderTarget>()
  private stale = false

  /**
   * `order` is given on a page that captures, and on no other: the order in which the sets are made there, whichever
   * season's files come first.
   */
  constructor(
    private readonly gfx: Gfx,
    private readonly source: ParticleSource,
    private readonly assets: Assets,
    private readonly order: readonly string[] | null = null,
  ) {
    const { scene, world, floor, globe, inside } = this
    this.lighting = new Lighting(this.quality.shadowMapPx)
    scene.add(world, floor)
    world.add(globe, this.backdrop.group, this.lighting.rig)
    floor.add(this.slab)
    inside.position.y = centreHeightMm
    globe.add(inside)
    globe.add(this.lighting.glow)
    inside.add(this.shell.through, this.shell.shell, this.shell.bubble, this.shell.stamp, this.draw.points)

    this.slice = new THREE.Mesh(
      new THREE.CircleGeometry(innerRadiusMm, 96),
      stageShader({ part: 'light-engine', standIn: false, inside: true, uniforms: { uSlice: { value: new THREE.Vector4() }, uSpin: { value: new THREE.Vector3() }, uSlosh: { value: new THREE.Vector3() } }, fragment: SLICE, params: { side: THREE.DoubleSide } }),
    )
    this.slice.visible = false
    inside.add(this.slice)

    const { renderer } = gfx
    setAnisotropy(renderer.capabilities.getMaxAnisotropy())
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFShadowMap
    renderer.shadowMap.autoUpdate = false
    const range = gfx.gl.getParameter(gfx.gl.ALIASED_POINT_SIZE_RANGE) as Float32Array
    this.draw.maxPointPx = Math.min(1024, range[1] ?? 256)

    this.frame = newFrame(kits[0]!, this.quality)
    const all: Record<string, { color: Rgb; glow: number }> = {}
    for (const k of kits) for (const [name, c] of Object.entries(k.particles)) all[name] ??= c
    this.frame.kinds = all
    this.pass = { renderer, scene, camera: this.camera, floor, globe, backdrop: this.backdrop, key: this.lighting.key, orient: (sign) => this.orient(sign) }
    scene.traverse((o) => {
      if ((o as THREE.Light).isLight) o.layers.enable(HAND_LAYER)
    })
  }

  prepare(season: string): Promise<void> {
    let p = this.prepared.get(season)
    if (!p) {
      // A stage that was stopped begins nothing, and what comes to it late is let go: its context is gone.
      if (this.stopped) return NEVER
      const kit = kitOf(season)
      const models = prepareGroup(this.assets, 'shared')
        .then(() => this.going())
        .then(() => prepareGroup(this.assets, season))
        .then(() => this.going())
        .then(() => kit.prepare?.())
      const loaded = Promise.all([models, this.fetchCollider(season)])
      this.loaded.set(season, loaded)
      const order = this.order
      p = (order ? loaded.then(() => this.inOrder(season, order)) : loaded).then(() => this.make(season))
      this.prepared.set(season, p)
    }
    return p
  }

  /**
   * The turn of `season` to be made on a page that captures: when the files of every season of `order` are read and the
   * set before it in `order` is made. The files are read side by side as on any page. A season of `order` the page has not
   * asked for is asked for here, so that no turn waits for files nobody reads.
   */
  private async inOrder(season: string, order: readonly string[]): Promise<void> {
    for (const s of order) void this.prepare(s)
    await Promise.all(order.map((s) => this.loaded.get(s)))
    await this.prepared.get(order[order.indexOf(season) - 1]!)
  }

  /** Gives what the shake waits for where `season` is built and not yet in the GPU's hands: its hand, begun now. */
  expect(season: string): Promise<void> | undefined {
    this.wish.press(season, NOW())
    this.awaited ??= () => this.wish.gave
    return this.hands.pressed(season)
  }

  /**
   * Builds a season's set. Before the first picture, and on a page that only captures, in one piece. Once the page draws, a
   * few steps a frame: built in one piece each season held the page's thread for 0.4 to 2 s, and the picture stood still for
   * as long.
   */
  private async make(season: string): Promise<void> {
    // Files that came after the stop are not made into a set: before the first picture that was done in one piece, with
    // a context that is gone.
    if (this.stopped) return NEVER
    const m = this.making(season)
    while (m.steps.length) {
      if (!this.live) {
        take(m.steps)
        continue
      }
      workIn(m.steps, season, await this.turnFor(season), this.wish, this.pace, NOW)
    }
    if (!this.live) {
      this.early.add(season)
      return
    }
    // A season nobody pressed for is not waited for: it can be shown from here on, and a frame that shows it before its
    // hand is done makes the rest itself, as it always did. The season a press waits for is not ready until the GPU has
    // it: the frame that would make the rest is in the middle of its shake.
    await this.hands.made(season, this.wish.awaits(season))?.catch(NOTHING)
  }

  /**
   * A frame shows `season`. Where the season was made before the page drew, the second such frame begins the hand of what
   * the two have not drawn. Not the first: the page counts its first picture from the second frame it draws
   * (src/app/app.ts), and a hand begun at the first worked before that one on a page that draws slowly.
   */
  private shows(season: string, s: SeasonSet): void {
    if (this.live && s.shown && this.early.delete(season)) this.hands.made(hiddenOf(season), false)
    s.shown = true
  }

  /** The next frame in which something may be done for `season`: none while a shake is in the air that does not go into it. */
  private async turnFor(season: string): Promise<Turn> {
    let from: number
    let frame: number | null
    do {
      from = performance.now()
      frame = await this.frameOrSoon()
    } while (this.wish.holds(season))
    return { waited: performance.now() - from, frame }
  }

  /** The next frame, by the time it began, or nothing after `SOON_MS` on a page that draws slowly or not at all. */
  private frameOrSoon(): Promise<number | null> {
    return new Promise((resolve) => {
      if (this.stopped) return
      let waiting = true
      const go = (frame: number | null): void => {
        if (this.stopped) return
        if (frame !== null) this.pace.frame(frame)
        if (!waiting) return
        waiting = false
        resolve(frame)
      }
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(go)
      setTimeout(go, SOON_MS, null)
    })
  }

  /**
   * No making and no hand is given another turn: each waits for one that does not come. A hand that waits for none ends
   * where it is. No making is begun from here on either, and no file that comes late is read into a set.
   */
  stop(): void {
    this.stopped = true
  }

  /** At once on a stage that goes on, never on one that was stopped. */
  private going(): Promise<void> | void {
    if (this.stopped) return NEVER
  }

  /** Resolves when every season asked for so far is built and, on a page that paints, in the GPU's hands. */
  settled(): Promise<void> {
    return Promise.allSettled([...this.prepared.values()]).then(async () => {
      // A hand that ends with its season on show begins the hand of what the season hides: that one too.
      for (let all: Promise<void> | null = null; all !== this.hands.all; ) await (all = this.hands.all)
    })
  }

  private scratchOf(type: THREE.TextureDataType, samples: number): THREE.WebGLRenderTarget {
    const key = `${type} ${samples}`
    let t = this.scratch.get(key)
    if (!t) this.scratch.set(key, (t = new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: true, stencilBuffer: false, samples })))
    return t
  }

  /**
   * Hands a season that is not on show to the GPU: its programs, its pictures, its buffers. The first frame that showed a
   * season made them all at once, and that frame is in the middle of the first shake into it. Here they are made a few a
   * frame while the picture rests.
   */
  private async hand(name: string): Promise<void> {
    const s = this.sets.get(name)
    if (!s) return this.handHidden(name)
    if (!this.live) return
    if (!s.shown) {
      const meshes: Drawn[] = []
      for (const root of s.objects) drawnUnder(root, (d) => meshes.push(d))
      const pictures = [s.grid as THREE.Texture]
      for (const e of this.assets.entries(name)) if (e.picture && hasTexture(e.name)) pictures.push(texture(e.name))
      // A frame that shows the season before its hand is done makes the rest itself, as it always did.
      await this.give(name, meshes, pictures, () => !s.shown && this.live !== null, () => true)
    }
    // It made what it drew, and nothing of what the season hid then.
    if (s.shown) this.hands.made(hiddenOf(name), false)
  }

  /**
   * Hands over what the frames have shown and never drawn. A part that is hidden while the picture rests comes out in a
   * shake, and its program was linked in the middle of that one: the wash of spring's storm, as the first shake of a page
   * that begins in spring rose; the bubble of the glass, as the first shake of a page that begins in another season came
   * into winter. No hand had them: a hand is for a season that is not on show, and the glass had none.
   */
  private async handHidden(name: string): Promise<void> {
    if (!this.live) return
    const under = new Map<Drawn, THREE.Object3D | null>()
    const owed = (d: Drawn): boolean => !this.given.has(d) && !inSight(d, under.get(d))
    const meshes: Drawn[] = []
    const take = (root: THREE.Object3D | null) => (d: Drawn): void => {
      under.set(d, root)
      if (owed(d)) meshes.push(d)
    }
    for (const s of this.sets.values()) if (s.shown) for (const root of s.objects) drawnUnder(root, take(root))
    for (const part of [this.shell.through, this.shell.shell, this.shell.bubble, this.shell.stamp]) drawnUnder(part, take(null))
    if (meshes.length) await this.give(name, meshes, [], () => this.live !== null, owed)
  }

  /**
   * Gives `meshes` to the GPU for as long as `go` says, each for as long as it is `owed`. The programs are asked for
   * first, all of them, so that a browser which links aside (KHR_parallel_shader_compile) links them while the page
   * draws on; then each mesh is drawn once, alone, into one pixel of a picture of the page's own kind, which is the only
   * way the renderer takes a buffer before the frame that needs it, and which is where a browser that does not link
   * aside waits for a program, one a frame.
   */
  private async give(name: string, meshes: Drawn[], first: THREE.Texture[], on: () => boolean, owed: (d: Drawn) => boolean): Promise<void> {
    const live = this.live
    if (!live) return
    const go = (): boolean => !this.stopped && on()
    const { renderer } = this.gfx
    const aside = (target: THREE.WebGLRenderTarget, work: () => void): void => {
      const bound = renderer.getRenderTarget()
      const { calls, triangles, points, lines } = renderer.info.render
      renderer.setRenderTarget(target)
      try {
        work()
      } finally {
        renderer.setRenderTarget(bound)
        Object.assign(renderer.info.render, { calls, triangles, points, lines })
      }
    }
    // A browser that cannot link aside is not asked to: three writes a warning to the console of one that is.
    const linksAside = renderer.extensions.has('KHR_parallel_shader_compile')
    const run = (steps: (() => void)[]): Promise<void> => handIn(steps, name, this.wish, this.pace, HAND_MS, go, () => this.turnFor(name), NOW, !linksAside)
    const like = this.scratchOf(live.texture.type, live.samples)
    const linked: Promise<unknown>[] = []
    await run(
      meshes.map((d) => () => {
        if (!owed(d)) return
        aside(like, () => {
          const below = d.children
          d.children = []
          try {
            if (linksAside) linked.push(renderer.compileAsync(d, this.camera, this.scene))
            else renderer.compile(d, this.camera, this.scene)
          } finally {
            d.children = below
          }
        })
      }),
    )
    // A press that has waited `LAST_S` waits no longer for a link: the draws below wait for each program in turn.
    if (linked.length) await until(Promise.all(linked), () => !go() || this.wish.last(name), () => this.frameOrSoon())
    // What a mesh draws of its own before its draw is drawn here once too (`userData.warm`): the draws below leave it out,
    // and its program was linked in the first shake into the season.
    await run(
      meshes.flatMap((d) =>
        typeof d.userData.warm === 'function'
          ? [
              () => {
                if (!owed(d)) return
                const warm = d.userData.warm as (r: THREE.WebGLRenderer, frame: ReturnType<typeof mirrorLike>) => void
                aside(like, () => {
                  // It is told the page's frame: what it draws there at the frame's size is made here at that size.
                  warm(renderer, live)
                  // And the table's mirror, where it is drawn once more, at half the size and without samples.
                  if (this.quality.surfaceReflection === 'planar') warm(renderer, mirrorLike(renderer, live))
                })
              },
            ]
          : [],
      ),
    )

    const pictures = new Set<THREE.Texture>(first)
    for (const d of meshes) if (owed(d)) for (const m of materialsOf(d)) for (const t of picturesOf(m, (renderer.properties.get(m) as Linked).uniforms)) pictures.add(t)
    await run([...pictures].map((t) => () => renderer.initTexture(t)))

    const draw = (d: Drawn, target: THREE.WebGLRenderTarget, cast: boolean): void =>
      aside(target, () => {
        const camera = this.camera
        const mask = camera.layers.mask
        const hidden: THREE.Object3D[] = []
        for (let o: THREE.Object3D | null = d; o; o = o.parent) if (!o.visible) hidden.push(o)
        const { frustumCulled, onBeforeRender, onAfterRender } = d
        const { start, count } = d.geometry.drawRange
        for (const o of hidden) o.visible = true
        d.layers.enable(HAND_LAYER)
        d.frustumCulled = false
        // What a mesh does before it is drawn reads the frame it is drawn into, and this is no frame.
        d.onBeforeRender = NOTHING
        d.onAfterRender = NOTHING
        camera.layers.set(HAND_LAYER)
        // The shadow pass has programs and buffers of its own. It leaves the map with this one mesh in it.
        renderer.shadowMap.needsUpdate = cast
        if (cast) this.stale = true
        try {
          renderer.render(this.scene, camera)
        } finally {
          renderer.shadowMap.needsUpdate = false
          camera.layers.mask = mask
          d.onBeforeRender = onBeforeRender
          d.onAfterRender = onAfterRender
          d.frustumCulled = frustumCulled
          d.layers.disable(HAND_LAYER)
          d.geometry.setDrawRange(start, count)
          for (const o of hidden) o.visible = false
        }
      })
    // What the table mirrors is drawn into a picture of another kind, and a card may keep a program apart for each kind.
    const mirrored = this.quality.surfaceReflection === 'planar' && live.samples > 0 ? this.scratchOf(live.texture.type, 0) : null
    const into = mirrored ? [like, mirrored] : [like]
    await run(
      meshes.flatMap((d) =>
        into.map((target, i) => () => {
          if (!owed(d)) return
          draw(d, target, i === 0 && d.castShadow)
          if (i === into.length - 1) this.given.add(d)
        }),
      ),
    )
  }

  /**
   * The season's collider as the build made it (tools/lib/grids.mjs). Made here it held the page's thread for two to three
   * seconds a season, and the picture stood still for as long.
   */
  private async fetchCollider(season: string): Promise<void> {
    const version = `${__ENGINE_HASH__}${this.assets.index.seasonHashes[season] ?? ''}`
    this.colliders.set(season, await fetchGrid(season, version, document.baseURI))
  }

  /** The season's set, whole: whatever of it is still to be built is built now, because a frame that needs it is being drawn. */
  private set(season: string): SeasonSet {
    const made = this.sets.get(season)
    if (made) return made
    const m = this.making(season)
    while (m.steps.length) take(m.steps)
    return this.sets.get(season)!
  }

  private making(season: string): Making {
    const begun = this.makings.get(season)
    if (begun) return begun
    const kit = kitOf(season)
    let base: THREE.Object3D
    let miniature: THREE.Object3D
    let arrival: THREE.Object3D
    let lights: THREE.Object3D
    let own: ReturnType<SeasonKit['dressing']>
    let grid: THREE.Data3DTexture
    const collect = (roots: THREE.Object3D[]): THREE.Material[] => {
      const out: THREE.Material[] = []
      for (const r of roots) r.traverse((o) => {
        const m = (o as THREE.Mesh).material
        if (m && !Array.isArray(m) && m.userData.stage) out.push(m)
      })
      return out
    }
    const m: Making = {
      steps: [
        () => void (base = kit.base()),
        inPieces(() => m.steps, kit.miniature, (part) => void (miniature = part)),
        () => void (arrival = kit.arrival()),
        () => void (lights = kit.lights()),
        inPieces(() => m.steps, kit.dressing, (part) => void (own = part)),
        () => void (grid = bakeGrid(kit.innerLights, this.collider(season))),
        // On a page that draws, the grid is shaded by its season's key light here, as the first frame that shows the season
        // shades it (src/scene/lighting.ts): that frame then finds it shaded and writes nothing, and the season's hand
        // sends it whole. Left to that frame, it was reckoned and sent again in the middle of the first shake into the season.
        () => void (this.live && shadeFor(grid, kit.rig.key.from)),
        () => {
          const dressing = own.surface
          const glass = [own.glass]
          this.globe.add(base)
          this.inside.add(miniature, arrival, lights, ...glass)
          this.floor.add(dressing)
          this.sets.set(season, {
            kit,
            objects: [base, miniature, arrival, lights, dressing, ...glass],
            lights,
            grid,
            materials: collect([base, miniature, lights, dressing, ...glass]),
            arrival: collect([arrival]),
            glass,
            shown: false,
          })
        },
      ],
    }
    this.makings.set(season, m)
    return m
  }

  parts(): { name: string; color: number }[] {
    return allParts()
  }

  resize(_width: number, _height: number): void {}

  setDiagnostic(view: string): void {
    this.diag = view === 'none' ? '' : view
  }

  setAir(on: boolean): void {
    this.air = on
    this.airHeld.back()
  }

  setQuality(level: StageQuality): void {
    this.lighting.setShadowMap(level.shadowMapPx)
    this.quality = { ...level }
    this.reflect.level()
  }

  collider(season: string): SdfGrid {
    kitOf(season)
    let c = this.colliders.get(season)
    if (!c) {
      // Asked before the season is prepared, which only a capture page does (its engine resets as the page starts): made here
      // as it always was, and the same to the bit as the build's (tests/collider-file.test.ts).
      c = kitOf(season).collider()
      this.colliders.set(season, c)
    }
    return c
  }

  emitters(season: string): Record<string, Emitter[]> {
    const out: Record<string, Emitter[]> = {}
    for (const kind of Object.keys(kitOf(season).particles)) {
      const list = layoutEmitters[kind]
      if (list) out[kind] = list.map((e) => ({ ...e }))
    }
    return out
  }

  particleCount(): number {
    return this.air ? Math.floor(this.source.count * Math.min(1, Math.max(0, this.quality.particleFraction))) : 0
  }

  textureBytes(): number {
    return this.lighting.shadowBytes() + this.sets.size * gridBytes + 64 * 64 * 4 + preparedBytes()
  }

  private orient(sign: number): void {
    this.world.scale.y = sign
    this.world.updateMatrixWorld(true)
    this.inside.getWorldPosition(stageUniforms.uLensCentre.value)
    stageUniforms.uGlobeInv.value.copy(this.inside.matrixWorld).invert()
  }

  drawSample(target: THREE.WebGLRenderTarget, pose: Pose, sample: Sample | null, moment: Moment, shadows: boolean): void {
    const { renderer } = this.gfx
    const w = target.width
    const h = target.height
    const view = this.diag
    const beauty = view === '' || view === 'refraction'
    const sliceOnly = view === 'flow' || view === 'lightgrid'
    const [first, second] = seasonsIn(moment)
    const single = second === undefined
    this.live = sample === null ? target : null
    // A mesh handed to the GPU since the last frame left the shadow map with nothing else in it.
    const cast = shadows || this.stale
    this.stale = false
    this.wish.drawn(moment)
    const a = this.set(first)
    const b = second === undefined ? a : this.set(second)
    const change = single ? 0 : moment.change
    const u = stageUniforms
    const liquid = this.source.liquid
    const period = moment.period ?? config.scene.ambientPeriodSeconds
    const swap = config.shake.swapWindow
    const settle = config.shake.settleCheckSeconds
    const settled = Math.min(1, Math.max(0, moment.sinceLanding / settle))
    const swapping = moment.beat !== null && moment.beat >= swap.fromBeat
    const arrived = !swapping ? settled : single ? settled * (1 - partChange('shed', (moment.beat! - swap.fromBeat) / (swap.toBeat - swap.fromBeat))) : 0

    const f = this.frame
    f.width = w
    f.height = h
    f.pose = pose
    f.sample = sample
    f.view = view
    f.live = sample === null && view === ''
    f.lensOn = view === ''
    f.moment = moment
    f.time = moment.time
    f.period = period
    f.clock = (((moment.time / period) % 1) + 1) % 1
    f.arrived = arrived
    f.from = a.kit
    f.to = b.kit
    f.left = single && typeof moment.left === 'string' ? kitOf(moment.left) : null
    f.change = change
    // The light inside crosses through the whole window, late: at the middle of the window the storm is still lit by the season
    // that leaves, and the new season's colour comes up with the flare that hides the base.
    f.mix.light = Math.pow(partChange('light', change), LIGHT_LATE)
    // The veil crosses through the whole window. Where the season that leaves has the thicker veil it crosses late: a sixth of the way
    // at the middle of the window, four tenths where the base begins to change. Crossed evenly, that storm stood in the new season's
    // colour a dozen frames before the outside of the globe. Where the season that comes has the thicker veil the crossing stays
    // even, because there the veil that comes is part of the cover of the swap. The last of a veil that leaves late goes by
    // ratio and on past the end of the window, under the cover's tail (change.ts, `veilCrossed`).
    const veil = partChange('veil', change)
    const place = coverPlace(!single, change, moment.left, moment.beat)
    f.mix.veil = (f.left ?? a.kit).veil.density >= b.kit.veil.density ? veilCrossed(place) : veil
    // Everything outside the glass reads this one number: the base, what the glass and the table show of it, the lights of the
    // backdrop and the light of the room cross in the same few frames, under the cover.
    f.mix.base = partChange('base', change)
    f.mix.particles = partChange('particles', change)
    // The cover runs on past the end of the window as a tail (change.ts, `CHANGE_COVER.tailTo`): there the season that came
    // stands alone, and the moment says which season the change has left. The cover is the exponent that shows so much of
    // the picture on the storm that is in the glass, so it is asked for by the season that comes.
    f.mix.shown = changeShown(place, b.kit.season)
    f.mix.bloom = changeBloom(place, b.kit.season)
    f.grids[0] = a.grid
    f.grids[1] = b.grid
    f.liquid = liquid
    f.turbulence = Math.min(1, Math.max(0, (liquid[6] ?? 0) / TURBULENCE_FULL))
    f.quality = this.quality
    f.reflect = this.reflect.frame(f.live, this.quality.surfaceReflection === 'planar', moment.time)
    f.planar = f.reflect > 0
    f.focalPx = h / (2 * Math.tan((pose.fovDeg * Math.PI) / 360))
    f.blurMm = f.lensOn ? pose.apertureMm : 0
    f.air = this.air

    const g = moment.globe
    f.globe = g
    this.globe.position.set(g.x, g.y, g.z)
    this.globe.rotation.set(g.tiltX, g.twist ?? 0, g.tiltZ, 'XZY')
    f.globeUp.copy(this.up.set(0, 1, 0).applyQuaternion(this.turn.copy(this.globe.quaternion).invert()))

    u.uChange.value = change
    u.uDiag.value = beauty || sliceOnly ? 0 : viewCode(view)
    u.uSeed.value = moment.seed + (sample ? sample.index * 7.31 : 0)
    const of = passCount(sample)
    u.uPass.value.set(moment.seed, sample ? passStep(sample.t, of) : 0, single ? 0 : (sample?.hold ?? change), of)
    u.uLens.value.z = 1
    u.uCoc.value.set(2 * pose.apertureMm * f.focalPx, 1 / pose.focusMm, 0)

    this.lighting.update(f)
    // On the tail of a change the last of the veil of the season that left is still going (change.ts, `veilCrossed`): there
    // the shared veil is laid from that season to the one that came, as it was inside the window.
    withVeilLeft(f, updateVeil)
    this.shell.update(f)
    updateSurface(f)
    this.backdrop.update(f)
    updateCover(this.source)
    this.draw.frame(this.source, f)

    for (const [season, s] of this.sets) {
      const on = !sliceOnly && (s === a || s === b)
      for (const o of s.objects) o.visible = on
      if (!on) continue
      this.shows(season, s)
      const mode = single ? MODE.always : s === a ? MODE.outgoing : MODE.incoming
      for (const m of s.materials) setPresence(m, mode, 1)
      const here = single ? arrived : s === a ? 1 : 0
      for (const m of s.arrival) setPresence(m, mode, here)
      s.kit.update?.({ time: moment.time, period, sinceLanding: single || s === b ? moment.sinceLanding : Infinity, arrived: here, beat: moment.beat, seed: moment.seed, frame: f, kept: moment.kept === true })
      s.lights.traverse((o) => {
        const l = o.userData.light
        const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined
        if (l && m) m.emissiveIntensity = flickerOf(l, moment.time, period)
      })
    }
    if (!this.air) this.airOut(single ? [a] : [a, b])
    this.slab.visible = !sliceOnly
    this.slice.visible = sliceOnly

    if (sliceOnly) {
      const su2 = (this.slice.material as THREE.ShaderMaterial).uniforms
      ;(su2.uSlice!.value as THREE.Vector4).set(view === 'flow' ? 1 : 0, 0, 0, 0)
      ;(su2.uSpin!.value as THREE.Vector3).set(liquid[0] ?? 0, liquid[1] ?? 0, liquid[2] ?? 0)
      ;(su2.uSlosh!.value as THREE.Vector3).set(liquid[3] ?? 0, liquid[4] ?? 0, liquid[5] ?? 0)
    }

    const auto = renderer.autoClear
    const alpha = renderer.getClearAlpha()
    renderer.getClearColor(this.clear)
    renderer.autoClear = false
    renderer.setClearColor(0x000000, 0)
    target.scissorTest = false
    target.viewport.set(0, 0, w, h)
    renderer.setRenderTarget(target)
    renderer.clear(true, true, false)
    if (view === 'refraction') {
      const half = Math.floor(w / 2)
      for (const side of [0, 1]) {
        target.viewport.set(side * half, 0, half, h)
        target.scissor.set(side * half, 0, half, h)
        target.scissorTest = true
        renderer.setRenderTarget(target)
        applyPose(this.camera, pose, half, h, null)
        u.uLens.value.z = side === 0 ? 1 : 0
        drawPasses(this.pass, { shadows: cast && side === 0, mirror: false, sliceOnly: false, emitters: true }, f)
      }
      u.uLens.value.z = 1
      target.scissorTest = false
      target.viewport.set(0, 0, w, h)
      target.scissor.set(0, 0, w, h)
      renderer.setRenderTarget(target)
    } else {
      applyPose(this.camera, pose, w, h, sample)
      this.seat(sample, f.focalPx, w, h)
      drawPasses(this.pass, { shadows: cast, mirror: view === '' && f.planar, sliceOnly, emitters: beauty }, f)
      const fill = view === '' && pose.apertureMm > 0 ? lensFillOf(target) : undefined
      if (fill?.wants(sample)) this.drawBlur(fill, target, pose, f, single ? [a] : [a, b])
    }
    renderer.autoClear = auto
    renderer.setClearColor(this.clear, alpha)
    this.airHeld.back()
  }

  /**
   * The frame with the air left out, for the still that is a measuring aid: no particle, nothing in the shared veil, and what
   * the seasons on show hang in the liquid hidden until the frame is drawn. The particles and the veil need no giving back:
   * every frame sets them anew.
   */
  private airOut(sets: SeasonSet[]): void {
    this.draw.points.visible = false
    clearVeil()
    for (const s of sets) this.airHeld.hide(s.glass)
  }

  /**
   * Where the glass is in the picture at this sample, for the glow of a change's cover (post.ts, `lensFall.seats`): the
   * outline of the ball as the camera sees it, its middle and its radius. The outline of a ball off the lens's axis is an
   * ellipse a little further out than the ball's middle; here it is within a fifth of a pixel of a circle, which is what is
   * kept. A picture's samples come in the order of their place in the shutter, so a place that does not come later than the
   * last begins a new picture.
   */
  private seat(sample: Sample | null, focalPx: number, w: number, h: number): void {
    const span = sample && (sample.of ?? 1) > 1 ? sample.t : -1
    if (!(span > this.seatSpan)) clearSeats()
    this.seatSpan = span
    this.inside.updateWorldMatrix(true, false)
    this.inside.localToWorld(this.centre.set(0, 0, 0))
    const far = this.centre.distanceTo(this.camera.position)
    this.centre.project(this.camera)
    const x = 0.5 * this.centre.x * (w / h)
    const y = 0.5 * this.centre.y
    const off = (Math.hypot(x, y) * h) / focalPx
    const sinOff = off / Math.sqrt(1 + off * off)
    const sinBall = Math.min(outerRadiusMm / far, 0.99)
    const cosBall = Math.sqrt(1 - sinBall * sinBall)
    const open = cosBall * cosBall - sinOff * sinOff
    if (!(open > 0)) return
    const out = (1 - sinOff * sinOff) / open
    const radius = (0.5 * ((cosBall * sinBall) / open + sinBall / Math.sqrt(open)) * focalPx) / h
    this.inside.localToWorld(this.collar.set(0, collarY, 0)).project(this.camera)
    addSeat(Math.max(span, 0), 0.5 + (x * out) / (w / h), 0.5 + y * out, radius, 0.5 * (this.collar.x - this.centre.x) * (w / h), 0.5 * (this.collar.y - this.centre.y))
  }

  /**
   * The lens fill's map, once a picture: the blur radius of the front surface at every pixel, from
   * the sample in hand (the lens point nearest the centre). The materials write it as their texel
   * view does. The backdrop and the glass are left out: their pixels keep the clear value and take
   * the blur of what stands next to them, and so are the flakes. A glass dressing that asks for it
   * (`inBlurMap`) is drawn in after all. Then the guide: the backdrop's discs and the flakes afloat,
   * alone.
   */
  private drawBlur(fill: LensFill, target: THREE.WebGLRenderTarget, pose: Pose, f: StageFrame, sets: SeasonSet[]): void {
    const { renderer } = this.gfx
    const u = stageUniforms
    const { dome, lights } = this.backdrop
    const points = this.draw.points
    const hidden = [dome, lights, points, this.shell.through, this.shell.shell, this.shell.bubble, ...sets.flatMap((s) => s.glass)].filter((o) => o.visible)
    for (const o of hidden) o.visible = false
    const coc = u.uCoc.value.x
    const drawn = { ...renderer.info.render }
    u.uDiag.value = viewCode('texels')
    u.uCoc.value.x = (8 * pose.apertureMm * f.focalPx) / fill.rangePx
    renderer.setRenderTarget(fill.map)
    renderer.setClearColor(BLUR_CLEAR, 1)
    renderer.clear(true, true, false)
    this.floor.visible = false
    renderer.render(this.scene, this.camera)
    this.globe.visible = false
    this.floor.visible = true
    renderer.render(this.scene, this.camera)
    this.globe.visible = true
    // Frost is a surface of its own: left out, it takes the blur of what stands behind it, and before
    // an undrawn backdrop that is the reach of a neighbour, which comes and goes from frame to frame.
    for (const o of hidden) {
      const own = o.userData.inBlurMap as ((on: boolean) => void) | undefined
      if (!own) continue
      own(true)
      o.visible = true
      renderer.render(o, this.camera)
      o.visible = false
      own(false)
    }
    // A globe that is itself in focus is the front surface of the picture: what is seen in the glass
    // is seen at the glass, so nothing inside its outline is filled and its rim stays as it is. Seen
    // from close by through the near wall (the macro) the glass is far out of focus and no surface
    // of the picture, and the map keeps what stands behind it.
    const radius = (this.shell.shell.geometry as THREE.SphereGeometry).parameters.radius
    const near = Math.max(this.camera.position.distanceTo(u.uLensCentre.value) - radius, 1)
    if (pose.apertureMm * f.focalPx * Math.abs(1 / near - 1 / pose.focusMm) < fill.startPx) {
      this.keep.matrixAutoUpdate = false
      this.keep.matrixWorldAutoUpdate = false
      this.keep.matrix.copy(this.shell.shell.matrixWorld)
      this.keep.matrixWorld.copy(this.keep.matrix)
      renderer.render(this.keep, this.camera)
    }
    for (const o of hidden) o.visible = true
    u.uCoc.value.x = coc
    // The guide: the discs as the picture has them and the cover of the flakes afloat, whatever
    // stands before them. A flake that lies is drawn as a copy like the ground it lies on, so its
    // lobes are closed here (`uLying.y`, the flakes' own uniform) and the fill treats it as ground.
    const flakes = points.children.map((o) => (o as THREE.Mesh).material as THREE.ShaderMaterial)
    const alone: THREE.Material[] = [lights.material as THREE.Material, ...flakes]
    const tested = alone.map((m) => m.depthTest)
    for (const m of alone) m.depthTest = false
    const lying = [...new Set(flakes.map((m) => m.uniforms.uLying?.value as THREE.Vector4 | undefined))].filter((v): v is THREE.Vector4 => v !== undefined)
    const lobes = lying.map((v) => v.y)
    for (const v of lying) v.y = 0
    renderer.setRenderTarget(fill.guide)
    renderer.setClearColor(0x000000, 0)
    renderer.clear(true, false, false)
    u.uDiag.value = 0
    renderer.render(lights, this.camera)
    u.uDiag.value = viewCode('cover')
    renderer.render(points, this.camera)
    lying.forEach((v, i) => (v.y = lobes[i]!))
    alone.forEach((m, i) => (m.depthTest = tested[i]!))
    u.uDiag.value = 0
    Object.assign(renderer.info.render, drawn)
    renderer.setRenderTarget(target)
    fill.drawn = true
  }
}
