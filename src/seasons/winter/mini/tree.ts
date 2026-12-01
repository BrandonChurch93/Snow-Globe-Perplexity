import * as THREE from 'three'
import { config } from '../../../config'
import { COVER_GLSL, coverUniforms } from '../../../core/chunks/cover'
import { stageMaterial, stageShader } from '../../../core/materials'
import { geometry, prepareModel } from '../../../core/models'
import { texture } from '../../../core/textures'
import { haloGeometry, haloMaterial } from '../../../miniature/glow'
import { lampFlame } from '../../../miniature/roof'
import { crownCap, crownField, crownOffset, glowHook, glowing, limbs, pads, placeGeometry, placePoint, placing, prepareTrunk, treeTwinkle, trunkMaking, trunkSolid, type GlowLight } from '../../../miniature/trunk'
import { whole } from '../../../scene/steps'
import type { InnerLight, KitMoment, Vec3 } from '../../kit'
import { season, tones } from './palette'

type Shader = THREE.WebGLProgramParametersWithUniforms

const MODEL = 'winter/tree-crown.glb'
const NEEDLES = 'winter/tree-needles.srgb.tile.w1024.png'
const SPRIGS = 'winter/tree-sprigs.srgb.w512.png'
const SNOW = 'winter/tree-snow.srgb.tile.w1024.png'
const CYCLES = 5
const FLICKER = 0.14
const COVER_RISE = 0.12
const WARM: [number, number, number] = [1, 0.56, 0.33]
const GOLD: [number, number, number] = [1, 0.84, 0.52]
const BULB_GAIN = 16
const GLOW = { needles: { power: 46, reachMm: 0.62, star: 0.6 }, snow: { power: 1, reachMm: 1.6, star: 0.36 }, wood: { power: 14, reachMm: 1.7, star: 0.6 } }
const LAMP_ON_WOOD = { power: 160, reachMm: 14, wrap: -0.35 }
const LAMP_ON_SNOW = { power: 1.5, reachMm: 14, wrap: 0.6 }
const LAMP_SHIFT: Vec3 = [-3, 0, -5]
const FILL_ON_WOOD = { power: 1.3, reachMm: 1000, wrap: 0.4 }
/**
 * What the snow round the foot throws back onto the wood. The side of the stem turned from the lamp had the one far fill
 * and nothing else, on a bark that gives back a tenth of what falls on it, and stood black over white snow. Snow under an
 * open sky throws that sky's light up onto what stands in it: cool, strongest at the foot and gone by the boughs. Five
 * lights lie on the snow in an arc round the side turned from the lamp, `outMm` from the stem's axis and `upMm` over the
 * ground, each with its share of the power; their short reach makes the fall up the stem. On the lamp's side the wood
 * that faces the lamp has the lamp, beside which this is next to nothing; a groove there that faces away gets it too.
 */
const SNOW_ON_WOOD = { power: 32, reachMm: 7, wrap: 0.1, outMm: 9.5, upMm: 0.5, arcDeg: [-60, -30, 0, 35, 85], share: [0.65, 1, 1, 1, 1.2] }
const SNOW_LIGHT: [number, number, number] = [0.18, 0.36, 1]
const SKY_ON_SNOW = { power: 1.7, reachMm: 14, wrap: 0.15 }
const SKY_FROM: Vec3 = [20, 42, 7]
const FILL_FROM: Vec3 = [40, 20, 60]
const BARK: [number, number, number] = [0.1, 0.106, 0.078]
const SNOW_TINT: [number, number, number] = [1, 1.08, 1.2]
const NEEDLE_TINT: [number, number, number] = [0.9, 1.15, 2.2]
const NEEDLE_LIT = 'vec3(1.4, 1.0, 0.72)'
const LAMP_ON_NEEDLES = { power: 9, reachMm: 12, wrap: 0.1 }
const FILL_ON_NEEDLES = { power: 1.45, reachMm: 1000, wrap: 0.25, color: GOLD }
const FILL_ON_NEEDLES_FROM: Vec3 = [30, 80, 60]
// A bulb's glow and its pool take their depth from the bulb, not from the shell they are drawn on: the shell reaches a millimetre and more in front of its bulb, and a bulb behind a bough showed the shell's near corner through the wood as a bare square.
const HALO = { radiusMm: 0.58, strength: 1.0, hot: 12, pullMm: 0.6, flicker: FLICKER, cycles: CYCLES, depthOf: 'light' as const }
const POOL = { radiusMm: 1.15, strength: 0.04, hot: 0, pullMm: 0.9, flicker: FLICKER, cycles: CYCLES, depthOf: 'light' as const }
const POOL_EDGE: [number, number, number] = [0.7, 0.3, 0.06]
const POOL_CORE: [number, number, number] = [0.95, 0.56, 0.2]
const CLUMP = { coarse: 1.2, fine: 6.5, dark: 0.42, bright: 1.6, from: 0.38, to: 0.62, height: 1.2 }
const HALO_EDGE: [number, number, number] = [0.75, 0.36, 0.08]
const HALO_CORE: [number, number, number] = [1, 0.74, 0.4]
const AURA = { radiusMm: 2.6, strength: 0.2, flicker: 0.08, cycles: 3 }
const AURA_EDGE: [number, number, number] = [0.85, 0.5, 0.16]
const AURA_CORE: [number, number, number] = [1, 0.8, 0.46]
const FOG_DIM = { from: 0.5, to: 0.9, cap: 0.6 }
const STAR_LOCAL: Vec3 = [0.1, 45.75, 0.1]
const SPARKLE = { share: 0.006, perMm: 12, gain: 1.1 }
const EDGE_MM = 0.16
const EDGE_PER_MM = 10
const PORE_MM = 0.3
const PORE_SHADE = 0.72
const LUMP = { coarse: 0.42, fine: 1.2, height: 3.5, pit: 'vec3(0.76, 0.83, 0.93)', from: 0.25, to: 0.6 }
const STEM_LIGHTS: readonly Vec3[] = [[1.2, 12.5, 4.4], [-0.4, 19.5, 3.6], [0.2, 27, 3]]

/** A lamp is its glow alone. The bead of the model is left out of the picture: drawn at the bulb's full gain it showed through the thin rim of a small glow as a flat pale tile with straight edges. The diagnostic views keep it. */
const BEAD_MM = 0.165
/** The share of the bead's light that the picture held: the bead stood at many times white and the picture holds no more than white. At this share the summed light of a small lamp in the picture is what it was, measured at 3840 wide at the three quarters camera. */
const BEAD_SHOWN = 0.36
/** The bead's light that came through a glow of this size and showed, given to the glow's hot centre instead, so that a lamp stays as bright as it was. The hot centre is the 12th power of the glow's falloff, which sums to a 13th of the glow's disc. */
function beadLight(size: number, hot: number): number {
  const r2 = (HALO.radiusMm * size) ** 2
  let through = 0
  for (let k = 0; k < 32; k++) {
    const r = (BEAD_MM * (k + 0.5)) / 32
    const g = Math.max(0, 1 - (r * r) / r2)
    through += (1 - Math.min(1, g ** 3 * HALO.strength + g ** 12 * hot)) * r
  }
  return (BEAD_SHOWN * BULB_GAIN * 13 * 2 * through * (BEAD_MM / 32)) / (HALO.hot * r2)
}
/** Where a bough stands in front of a lamp, the lamp's glow ends softly at the wood: it fades out over `softMm` of clear air between the line of sight and the bough, each bough taken as a round bar `marginMm` thicker than it is and `reachMm` long to either side of the lamp. */
const NEAR_WOOD = { reachMm: 3, marginMm: 0.02, softMm: 0.1 }
const span = (a: Vec3, b: Vec3): number => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])
/** The two boughs nearest a place: each as the bar's two ends and its radius. */
function nearWood(p: Vec3): { from: number[]; to: number[] }[] {
  const found: { gap: number; from: number[]; to: number[] }[] = []
  for (const l of limbs) {
    let best: { gap: number; i: number; t: number; r: number } | null = null
    for (let i = 0; i + 1 < l.points.length; i++) {
      const a = l.points[i]!
      const b = l.points[i + 1]!
      const t = Math.min(1, Math.max(0, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1]) + (p[2] - a[2]) * (b[2] - a[2])) / Math.max(span(a, b) ** 2, 1e-9)))
      const r = l.radii[i]! + (l.radii[i + 1]! - l.radii[i]!) * t
      const gap = span(p, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]) - r
      if (!best || gap < best.gap) best = { gap, i, t, r }
    }
    if (!best) continue
    const a = l.points[best.i]!
    const b = l.points[best.i + 1]!
    const len = Math.max(span(a, b), 1e-6)
    const along = [(b[0] - a[0]) / len, (b[1] - a[1]) / len, (b[2] - a[2]) / len] as const
    const at = [a[0] + along[0] * len * best.t, a[1] + along[1] * len * best.t, a[2] + along[2] * len * best.t] as const
    let back = len * best.t
    for (let i = best.i; i > 0 && back < NEAR_WOOD.reachMm; i--) back += span(l.points[i - 1]!, l.points[i]!)
    let on = len * (1 - best.t)
    for (let i = best.i + 1; i + 1 < l.points.length && on < NEAR_WOOD.reachMm; i++) on += span(l.points[i]!, l.points[i + 1]!)
    back = Math.min(back, NEAR_WOOD.reachMm)
    on = Math.min(on, NEAR_WOOD.reachMm)
    found.push({ gap: best.gap, from: [at[0] - along[0] * back, at[1] - along[1] * back, at[2] - along[2] * back, best.r + NEAR_WOOD.marginMm], to: [at[0] + along[0] * on, at[1] + along[1] * on, at[2] + along[2] * on] })
  }
  return found.sort((x, y) => x.gap - y.gap).slice(0, 2)
}
function graft(src: string, at: string, add: string): string {
  if (!src.includes(at)) throw new Error(`winter's lamps: the glow's shader has no "${at}"`)
  return src.replace(at, at + add)
}
/** Winter's lamps alone: the glow's own material, with the soft end at the wood added to it here, so that no other season's glow is touched. */
function endAtWood(lamps: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>, at: readonly Vec3[]): void {
  const each = lamps.geometry.getAttribute('position').count / at.length
  const from = [new Float32Array(at.length * each * 4), new Float32Array(at.length * each * 4)]
  const to = [new Float32Array(at.length * each * 3), new Float32Array(at.length * each * 3)]
  at.forEach((p, k) => {
    const wood = nearWood(p)
    for (let j = 0; j < 2; j++) {
      for (let i = 0; i < each; i++) {
        from[j]!.set(wood[j]?.from ?? [0, 0, 0, -1e3], (k * each + i) * 4)
        to[j]!.set(wood[j]?.to ?? [0, 1, 0], (k * each + i) * 3)
      }
    }
  })
  lamps.geometry.setAttribute('aWoodA', new THREE.BufferAttribute(from[0]!, 4))
  lamps.geometry.setAttribute('aWoodB', new THREE.BufferAttribute(to[0]!, 3))
  lamps.geometry.setAttribute('aWoodC', new THREE.BufferAttribute(from[1]!, 4))
  lamps.geometry.setAttribute('aWoodD', new THREE.BufferAttribute(to[1]!, 3))
  const m = lamps.material
  m.vertexShader = graft(m.vertexShader, 'varying vec4 vHaloSize;', '\nattribute vec4 aWoodA;\nattribute vec3 aWoodB;\nattribute vec4 aWoodC;\nattribute vec3 aWoodD;\nvarying vec4 vWoodA;\nvarying vec3 vWoodB;\nvarying vec4 vWoodC;\nvarying vec3 vWoodD;\nvarying float vWoodDepth;')
  m.vertexShader = graft(
    m.vertexShader,
    'gl_Position.z = haloNear.z / haloNear.w * gl_Position.w;',
    `\nvWoodA = vec4((modelMatrix * vec4(aWoodA.xyz, 1.0)).xyz, aWoodA.w);\nvWoodB = (modelMatrix * vec4(aWoodB, 1.0)).xyz;\nvWoodC = vec4((modelMatrix * vec4(aWoodC.xyz, 1.0)).xyz, aWoodC.w);\nvWoodD = (modelMatrix * vec4(aWoodD, 1.0)).xyz;\nvWoodDepth = -haloAt.z * (1.0 - ${HALO.pullMm.toFixed(2)} * aHaloSize.x / length(haloAt));`,
  )
  m.fragmentShader = graft(
    m.fragmentShader,
    'varying vec4 vHaloSize;',
    `
varying vec4 vWoodA;
varying vec3 vWoodB;
varying vec4 vWoodC;
varying vec3 vWoodD;
varying float vWoodDepth;
float woodClear(vec4 from, vec3 to, vec3 p, vec3 sight, float near) {
  vec3 along = to - from.xyz;
  float len = max(length(along), 1e-4);
  along /= len;
  vec3 w = p - from.xyz;
  vec3 wp = w - along * dot(w, along);
  vec3 sp = sight - along * dot(sight, along);
  float t = max(near, -dot(wp, sp) / max(dot(sp, sp), 1e-5));
  vec3 pc = w - along * clamp(dot(w + t * sight, along), 0.0, len);
  return length(pc + max(near, -dot(pc, sight)) * sight) - from.w;
}`,
  )
  m.fragmentShader = graft(
    m.fragmentShader,
    'float a = clamp(body + spread, 0.0, 1.0);',
    `
  vec3 woodFore = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
  float woodScale = uLens.z < 0.5 || length(oc) < uLens.x * 1.0001 ? 1.0 : uLens.y;
  float woodNear = (dot(vStagePlaced - cameraPosition, woodFore) - vWoodDepth) / (max(dot(d, woodFore), 0.2) * woodScale);
  a *= smoothstep(0.0, ${NEAR_WOOD.softMm.toFixed(3)}, min(woodClear(vWoodA, vWoodB, vStageWorld, sight, woodNear), woodClear(vWoodC, vWoodD, vStageWorld, sight, woodNear)));`,
  )
}
const offset = crownOffset()
const star = placePoint(STAR_LOCAL)
const arrive = { value: 1 }
const bulbGain = { value: BULB_GAIN }
const twinkle = treeTwinkle()
const clock = { value: 0 }

export const innerLights: InnerLight[] = [
  ...pads.map((p, i): InnerLight => ({ at: [p.at[0], p.at[1] - 0.7 * p.size[1], p.at[2]], color: WARM, power: 0.16, reachMm: 4.5, flicker: FLICKER, cycles: CYCLES, phase: (0.13 + i * 0.381) % 1 })),
  ...STEM_LIGHTS.map((p, i): InnerLight => ({ at: placePoint(p), color: WARM, power: 0.16, reachMm: 4.5, flicker: FLICKER, cycles: CYCLES, phase: (0.52 + i * 0.29) % 1 })),
  { at: star, color: GOLD, power: 0.7, reachMm: 8, flicker: 0.08, cycles: 3, phase: 0.31 },
]

const TREE_GLSL = `
uniform float uTile;
uniform float uBump;
varying vec3 vTreeP;
varying vec3 vTreeN;
vec4 treeTri(sampler2D t, vec3 p, vec3 n) {
  vec3 w = pow(abs(n), vec3(4.0));
  w /= w.x + w.y + w.z;
  return texture2D(t, p.zy) * w.x + texture2D(t, p.xz) * w.y + texture2D(t, p.xy) * w.z;
}
float stageHash(vec3 p);
float treeNoise(vec3 p) {
  vec3 i = floor(p) + 4096.5;
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(stageHash(i), stageHash(i + vec3(1.0, 0.0, 0.0)), f.x);
  float b = mix(stageHash(i + vec3(0.0, 1.0, 0.0)), stageHash(i + vec3(1.0, 1.0, 0.0)), f.x);
  float c = mix(stageHash(i + vec3(0.0, 0.0, 1.0)), stageHash(i + vec3(1.0, 0.0, 1.0)), f.x);
  float d = mix(stageHash(i + vec3(0.0, 1.0, 1.0)), stageHash(i + vec3(1.0, 1.0, 1.0)), f.x);
  return mix(mix(a, b, f.y), mix(c, d, f.y), f.z);
}
vec3 treeBump(vec3 sx, vec3 sy, vec2 dh, vec3 n, float face) {
  vec2 len = max(vec2(length(sx), length(sy)), vec2(1e-5));
  vec2 d = clamp(dh * uBump / len, vec2(-2.0), vec2(2.0));
  sx /= len.x;
  sy /= len.y;
  vec3 r1 = cross(sy, n);
  vec3 r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  vec3 v = abs(det) * n - sign(det) * (d.x * r1 + d.y * r2);
  return dot(v, v) > 0.0 ? normalize(v) : n;
}
`

const TREE_VERT_PARS = 'varying vec3 vTreeP;\nvarying vec3 vTreeN;'
const TREE_VERT = 'vTreeP = position;\nvTreeN = normal;'
const TREE_SLOPES = 'vec3 treeSx = dFdx(-vViewPosition);\nvec3 treeSy = dFdy(-vViewPosition);\nvec2 treeDh = vec2(dFdx(treeH), dFdy(treeH));'
const TREE_BUMP = 'normal = treeBump(treeSx, treeSy, treeDh, normal, faceDirection);'

function needleHook(shader: Shader): void {
  glowHook(shader, twinkle, `material.diffuseContribution * ${NEEDLE_LIT}`)
  Object.assign(shader.uniforms, { uTile: { value: 1 / tileOf('needles') }, uBump: { value: 0.8 }, uSprigs: { value: texture(SPRIGS) } })
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nattribute vec2 uv1;\nvarying vec2 vCard;\n${TREE_VERT_PARS}`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>\nvCard = uv1;\n${TREE_VERT}`)
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${TREE_GLSL}\nuniform sampler2D uSprigs;\nvarying vec2 vCard;`)
    .replace(
      '#include <map_fragment>',
      `vec4 treeBody = treeTri(map, vTreeP * uTile, normalize(vTreeN));
      vec4 treeSprig = texture2D(uSprigs, vMapUv);
      bool treeCard = vCard.x > 0.5;
      vec4 treeC = treeCard ? treeSprig : treeBody;
      float treeClump = 0.65 * treeNoise(vTreeP * ${CLUMP.coarse.toFixed(2)} + 11.0) + 0.35 * treeNoise(vTreeP * ${CLUMP.fine.toFixed(2)} + 23.0);
      float treeH = dot(treeC.rgb, vec3(0.3, 0.6, 0.1)) + ${CLUMP.height.toFixed(2)} * treeClump;
      ${TREE_SLOPES}
      if (treeCard && treeC.a < 0.5) discard;
      vec3 treeOwn = pow(abs(treeC.rgb), vec3(2.5)) * 3.0;
      diffuseColor.rgb *= mix(vec3(dot(treeOwn, vec3(0.3, 0.6, 0.1))), treeOwn, 0.38) * mix(${CLUMP.dark.toFixed(2)}, ${CLUMP.bright.toFixed(2)}, smoothstep(${CLUMP.from.toFixed(2)}, ${CLUMP.to.toFixed(2)}, treeClump));`,
    )
    .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif (vCard.x > 0.5) normal *= faceDirection;')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${TREE_BUMP}`)
}

const SNOW_MAP = `vec3 treeN = normalize(vTreeN);
vec4 treeC = treeTri(map, vTreeP * uTile, treeN);
float treeLump = 0.75 * treeNoise(vTreeP * ${LUMP.coarse.toFixed(2)} + 31.0) + 0.25 * treeNoise(vTreeP * ${LUMP.fine.toFixed(2)} + 57.0);
float treeH = treeC.g + 0.6 * treeTri(map, vTreeP * uTile * 3.3 + 0.37, treeN).g + ${LUMP.height.toFixed(1)} * treeLump + 1.2 * treeNoise(vTreeP * 4.5 + 77.0);
${TREE_SLOPES}
float treeGlint = step(${(1 - SPARKLE.share).toFixed(4)}, stageHash(floor(vTreeP * ${SPARKLE.perMm.toFixed(1)}) + 4096.5));
diffuseColor.rgb *= mix(vec3(1.0), treeC.rgb, 0.3) * (0.76 + 0.24 * smoothstep(0.28, 0.6, treeNoise(vTreeP * 4.5 + 77.0))) * (1.0 + ${SPARKLE.gain.toFixed(2)} * treeGlint) * mix(${LUMP.pit}, vec3(1.12), smoothstep(${LUMP.from.toFixed(2)}, ${LUMP.to.toFixed(2)}, treeLump));`

function snowFragment(shader: Shader): void {
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${TREE_GLSL}`)
    .replace('#include <map_fragment>', SNOW_MAP)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${TREE_BUMP}`)
}

function snowHook(shader: Shader): void {
  glowHook(shader, twinkle)
  Object.assign(shader.uniforms, coverUniforms, { uTile: { value: 1 / tileOf('snow') }, uBump: { value: 0.16 } })
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${COVER_GLSL}\n${TREE_VERT_PARS}\nattribute vec2 uv1;\nvarying float vTreeEdge;`)
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>\n${TREE_VERT}\nvTreeEdge = uv1.x;\ntransformed += normalize(normal + vec3(0.0, 1.2, 0.0)) * (${COVER_RISE.toFixed(3)} * stageCover(position.xz) * smoothstep(-0.2, 0.6, normal.y));`,
    )
  snowFragment(shader)
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vTreeEdge;')
    .replace('vec3 treeN = normalize(vTreeN);', `float treePore = stageHash(floor(vTreeP * ${EDGE_PER_MM.toFixed(1)}) + 4096.5);\nif (vTreeEdge < ${EDGE_MM.toFixed(2)} * treePore) discard;\nvec3 treeN = normalize(vTreeN);`)
    .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\nif (vTreeEdge < ${EDGE_MM.toFixed(2)} * treePore + ${PORE_MM.toFixed(2)} * treePore * treePore * treePore) diffuseColor.rgb *= ${PORE_SHADE.toFixed(2)};`)
}

function arrivalHook(shader: Shader): void {
  glowHook(shader, twinkle)
  Object.assign(shader.uniforms, { uTile: { value: 1 / tileOf('arrival') }, uBump: { value: 0.22 }, uArrive: arrive })
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\nuniform float uArrive;\nattribute vec4 aBase;\n${TREE_VERT_PARS}`)
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>\n${TREE_VERT}\nfloat treeGrow = clamp(uArrive * 1.6 - aBase.w * 0.6, 0.0, 1.0);\ntransformed = mix(aBase.xyz, position, treeGrow * treeGrow * (3.0 - 2.0 * treeGrow));`,
    )
  snowFragment(shader)
}

function lightHook(shader: Shader): void {
  Object.assign(shader.uniforms, { uTwinkle: twinkle, uBulb: bulbGain })
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nvarying vec2 vBulb;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBulb = uv;')
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec4 uTwinkle;\nuniform float uBulb;\nvarying vec2 vBulb;')
    .replace('#include <color_fragment>', '#include <color_fragment>\nfloat treeLit = vColor.a;\nif (uDiag == 0 && treeLit > 0.5) discard;\nvec3 treeTint = diffuseColor.rgb;\ndiffuseColor.rgb *= 1.0 - 0.8 * treeLit;')
    .replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\ntotalEmissiveRadiance = treeTint * treeLit * uBulb * uTwinkle.z * (1.0 + uTwinkle.y * sin(6.2831853 * (uTwinkle.x + vBulb.x)));',
    )
    .replace(
      '#include <dithering_fragment>',
      `#include <dithering_fragment>\n#ifdef STAGE_INSIDE\ngl_FragColor.rgb = mix(gl_FragColor.rgb, min(gl_FragColor.rgb, vec3(${FOG_DIM.cap.toFixed(2)})), smoothstep(${FOG_DIM.from.toFixed(2)}, ${FOG_DIM.to.toFixed(2)}, stageVeil(vStageAux.x)));\n#endif`,
    )
}

const v3 = (c: readonly number[]): string => `vec3(${c[0]!.toFixed(3)}, ${c[1]!.toFixed(3)}, ${c[2]!.toFixed(3)})`

function auraMaterial(part: string): THREE.ShaderMaterial {
  return stageShader({
    part,
    standIn: false,
    inside: true,
    change: 'light',
    uniforms: { uClock: clock },
    params: { side: THREE.FrontSide, transparent: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor, depthWrite: false },
    vertexPars: 'attribute vec4 aHalo;\nvarying vec4 vHalo;',
    vertexMain: 'vHalo = vec4((modelMatrix * vec4(aHalo.xyz, 1.0)).xyz, aHalo.w);',
    fragment: `
uniform float uClock;
varying vec4 vHalo;
void main() {
  if (uDiag != 0) discard;
  float c = stageChange();
  if (stageGone(c)) discard;
  #ifdef STAGE_INSIDE
  if (stageOutside()) discard;
  #endif
  vec3 d = normalize(vStagePlaced - cameraPosition);
  vec3 oc = cameraPosition - uLensCentre;
  float b = dot(oc, d);
  float h = b * b - dot(oc, oc) + uLens.x * uLens.x;
  vec3 sight = normalize(cameraPosition + d * (-b - sqrt(max(h, 0.0))) - vStageWorld);
  vec3 off = cross(sight, vStageWorld - vHalo.xyz);
  float g = max(0.0, 1.0 - dot(off, off) / ${(AURA.radiusMm * AURA.radiusMm).toFixed(3)});
  float beat = 1.0 + ${AURA.flicker.toFixed(3)} * sin(6.2831853 * (${AURA.cycles.toFixed(1)} * uClock + vHalo.w));
  gl_FragColor = vec4(mix(${v3(AURA_EDGE)}, ${v3(AURA_CORE)}, g), g * g * ${AURA.strength.toFixed(3)} * beat * (1.0 - stageVeil(vStageAux.x)));
}
`,
  })
}

const tileOf = (name: string): number => (geometry(MODEL, name).userData.extras as { tileMm: number }).tileMm

function bulbs(on: { power: number; reachMm: number; star: number }): GlowLight[] {
  const list = (geometry(MODEL, 'lights').userData.extras as { bulbs: number[] }).bulbs
  const out: GlowLight[] = []
  for (let i = 0; i < list.length; i += 4) out.push({ at: placePoint([list[i]!, list[i + 1]!, list[i + 2]!]), color: WARM, power: on.power, reachMm: on.reachMm, phase: list[i + 3]! })
  out.push({ at: star, color: GOLD, power: on.star, reachMm: 3, phase: 0.31 })
  return out
}

function lampOn(on: { power: number; reachMm: number; wrap: number }): GlowLight {
  const flame = lampFlame()
  return { at: [flame[0] + LAMP_SHIFT[0], flame[1] + LAMP_SHIFT[1], flame[2] + LAMP_SHIFT[2]], color: tones.lampLight, ...on, phase: 0.1 }
}

function snowOnWood(): GlowLight[] {
  const foot = placePoint([0, 0, 0])
  const lamp = lampOn(LAMP_ON_WOOD).at
  const away = Math.atan2(foot[2] - lamp[2], foot[0] - lamp[0])
  return SNOW_ON_WOOD.arcDeg.map((deg, i) => {
    const a = away + (deg * Math.PI) / 180
    return { at: placePoint([SNOW_ON_WOOD.outMm * Math.cos(a), SNOW_ON_WOOD.upMm, SNOW_ON_WOOD.outMm * Math.sin(a)]), color: SNOW_LIGHT, power: SNOW_ON_WOOD.power * SNOW_ON_WOOD.share[i]!, reachMm: SNOW_ON_WOOD.reachMm, wrap: SNOW_ON_WOOD.wrap, phase: 0.6 }
  })
}

const onSnow = (): GlowLight[] => [...bulbs(GLOW.snow), lampOn(LAMP_ON_SNOW), { at: placePoint(SKY_FROM), color: tones.sheen, ...SKY_ON_SNOW, phase: 0.6 }]

function* placedInSteps(name: string, lit: readonly GlowLight[]): Generator<void, THREE.BufferGeometry> {
  const g = yield* placing(geometry(MODEL, name))
  yield* glowing(g, lit)
  return g
}

const placed = (name: string, lit: readonly GlowLight[]): THREE.BufferGeometry => whole(placedInSteps(name, lit))

function solidMesh(g: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(g, m)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

export async function prepare(): Promise<void> {
  await Promise.all([prepareTrunk(), prepareModel(MODEL)])
}

export function* making(): Generator<void, THREE.Object3D> {
  const part = `miniature-${season}`
  const needles = stageMaterial({ part, standIn: false, inside: true, miniature: true, change: 'miniature', map: texture(NEEDLES), color: new THREE.Color(NEEDLE_TINT[0], NEEDLE_TINT[1], NEEDLE_TINT[2]), vertexColors: true, roughness: 0.88, side: THREE.DoubleSide, hook: needleHook, key: 'tree-needles' })
  const snow = stageMaterial({ part, standIn: false, inside: true, miniature: true, change: 'miniature', map: texture(SNOW), color: new THREE.Color(SNOW_TINT[0], SNOW_TINT[1], SNOW_TINT[2]), vertexColors: true, roughness: 0.8, hook: snowHook, key: 'tree-snow' })
  const fill: GlowLight = { at: placePoint(FILL_FROM), color: tones.sheen, ...FILL_ON_WOOD, phase: 0.6 }
  const all = new THREE.Group()
  const trunk = yield* trunkMaking(part, twinkle, [...bulbs(GLOW.wood), lampOn(LAMP_ON_WOOD), fill, ...snowOnWood()], BARK)
  yield
  const crown = solidMesh(yield* placedInSteps('needles', [...bulbs(GLOW.needles), lampOn(LAMP_ON_NEEDLES), { ...fill, ...FILL_ON_NEEDLES, at: placePoint(FILL_ON_NEEDLES_FROM) }]), needles)
  yield
  return all.add(trunk, crown, solidMesh(yield* placedInSteps('snow', onSnow()), snow))
}

export function lights(): THREE.Object3D {
  const part = `light-${season}`
  const m = stageMaterial({ part, standIn: false, inside: true, miniature: true, change: 'light', vertexColors: true, roughness: 0.35, metalness: 0.2, hook: lightHook, key: 'tree-lights' })
  const mesh = new THREE.Mesh(placeGeometry(geometry(MODEL, 'lights')), m)
  mesh.castShadow = false
  mesh.receiveShadow = false
  const at = bulbs(GLOW.wood).slice(0, -1).map((b) => b.at)
  const part01 = (v: number): number => v - Math.floor(v)
  const pools = new THREE.Mesh(haloGeometry(at, POOL.radiusMm, at.map((_, i) => ({ size: 0.8 + 0.4 * part01(i * 0.7548 + 0.4), rest: 1, hot: 0, bloom: 1 }))), haloMaterial(part, POOL_EDGE, POOL_CORE, POOL, clock))
  pools.renderOrder = 3
  const lamps = at.map((_, i) => {
    const size = 0.6 + 0.9 * part01(i * 0.618 + 0.17) ** 4
    const hot = 0.45 + 0.55 * part01(i * 0.7548 + 0.4)
    return { size, rest: 1, hot: hot + beadLight(size, hot), bloom: 1 }
  })
  const halos = new THREE.Mesh(haloGeometry(at, HALO.radiusMm, lamps), haloMaterial(part, HALO_EDGE, HALO_CORE, HALO, clock))
  halos.renderOrder = 3
  endAtWood(halos, at)
  const aura = new THREE.Mesh(haloGeometry([star], AURA.radiusMm), auraMaterial(part))
  aura.renderOrder = 3
  return new THREE.Group().add(mesh, pools, halos, aura)
}

export function arrival(): THREE.Object3D {
  const g = placed('arrival', onSnow())
  const base = g.getAttribute('tangent')
  const out = new Float32Array(base.count * 4)
  for (let i = 0; i < base.count; i++) {
    const p = placePoint([base.getX(i), base.getY(i), base.getZ(i)])
    out.set([p[0], p[1], p[2], base.getW(i)], i * 4)
  }
  g.deleteAttribute('tangent')
  g.setAttribute('aBase', new THREE.BufferAttribute(out, 4))
  const m = stageMaterial({ part: `arrival-${season}`, standIn: false, inside: true, miniature: true, change: 'arrival', map: texture(SNOW), color: new THREE.Color(SNOW_TINT[0], SNOW_TINT[1], SNOW_TINT[2]), vertexColors: true, roughness: 0.82, hook: arrivalHook, key: 'tree-arrival' })
  return solidMesh(g, m)
}

export function solid(x: number, y: number, z: number): number {
  const lx = x - offset[0]
  const ly = y - offset[1]
  const lz = z - offset[2]
  return Math.min(trunkSolid(x, y, z), crownField(lx, ly, lz), crownCap(lx, ly, lz))
}

export function update(moment: KitMoment): void {
  twinkle.value.set((CYCLES * moment.time) / moment.period, FLICKER, 1, 0)
  clock.value = (((moment.time / moment.period) % 1) + 1) % 1
  const t = Number.isFinite(moment.sinceLanding) ? Math.min(1, Math.max(0, moment.sinceLanding / config.states.restSeconds)) : 1
  arrive.value = t * t * (3 - 2 * t)
}
