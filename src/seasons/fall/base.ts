import * as THREE from 'three'
import { lightUniforms } from '../../core/chunks/light'
import { baseRoom, stageMaterial, stageShader, type Rgb } from '../../core/materials'
import { geometry, prepareModel } from '../../core/models'
import { stream } from '../../core/rng'
import { texture } from '../../core/textures'
import { ROOM_GLSL, roomUniforms } from '../../scene/room'
import type { KitMoment } from '../kit'

export const season = 'fall'
export const main: Rgb = [0.03, 0.03, 0.034]

const PART = 'base-fall'
const MODEL = 'fall/base-fall.glb'
const map = (name: string) => texture(`fall/base-${name}.png`)

export const FACE_COUNT = 7
export interface Face {
  az: number
  h: number
  rad: number
  tall: number
  cell: number
  r: number
  seen: boolean
}
interface FaceExtras {
  faces: Face[]
  faceRange: number
}

// The candles. On the landing each wick catches (`catchSeconds`): its light eases up to `ember` of the whole, a little
// over it at first, and from then on never falls under `floor` of that ember (a lit face does not go out again; the
// tremble that fades is small). Then each face takes (`takeSeconds`): it eases up by `flare` of what is left over a
// few `flareSeconds`, and creeps to the whole of it over `creepSeconds`. Both rises start with no slope, so no frame
// jumps. The three a viewer faces never light in the order they stand: the middle one, then the right, then the left,
// at uneven gaps. All three are alight half a second after the landing, because that is the moment of the approved
// shake image, which shows them lit; the four behind follow over the next three seconds in a shuffled order (the
// arrival's spread). The slab's reflections and pools read the same levels (`faceUniforms.uFaceGlow`).
const LIGHT = {
  catchSeconds: [0.16, 0.04, 0.09, 0.6, 1.9, 0.3, 1.0],
  takeSeconds: [0.36, 0.18, 0.27, 1.1, 2.5, 0.8, 1.6],
  ember: 0.42,
  floor: 0.92,
  flare: 0.7,
  flareSeconds: 0.06,
  creepSeconds: 0.9,
}
const CANDLE: Rgb = [1, 0.36, 0.045]

export const faceUniforms = {
  uFaceAt: { value: [] as THREE.Vector3[] },
  uFaceOut: { value: [] as THREE.Vector4[] },
  uFaceGlow: { value: [] as number[] },
  uFaceCol: { value: new THREE.Color(...CANDLE) },
}
const baseUniforms = {
  uBaseFloor: { value: new THREE.Color() },
  uBaseKeyDir: { value: new THREE.Vector3(0, 1, 0) },
  uBaseKeyCol: { value: new THREE.Color() },
  uBaseRimDir: { value: new THREE.Vector3(0, 1, 0) },
  uBaseRimCol: { value: new THREE.Color() },
  uBaseSky: { value: new THREE.Color() },
}
const FLOOR_SHARE = 0.1
// The brambles' tones, measured against the approved image in boxes at the review tier.
const BRAMBLE = { ALBEDO: 0.4, SPILL: 14, RIM: 0.1, RIM_FRONT: 0, KEY: 0.02, CARD: 0.2, CARD_FRONT: 0, WARM: 0.3, WARM_FRONT: 0, WARM_WEST: 55, CARD_WEST: 36, TOP: 0, BARK: 0.7, LIFT: 0.005, LIFT_WEST: 75, FILL: 0.08, SOFT: 1.18, SOFT_EAST: 8, KNOB: 9, FISSURE: 1.8, BODY: 5, THORN: 0.2, SHEAF: 2.2 }
const DRUM_SHEEN = 1.6
const DRUM_FOLD = 3.5
const DRUM_CRINKLE = 0.8
const DRUM_GRAIN = 3.5
const WALL = { CELLS: 34, TALL: 6.6, WARP: 0.7, SEAM: 0.13, FACET: 0.4, DOME: 0.15, ROLL: 0.8, DARK: 0.12, GLOSS: 0.6, GLOSS_POW: 40, COPPER: 0.3, BARK_DARK: 0.2, CREASE_WIDE: 0.08, CREASE_DARK: 0.4, CREASE_TILT: 0.4, WEST: 0.1 }
const PUMPKIN_BODY = 0.042
const IRON_PARS = `${Object.entries(BRAMBLE).map(([k, v]) => `#define BRAMBLE_${k} ${v.toFixed(3)}`).join('\n')}\n#define DRUM_SHEEN ${DRUM_SHEEN.toFixed(3)}\n#define DRUM_FOLD ${DRUM_FOLD.toFixed(3)}\n#define DRUM_CRINKLE ${DRUM_CRINKLE.toFixed(3)}\n#define DRUM_GRAIN ${DRUM_GRAIN.toFixed(3)}\n${Object.entries(WALL).map(([k, v]) => `#define WALL_${k} ${v.toFixed(3)}`).join('\n')}`
const flicker: { a: number; b: number; c: number }[] = []
let faceList: Face[] = []
export const faces = (): Face[] => faceList
export const faceGlow = (): number[] => faceUniforms.uFaceGlow.value

const VERT_PARS = `
#ifndef USE_UV1
attribute vec2 uv1;
#endif
#ifndef USE_COLOR
attribute vec3 color;
#endif
varying vec3 vBasePos;
varying vec3 vBaseNormal;
varying vec3 vBasePaint;
varying vec2 vBaseUv1;
`

const VERT_MAIN = `
vBasePos = position;
vBaseNormal = normal;
vBasePaint = color;
vBaseUv1 = uv1;
`

const NOISE = `
float baseHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float baseNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(baseHash(i), baseHash(i + vec3(1.0, 0.0, 0.0)), f.x);
  float b = mix(baseHash(i + vec3(0.0, 1.0, 0.0)), baseHash(i + vec3(1.0, 1.0, 0.0)), f.x);
  float c = mix(baseHash(i + vec3(0.0, 0.0, 1.0)), baseHash(i + vec3(1.0, 0.0, 1.0)), f.x);
  float d = mix(baseHash(i + vec3(0.0, 1.0, 1.0)), baseHash(i + vec3(1.0, 1.0, 1.0)), f.x);
  return mix(mix(a, b, f.y), mix(c, d, f.y), f.z);
}
`

const FRAG_PARS = `
uniform sampler2D uBaseDetail;
uniform vec3 uBaseFloor;
uniform vec3 uBaseRimDir;
uniform vec3 uBaseRimCol;
uniform vec3 uFaceAt[${FACE_COUNT}];
uniform vec4 uFaceOut[${FACE_COUNT}];
uniform float uFaceGlow[${FACE_COUNT}];
uniform vec3 uFaceCol;
uniform mat3 normalMatrix;
varying vec3 vBasePos;
varying vec3 vBaseNormal;
varying vec3 vBasePaint;
varying vec2 vBaseUv1;
${ROOM_GLSL}
${NOISE}
float baseFold(vec3 p) {
  vec3 q = vec3(p.x, p.y * 1.0, p.z);
  float w = baseNoise(q * 0.09 + 13.0);
  float a = baseNoise(q * 0.21 + vec3(w, w * 0.7, w) * 2.2 + 7.0);
  float b = baseNoise(q * 0.47 + vec3(w, 0.0, -w) * 0.9 + 29.0);
  return abs(2.0 * a - 1.0) * 0.72 + abs(2.0 * b - 1.0) * 0.28;
}
float baseCrinkle(vec3 p) {
  vec3 q = vec3(p.x, p.y * 0.8, p.z);
  float w = baseNoise(q * 0.3 + 51.0);
  float a = baseNoise(q * 0.75 + vec3(w, -w, w) * 1.3 + 3.0);
  float b = baseNoise(q.zxy * 1.35 + vec3(-w, w, w) * 0.8 + 43.0);
  return abs(2.0 * a - 1.0) * 0.65 + abs(2.0 * b - 1.0) * 0.35;
}
// The lumps of the wall: the way to the middle of the nearest lump, how far the next one is, and the lump's own number.
vec4 baseLump(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float first = 8.0;
  float next = 8.0;
  vec2 to = vec2(0.0);
  float id = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec3 cell = vec3(mod(i.x + g.x, ${WALL.CELLS.toFixed(1)}), i.y + g.y, 3.0);
      vec2 r = g + 0.15 + 0.7 * vec2(baseHash(cell), baseHash(cell + vec3(0.0, 0.0, 14.0))) - f;
      float d = dot(r, r);
      if (d < first) {
        next = first;
        first = d;
        to = r;
        id = baseHash(cell + vec3(0.0, 0.0, 31.0));
      } else if (d < next) {
        next = d;
      }
    }
  }
  return vec4(to, sqrt(next) - sqrt(first), id);
}
vec2 baseSlope(vec2 rg) {
  vec2 n = rg * 2.0 - 1.0;
  return n / sqrt(max(1.0 - dot(n, n), 0.05));
}
vec3 baseBend(vec2 slope) {
  vec3 n0 = normalize(vBaseNormal);
  vec3 t0 = vec3(vBasePos.z, 0.0, -vBasePos.x);
  t0 = normalize(t0 - n0 * dot(t0, n0) + vec3(1e-5, 0.0, 0.0));
  vec3 b0 = cross(n0, t0);
  return normalize(n0 + t0 * slope.x + b0 * slope.y);
}
`

const BEND = `
vec3 baseObjectNormal = baseBend(baseTilt);
normal = normalize(normalMatrix * baseObjectNormal);
#ifdef DOUBLE_SIDED
normal *= faceDirection;
#endif
`

// What the room gives a surface of the base, and the candle light of the faces: each face is a small lamp that shines
// outward from its openings on whatever stands near it.
const SHADE = `
{
  #ifndef STAGE_LIGHT_DONE
  vec3 baseMirror = reflect(-geometryViewDir, geometryNormal);
  vec3 baseAway = inverseTransformDirection(baseMirror, viewMatrix);
  float baseRough = material.roughness;
  vec3 baseSeen = stageRoomSoft(baseAway, baseRough);
  if (baseRough < 0.62) baseSeen += stageRoomLights(baseAway, 0.002 + 0.5 * baseRough * baseRough) * (1.0 - baseRough / 0.62);
  baseSeen += uBaseFloor * (2.0 * smoothstep(0.05, -0.45, baseAway.y));
  reflectedLight.indirectSpecular += baseSeen * EnvironmentBRDF(geometryNormal, geometryViewDir, material.specularColorBlended, material.specularF90, baseRough);
  #endif
  reflectedLight.indirectDiffuse *= baseAo;
  reflectedLight.indirectSpecular *= baseAo;
  reflectedLight.directDiffuse *= mix(1.0, baseAo, 0.6);
  reflectedLight.directSpecular *= mix(1.0, baseAo, 0.8);
  vec3 candleLit = vec3(0.0);
  vec3 candleShine = vec3(0.0);
  for (int i = 0; i < ${FACE_COUNT}; i++) {
    vec3 candleTo = uFaceAt[i] - vBasePos;
    float candleFar = length(candleTo);
    vec3 candleL = candleTo / max(candleFar, 0.01);
    vec3 candleOut = vec3(uFaceOut[i].x, 0.0, uFaceOut[i].y);
    float candleCone = smoothstep(-0.25, 0.5, dot(-candleL, candleOut));
    float candleFall = uFaceGlow[i] * candleCone * uFaceOut[i].z * uFaceOut[i].z / (candleFar * candleFar + 0.35 * uFaceOut[i].z * uFaceOut[i].z) * mix(1.0, exp(-max(candleFar - uFaceOut[i].z, 0.0) / (0.8 * uFaceOut[i].z)), baseNear);
    vec3 candleV = normalize(normalMatrix * candleL);
    float candleN = dot(geometryNormal, candleV);
    candleLit += candleFall * clamp(candleN * (1.0 - baseWrap) + baseWrap, 0.0, 1.0);
    candleShine += candleFall * pow(max(dot(geometryNormal, normalize(candleV + geometryViewDir)), 0.0), mix(90.0, 6.0, material.roughness)) * smoothstep(-0.1, 0.2, candleN);
  }
  reflectedLight.directDiffuse += uFaceCol * candleLit * material.diffuseContribution * (baseCandle * mix(0.5, 1.0, baseAo));
  reflectedLight.directSpecular += uFaceCol * candleShine * material.specularColorBlended * (baseCandle * 3.0 * mix(0.4, 1.0, baseAo));
}
`

type Shader = THREE.WebGLProgramParametersWithUniforms

interface Stages {
  pars?: string
  paint: string
  rough: string
  tilt: string
  bent?: string
  after: string
}

function hookOf(uniforms: Record<string, THREE.IUniform>, at: Stages): (shader: Shader) => void {
  return (shader) => {
    Object.assign(shader.uniforms, roomUniforms, faceUniforms, baseUniforms, uniforms)
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_MAIN}`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}\n${at.pars ?? ''}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${at.paint}`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${at.rough}`)
      .replace('#include <normal_fragment_maps>', `${at.tilt}\n${BEND}\n${at.bent ?? ''}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${at.after}`)
  }
}

// The ring of thorns: the drum under it, the vines, the sheaf of fibres and the thorns. The paint of a vertex is its
// shade, its kind (0 the drum, a half the vines, 0.65 the fibres, 1 the thorns) and how far along a thorn it is, or a
// vine's radius over 2.5 mm. Vines are matt black bark under a soft broad grey light, beaded warm at the left; the
// fibres are lit gold along their whole length. The drum is black rock in lumps under a fine
// grain, and bark behind the sheaf.
const IRON_PAINT = `
float baseAo = vBasePaint.x * mix(0.2, 1.0, smoothstep(39.6, 38.9, vBasePos.y)) * mix(mix(0.2, 1.0, smoothstep(2.0, 24.0, vBasePos.y)), 1.0, max(smoothstep(-18.0, -44.0, vBasePos.x), 0.5 * smoothstep(24.0, 46.0, vBasePos.x)));
float baseKind = vBasePaint.y;
float baseThorn = step(0.75, baseKind);
float baseDrum = 1.0 - step(0.25, baseKind);
float baseStrand = (1.0 - baseThorn) * (1.0 - baseDrum);
float baseFibre = step(0.58, baseKind) * baseStrand;
float wallTurn = dot(vBasePos.xz, vBasePos.xz) > 0.0 ? atan(vBasePos.x, vBasePos.z) : 0.0;
vec4 lump = baseLump(vec2(wallTurn * (WALL_CELLS / 6.2831853), vBasePos.y / WALL_TALL) + (vec2(baseNoise(vBasePos * 0.16 + 5.0), baseNoise(vBasePos * 0.16 + 37.0)) - 0.5) * WALL_WARP);
float lumpOn = smoothstep(0.0, WALL_SEAM, lump.z);
// Creases cross the lumps: each plane between them leans its own way and the crease itself is dark.
vec4 crease = baseLump(vec2(wallTurn * (WALL_CELLS * 2.0 / 6.2831853) + 0.37, vBasePos.y * 2.0 / WALL_TALL + 0.61) + (vec2(baseNoise(vBasePos * 0.4 + 51.0), baseNoise(vBasePos * 0.4 + 73.0)) - 0.5) * 0.5);
float creaseOn = smoothstep(0.0, WALL_CREASE_WIDE, crease.z);
float creaseTurn = 6.2831853 * fract(crease.w * 9.13);
float lumpShade = mix(mix(0.7, WALL_DARK, smoothstep(0.0, 30.0, vBasePos.x)), 1.0, lumpOn) * mix(1.0, mix(WALL_CREASE_DARK, 1.0, creaseOn), smoothstep(8.0, 46.0, vBasePos.x));
float lumpTurn = 6.2831853 * fract(lump.w * 7.31);
vec2 lumpTilt = (vec2(cos(lumpTurn), sin(lumpTurn)) * ((0.3 + 0.7 * fract(lump.w * 3.7)) * WALL_FACET) - lump.xy * (WALL_DOME + WALL_ROLL * (1.0 - lumpOn)) + vec2(cos(creaseTurn), sin(creaseTurn)) * ((0.2 + 0.8 * fract(crease.w * 5.3)) * WALL_CREASE_TILT)) * baseDrum;
float baseBlotch = baseNoise(vBasePos * 0.35) * 0.6 + baseNoise(vBasePos * 1.3) * 0.4;
vec3 foldT = normalize(vec3(vBasePos.z, 0.0, -vBasePos.x) + vec3(1e-5, 0.0, 0.0));
float foldHere = baseFold(vBasePos);
float foldOn = baseFold(vBasePos + foldT * 0.4);
float foldUp = baseFold(vBasePos + vec3(0.0, 0.4, 0.0));
float crinkleHere = baseCrinkle(vBasePos);
float crinkleOn = baseCrinkle(vBasePos + foldT * 0.16);
float crinkleUp = baseCrinkle(vBasePos + vec3(0.0, 0.16, 0.0));
float grainHere = baseNoise(vBasePos * 4.60 + 11.0);
float grainOn = baseNoise((vBasePos + foldT * 0.090) * 4.60 + 11.0);
float grainUp = baseNoise((vBasePos + vec3(0.0, 0.090, 0.0)) * 4.60 + 11.0);
// The crease of a fold is dark and dull, its back takes the sheen.
float baseScale = max(1.0 - smoothstep(0.0, 0.22, foldHere), 0.35 * (1.0 - smoothstep(0.0, 0.16, crinkleHere))) * baseDrum;
diffuseColor.rgb = mix(mix(vec3(0.028, 0.03, 0.034), vec3(0.05, 0.046, 0.044), baseBlotch), mix(vec3(0.022, 0.031, 0.046), vec3(0.036, 0.05, 0.074), baseBlotch) * vec3(0.9, 1.0, 1.0), baseDrum) * mix(1.0, 0.55, baseScale) * mix(BRAMBLE_ALBEDO * mix(1.0, 0.5, baseThorn), 0.6, baseDrum);
float baseRust = smoothstep(0.62, 0.85, baseNoise(vBasePos * 0.9 + 7.0)) * baseDrum * 0.1;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.05, 0.028), baseRust);
// The leather of the drum is black where the key from the right does not reach it.
float baseDim = mix(1.0, mix(0.32, 1.0, smoothstep(-16.0, 42.0, vBasePos.x)), baseDrum);
// Behind the sheaf the wall is bark: upright ridges, dark between them, that the lamps light copper.
float wallWest = baseDrum * smoothstep(-16.0, -34.0, vBasePos.x);
float wallLean = wallTurn + (baseNoise(vec3(wallTurn * 12.0, vBasePos.y * 0.25, 41.0)) - 0.5) * 0.03;
float wallBark = baseNoise(vec3(wallLean * 210.0, vBasePos.y * 0.35, 9.0)) * 0.55 + baseNoise(vec3(wallLean * 80.0, vBasePos.y * 0.16, 27.0)) * 0.45;
diffuseColor.rgb *= baseDim * mix(1.0, lumpShade, baseDrum) * mix(1.0, mix(WALL_BARK_DARK, 0.5, smoothstep(0.35, 0.5, wallBark)), wallWest);
float baseWrap = 0.1;
float baseNear = 1.0 - baseDrum;
float baseCandle = 1.0 / baseDim;
vec2 fibreAt = vec2(vBaseUv1.x * 8.0, vBaseUv1.y * 12.0);
float fibreHere = baseNoise(vec3(fibreAt, 5.0)) * 0.55 + baseNoise(vec3(fibreAt * vec2(2.3, 3.1), 9.0)) * 0.45;
float fibreNext = baseNoise(vec3(fibreAt + vec2(0.0, 0.25), 5.0)) * 0.55 + baseNoise(vec3((fibreAt + vec2(0.0, 0.25)) * vec2(2.3, 3.1), 9.0)) * 0.45;
float fibreOn = baseNoise(vec3(fibreAt + vec2(0.25, 0.0), 5.0)) * 0.55 + baseNoise(vec3((fibreAt + vec2(0.25, 0.0)) * vec2(2.3, 3.1), 9.0)) * 0.45;
float knobHere = baseNoise(vBasePos * 0.6 + 71.0);
float knobOn = baseNoise((vBasePos + foldT * 0.2) * 0.6 + 71.0);
float knobUp = baseNoise((vBasePos + vec3(0.0, 0.2, 0.0)) * 0.6 + 71.0);
vec2 barkAt = vec2(vBaseUv1.x * 3.0, vBaseUv1.y * 26.0 + vBaseUv1.x * 5.0);
float barkHere = baseNoise(vec3(barkAt, 61.0)) * 0.65 + baseNoise(vec3(barkAt * vec2(1.3, 2.1), 83.0)) * 0.35;
float barkNext = baseNoise(vec3(barkAt + vec2(0.0, 0.2), 61.0)) * 0.65 + baseNoise(vec3((barkAt + vec2(0.0, 0.2)) * vec2(1.3, 2.1), 83.0)) * 0.35;
float barkCut = smoothstep(0.36, 0.58, barkHere);
float barkHold = smoothstep(-28.0, -50.0, vBasePos.x);
// The bark breaks the warm light of a vine into dashes that lie along it, and from close each dash is combed by the
// bark's fibres. Both are laid out in the vine's own lengths (mm along it, mm round it), never in the room's, so no
// grain of the noise shows as a shape; a fibre that falls below a pixel fades to its mean, so nothing flickers.
vec2 barkMm = vec2(vBaseUv1.x * 16.0, vBaseUv1.y * 8.0);
float barkNear = 1.0 - smoothstep(0.03, 0.09, fwidth(barkMm.y));
float barkDash = smoothstep(mix(0.44, 0.30, barkNear), mix(0.66, 0.78, barkNear), 0.6 * baseNoise(vec3(barkMm.x * 1.5, barkMm.y * 3.4 + barkMm.x * 0.5, 19.0)) + 0.4 * baseNoise(vec3(barkMm.x * 3.6, barkMm.y * 6.3 - barkMm.x * 1.1, 47.0)));
float barkComb = smoothstep(0.50, 0.64, 0.6 * baseNoise(vec3(barkMm.x * 1.2, barkMm.y * 15.0 + barkMm.x * 0.6, 71.0)) + 0.4 * baseNoise(vec3(barkMm.x * 3.0, barkMm.y * 26.0 - barkMm.x * 1.0, 5.0))) / 0.3378;
float barkBead = mix(0.7161, 0.6595, barkNear) * barkDash * mix(1.0, barkComb, barkNear);
float barkLine = (0.3 + 0.9 * smoothstep(0.36, 0.62, barkHere)) * (0.12 + 2.3 * barkBead) * mix(0.55, 1.0, smoothstep(3.0, 12.0, vBasePos.y)) * (1.0 - baseFibre);
diffuseColor.rgb *= mix(1.0, (0.8 + 0.4 * fibreHere) * (0.7 + 0.6 * knobHere) * mix(1.0, 0.5 + 0.8 * barkCut, barkHold), baseStrand);
// The candles spill on the wood that stands beside a face.
baseCandle = mix(baseCandle, mix(BRAMBLE_SPILL, 0.6 * BRAMBLE_SPILL, baseThorn), 1.0 - baseDrum) * (1.0 - 0.9 * baseFibre);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.028, 0.016), baseFibre);
`
const IRON_ROUGH = `
roughnessFactor = clamp(mix(0.78 + 0.14 * fibreHere, 0.74 + 0.14 * baseScale + 0.2 * baseRust, baseDrum), 0.18, 1.0);
metalnessFactor = mix(0.2, mix(0.85, 0.6, baseScale) * (1.0 - 0.6 * baseRust), baseDrum);
`
const IRON_TILT = `
vec2 baseTilt = lumpTilt + (vec2(baseNoise(vBasePos * 0.3 + 3.0), baseNoise(vBasePos * 0.3 + 31.0)) - 0.5) * 0.5 * baseDrum + vec2(foldHere - foldOn, foldHere - foldUp) * (DRUM_FOLD * baseDrum) + vec2(crinkleHere - crinkleOn, crinkleHere - crinkleUp) * (DRUM_CRINKLE * baseDrum) + vec2(grainHere - grainOn, grainHere - grainUp) * (DRUM_GRAIN * baseDrum) + vec2(knobHere - knobOn, knobHere - knobUp) * (BRAMBLE_KNOB * baseStrand * mix(0.5, 1.0, smoothstep(-18.0, -44.0, vBasePos.x))) + vec2(0.0, barkNext - barkHere) * (BRAMBLE_FISSURE * baseStrand * barkHold) + vec2(fibreOn - fibreHere, fibreNext - fibreHere) * (BRAMBLE_BARK * baseStrand * mix(1.0, 0.25, smoothstep(-22.0, -47.0, vBasePos.x)));
`
const IRON_AFTER = `
{
  vec3 ironKey = vec3(0.0, 1.0, 0.0);
  vec3 ironKeyC = vec3(0.0);
  #ifdef STAGE_LIGHT_DONE
  ironKey = stageKeyL;
  ironKeyC = stageKeyC * stageKeyS;
  #elif NUM_DIR_LIGHTS > 0
  ironKey = directionalLights[0].direction;
  ironKeyC = directionalLights[0].color;
  #endif
  // The drum's sheen takes the key without its shadow: at this grazing angle the shadow map's own grid lay on the
  // leather as a weave. The vines' shade on the drum is in its paint.
  vec3 ironKeyOpen = ironKeyC;
  #ifdef STAGE_LIGHT_DONE
  ironKeyOpen = stageKeyC;
  #endif
  vec3 ironBefore = reflectedLight.directSpecular;
  vec3 ironRound = normalize(nonPerturbedNormal);
  vec3 ironCard = normalize(mat3(viewMatrix) * uRigCardDir);
  float ironKh = max(dot(geometryNormal, normalize(ironKey + geometryViewDir)), 0.0);
  float ironCh = max(dot(geometryNormal, normalize(ironCard + geometryViewDir)), 0.0);
  float ironKl = smoothstep(0.0, 0.2, dot(geometryNormal, ironKey));
  float ironCl = smoothstep(0.0, 0.25, dot(geometryNormal, ironCard));
  float ironSheen = (1.0 - 0.45 * baseScale) * baseAo * (1.0 - 0.4 * baseDrum);
  float ironGrain = 0.82 + 0.36 * fibreHere;
  vec3 ironRim = normalize(mat3(viewMatrix) * uBaseRimDir);
  float ironRh = max(dot(geometryNormal, normalize(ironRim + geometryViewDir)), 0.0);
  float ironRl = smoothstep(0.0, 0.25, dot(geometryNormal, ironRim));
  // How far to the left a place is: the warm light of the card and of the lamps behind reaches the tangle there and
  // leaves the front of the ring cold.
  float ironWest = smoothstep(-18.0, -44.0, vBasePos.x);
  float ironEast = smoothstep(20.0, 46.0, vBasePos.x);
  vec3 ironRimC = mix(vec3(dot(uBaseRimCol, vec3(0.3, 0.5, 0.2))), uBaseRimCol, mix(0.35, 1.0, ironWest));
  reflectedLight.directSpecular += ironRimC * (0.03 * pow(abs(ironRh), 7.0) + mix(0.1 * pow(abs(ironRh), 40.0), BRAMBLE_RIM * mix(BRAMBLE_RIM_FRONT, 1.0, ironWest) * (0.15 + 2.0 * barkLine) * pow(abs(ironRh), 16.0), baseStrand) * (1.0 - baseDrum)) * ironRl * ironSheen;
  vec3 ironCardC = mix(uRigCardCol, vec3(dot(uRigCardCol, vec3(0.3, 0.5, 0.2))), 0.65 * (1.0 - ironWest)) * mix(vec3(1.0), vec3(1.0, 0.86, 1.0), ironWest);
  reflectedLight.directSpecular += (mix(ironKeyC, ironKeyOpen * baseAo, baseDrum) * vec3(0.8, 0.9, 1.0) * (mix(0.03, 0.4 * baseDim, baseDrum) * pow(abs(ironKh), mix(8.0, 9.0, baseDrum)) + mix(0.15 * pow(abs(ironKh), 40.0) * baseThorn, BRAMBLE_KEY * pow(abs(ironKh), 14.0) * ironGrain, baseStrand)) * ironKl + ironCardC * (0.03 * pow(abs(ironCh), 10.0) + mix(0.08 * pow(abs(ironCh), 40.0) * baseThorn, BRAMBLE_CARD * (BRAMBLE_CARD_FRONT + BRAMBLE_CARD_WEST * ironWest * barkHold * mix(1.0, 0.4, smoothstep(20.0, 34.0, vBasePos.y))) * pow(abs(ironCh), mix(16.0, 70.0, ironWest)) * mix(1.0, pow(abs(max(dot(ironRound, normalize(ironCard + geometryViewDir)), 0.0)), 10.0), ironWest) * (0.05 + 2.4 * barkLine), baseStrand)) * ironCl) * ironSheen;
  // The key rakes the bare leather of the right flank: a broad grey sheen, grained by the hide.
  reflectedLight.directSpecular += ironKeyOpen * vec3(0.76, 0.92, 1.35) * DRUM_SHEEN * pow(abs(ironKh), 7.0) * mix(0.25, 1.0, creaseOn) * mix(ironKl, smoothstep(0.0, 0.2, dot(ironRound, ironKey)), 0.4) * baseDrum * smoothstep(8.0, 46.0, vBasePos.x) * (0.03 + 1.3 * smoothstep(0.08, 0.5, foldHere)) * (0.85 + 0.3 * smoothstep(0.05, 0.6, crinkleHere)) * baseAo * lumpShade;
  // Each lump of the wall turns one glossy facet to the key.
  vec3 facetN = normalize(normalMatrix * baseBend(lumpTilt + vec2(crinkleHere - crinkleOn, crinkleHere - crinkleUp) * 0.3 + vec2(grainHere - grainOn, grainHere - grainUp) * 2.0));
  reflectedLight.directSpecular += ironKeyOpen * vec3(0.8, 0.94, 1.25) * (WALL_GLOSS * pow(abs(max(dot(facetN, normalize(ironKey + geometryViewDir)), 0.0)), WALL_GLOSS_POW) * smoothstep(0.0, 0.15, dot(facetN, ironKey)) * lumpOn * mix(0.25, 1.0, creaseOn) * baseDrum * baseAo * smoothstep(8.0, 46.0, vBasePos.x));
  float ironEdge = pow(abs(1.0 - clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0)), 3.0);
  vec3 ironUp = inverseTransformDirection(geometryNormal, viewMatrix);
  float ironWarm = clamp(dot(ironUp, normalize(vec3(uBaseRimDir.x, uBaseRimDir.y * 0.25, uBaseRimDir.z))) * 0.5 + 0.5, 0.0, 1.0);
  float ironLeft = clamp(dot(ironUp, normalize(vec3(-0.8, 0.25, 0.55))), 0.0, 1.0);
  // Only the ridge of a vine that faces the lamps is lit, a third of its width; the knobs break it there.
  float ironRidge = mix(1.0, 0.05 + 2.4 * barkLine, baseStrand) * mix(1.0, pow(abs(clamp(dot(inverseTransformDirection(ironRound, viewMatrix), normalize(vec3(uBaseRimDir.x, uBaseRimDir.y * 0.25, uBaseRimDir.z))) * 0.5 + 0.5, 0.0, 1.0)), 28.0), baseStrand * ironWest);
  reflectedLight.directSpecular += uBaseRimCol * mix(vec3(1.0, 0.72, 0.5), mix(vec3(1.0, 0.6, 0.36), vec3(1.0, 0.94, 1.6), ironWest), baseStrand) * (mix(0.45 * baseDrum, BRAMBLE_WARM, baseStrand) * pow(abs(ironWarm), mix(5.0, mix(26.0, 110.0, ironWest), baseStrand)) + mix(0.1 * baseDrum, 0.05 * BRAMBLE_WARM, baseStrand) * pow(abs(ironLeft), mix(5.0, 20.0, baseStrand))) * mix(0.25, 1.0, baseAo) * (1.0 - 0.8 * baseDrum) * (0.4 + 1.2 * baseBlotch) * mix(1.0, ironGrain, baseStrand * (1.0 - ironWest)) * mix(1.0, BRAMBLE_WARM_FRONT + BRAMBLE_WARM_WEST * ironWest * barkHold * mix(1.0, 0.4, smoothstep(20.0, 34.0, vBasePos.y)), baseStrand) * ironRidge;
  float ironLit = clamp(dot(inverseTransformDirection(ironRound, viewMatrix), normalize(vec3(uBaseRimDir.x, uBaseRimDir.y * 0.25, uBaseRimDir.z))) * 0.5 + 0.5, 0.0, 1.0);
  reflectedLight.directSpecular += uBaseRimCol * mix(vec3(1.0, 0.8, 0.62), vec3(1.0, 0.74, 0.7), barkHold) * (BRAMBLE_BODY * pow(abs(ironLit), 1.5) * smoothstep(0.7, 0.95, clamp(dot(ironRound, geometryViewDir), 0.0, 1.0)) * (0.0 + 2.6 * barkLine) * (0.6 + 0.8 * knobHere) * mix(0.75, 1.0, baseAo) * baseStrand * (1.0 - baseThorn) * mix(0.45, 1.0, barkHold) * smoothstep(-8.0, -36.0, vBasePos.x) * mix(1.0, 0.4, smoothstep(20.0, 34.0, vBasePos.y)));
  vec3 ironTop = normalize(mat3(viewMatrix) * vec3(0.0, 1.0, 0.0));
  float ironTh = max(dot(geometryNormal, normalize(ironTop + geometryViewDir)), 0.0);
  reflectedLight.directSpecular += (vec3(dot(uRigSky, vec3(0.3, 0.5, 0.2))) * vec3(0.92, 0.98, 1.1) * BRAMBLE_TOP + ironKeyC * 0.03) * pow(abs(ironTh), mix(9.0, 7.0, baseStrand)) * smoothstep(0.0, 0.3, dot(geometryNormal, ironTop)) * ironGrain * ironSheen * (1.0 - baseDrum);
  // A thorn is black with one soft cool face turned up, so its edge is drawn against what stands behind it.
  reflectedLight.directSpecular += vec3(dot(uRigSky, vec3(0.3, 0.5, 0.2))) * vec3(0.84, 0.95, 1.18) * (BRAMBLE_THORN * (1.0 + 2.0 * ironEast) * pow(abs(ironTh), 10.0) * smoothstep(0.0, 0.3, dot(geometryNormal, ironTop)) * baseThorn * smoothstep(0.2, 0.7, baseAo));
  // A vine is matt: one soft grey light across a third of its width, lumpy with its bark, and no line.
  vec3 lineRound = ironRound;
  vec3 softN = normalize(mix(lineRound, geometryNormal, 0.45));
  vec3 softL = normalize(mix(normalize(mat3(viewMatrix) * vec3(0.2, 1.0, 0.3)), ironKey, ironEast));
  float softH = max(dot(softN, normalize(softL + geometryViewDir)), 0.0);
  reflectedLight.directSpecular += vec3(dot(uRigSky, vec3(0.3, 0.5, 0.2))) * vec3(0.9, 0.96, 1.1) * (BRAMBLE_SOFT * (1.0 + BRAMBLE_SOFT_EAST * ironEast) * pow(abs(softH), 60.0) * (0.3 + 1.7 * smoothstep(0.35, 0.75, baseNoise(vBasePos * 6.0 + 57.0))) * smoothstep(0.0, 0.3, dot(softN, softL)) * (0.5 + 0.9 * fibreHere * (0.6 + 0.8 * knobHere)) * smoothstep(0.15, 0.6, baseAo) * (1.0 - baseDrum) * mix(1.0, 0.3, ironWest));
  float lineFace = clamp(dot(lineRound, geometryViewDir), 0.0, 1.0);
  reflectedLight.indirectDiffuse += vec3(dot(uRigSky, vec3(0.3, 0.5, 0.2))) * mix(vec3(1.15, 1.05, 0.95) * 0.36, vec3(0.75, 1.06, 1.05) * 1.05, smoothstep(8.0, 46.0, vBasePos.x)) * (baseDrum * lumpShade * mix(0.35, 1.0, baseAo) * mix(0.45, 1.0, smoothstep(-10.0, 30.0, vBasePos.x)) * mix(0.35, 1.0, smoothstep(-52.0, -24.0, vBasePos.x)));
  // The wood is never quite black: the sky lifts it, and at the left the lamps behind fill it warm.
  reflectedLight.indirectDiffuse += (vec3(dot(uRigSky, vec3(0.3, 0.5, 0.2))) * vec3(0.9, 0.96, 1.15) * BRAMBLE_LIFT * (1.0 + BRAMBLE_LIFT_WEST * ironWest) + uBaseRimCol * vec3(1.0, 0.45, 0.4) * BRAMBLE_FILL * ironWest * (0.4 + 0.6 * ironLeft)) * mix(0.35, 1.0, baseAo) * mix(1.0, 0.8, baseDrum) * mix(1.0, 0.15, baseThorn) * mix(1.0, lineFace * lineFace, baseStrand);
  // A fibre of the sheaf is lit gold from behind along its whole length.
  reflectedLight.directSpecular = mix(reflectedLight.directSpecular, ironBefore + uBaseRimCol * mix(vec3(0.8, 0.46, 0.4), vec3(1.0, 0.88, 1.25), vBasePaint.x * vBasePaint.x) * (BRAMBLE_SHEAF * vBasePaint.x * vBasePaint.x * vBasePaint.x * mix(0.3, 1.0, smoothstep(7.0, 16.0, vBasePos.y))), baseFibre);
  reflectedLight.directSpecular = ironBefore + (reflectedLight.directSpecular - ironBefore) * baseDim;
  ironEdge *= baseDim;
  reflectedLight.directSpecular += uBaseRimCol * vec3(1.0, 0.62, 0.38) * (WALL_COPPER * smoothstep(0.58, 0.72, wallBark) * wallWest * mix(0.3, 1.0, baseAo) * mix(0.4, 1.0, smoothstep(6.0, 20.0, vBasePos.y)));
  reflectedLight.indirectSpecular += (uRigSky * 0.35 * smoothstep(-0.2, 0.8, ironUp.y) + uBaseFloor * smoothstep(0.2, -0.8, ironUp.y)) * ironEdge * ironSheen * (1.0 - 0.7 * baseThorn);
  float wallNight = mix(1.0, WALL_WEST, wallWest);
  reflectedLight.directDiffuse *= wallNight;
  reflectedLight.indirectDiffuse *= wallNight;
  reflectedLight.directSpecular *= wallNight;
  reflectedLight.indirectSpecular *= wallNight;
}
`

// The pumpkins. The first coordinates of a vertex lie on the face (0.5 the middle of it); the paint is its shade, which face
// it belongs to and which of the four carvings it wears. An opening is cut by the carving's distance map; behind it a
// second reading of the map, moved by the thickness of the rind along the line of sight, leaves the cut wall in view.
// The edge of a cut. The light behind a cut is many times the skin beside it, and a picture's samples are averaged as light:
// a ramp of light one pixel wide therefore reads on the screen as a step at its dark end, and the step climbs the pixels as
// a stair. The ramp is `wide` pixels to each side, and across it the share of the brighter side grows as a power of how
// many times brighter it is (`cut`: the rind's wall over the skin, `wall`: the hollow over the wall), so that what the
// screen shows climbs evenly. `out` moves the ramp of the cut outward by that share of its half width: its middle then lies
// where the step lay, and an opening keeps its size.
// The power is written as exp2 of the exponent times log2 of the base: the shader's rule for pow (tests/glsl-safe.test.ts)
// reads no base set in from a constant.
const FACE_EDGE = { wide: 1.2, out: 0.4, cut: 16, wall: 4 }
const PUMPKIN_PAINT = `
int faceId = int(vBasePaint.y * 8.0);
float faceCell = floor(vBasePaint.z * 4.0);
float faceStem = step(0.9, vBasePaint.z);
vec2 faceOrigin = vec2(mod(faceCell, 2.0), floor(faceCell * 0.5));
vec3 faceOutward = vec3(uFaceOut[faceId].x, 0.0, uFaceOut[faceId].y);
vec3 faceRight = vec3(faceOutward.z, 0.0, -faceOutward.x);
vec3 faceEye = normalize(normalize(vViewPosition) * normalMatrix);
vec3 faceLine = vec3(dot(faceEye, faceRight), faceEye.y, max(dot(faceEye, faceOutward), 0.3));
vec2 faceUv = vBaseUv1;
vec2 faceIn = faceUv - faceLine.xy / faceLine.z * uFaceRind;
float faceInside = step(0.02, faceUv.x) * step(faceUv.x, 0.98) * step(0.02, faceUv.y) * step(faceUv.y, 0.98) * (1.0 - faceStem);
float faceD = (texture2D(uFaceMap, vec2((faceOrigin.x + faceUv.x) * 0.5, 1.0 - (faceOrigin.y + 1.0 - faceUv.y) * 0.5)).r - 0.5) * 2.0 * uFaceRange;
float faceD2 = (texture2D(uFaceMap, vec2((faceOrigin.x + clamp(faceIn.x, 0.02, 0.98)) * 0.5, 1.0 - (faceOrigin.y + 1.0 - clamp(faceIn.y, 0.02, 0.98)) * 0.5)).r - 0.5) * 2.0 * uFaceRange;
float faceAa = max(${FACE_EDGE.wide.toFixed(2)} * fwidth(faceD), 0.002);
float faceOpen = (exp2(${Math.log2(FACE_EDGE.cut).toFixed(4)} * smoothstep(-faceAa, faceAa, faceD + ${FACE_EDGE.out.toFixed(2)} * faceAa)) - 1.0) / ${(FACE_EDGE.cut - 1).toFixed(1)} * faceInside;
float faceThrough = (exp2(${Math.log2(FACE_EDGE.wall).toFixed(4)} * smoothstep(-faceAa, faceAa, min(faceD, faceD2) - 0.008)) - 1.0) / ${(FACE_EDGE.wall - 1).toFixed(1)} * faceInside;
float faceGlowing = uFaceGlow[faceId];
float baseAo = vBasePaint.x;
float faceRib = baseNoise(vBasePos * 1.7) * 0.6 + baseNoise(vBasePos * 5.0) * 0.4;
float faceShade = smoothstep(15.0, 21.0, vBasePos.x) * step(0.0, vBasePos.z);
float faceWest = smoothstep(-15.0, -21.0, vBasePos.x) * step(0.0, vBasePos.z);
// The ribs of the gourd run from stalk to foot: narrow grooves, and between them the fine streaks of the skin.
vec3 faceFrom = vBasePos - uFaceAt[faceId];
float faceTall = clamp(faceFrom.y / (uFaceOut[faceId].z + 0.45), -0.98, 0.98);
float faceLon = asin(clamp(dot(faceFrom, faceRight) / ((uFaceOut[faceId].z + 0.45) * sqrt(1.0 - faceTall * faceTall)), -1.0, 1.0));
float faceTurn = faceLon * 8.0 + float(faceId) * 1.3;
float faceGroove = pow(abs(sin(faceTurn)), 10.0) * (1.0 - faceStem);
float faceFineOn = 1.0 - smoothstep(0.35, 0.8, fwidth(faceLon) * 24.0);
float faceStreak = smoothstep(0.25, 0.8, mix(0.5, baseNoise(vec3(faceLon * 24.0, faceTall * 1.6, float(faceId) * 5.0)), faceFineOn) * 0.8 + baseNoise(vec3(faceLon * 10.8, faceTall * 1.1, float(faceId) * 3.0 + 9.0)) * 0.2) * (1.0 - 0.2 * faceGroove);
diffuseColor.rgb = mix(mix(vec3(0.06, 0.022, 0.008), vec3(0.26, 0.1, 0.038), faceStreak), mix(vec3(0.016, 0.018, 0.024), vec3(0.06, 0.066, 0.082), faceStreak), 0.8 * faceShade) * mix(0.35, 1.0, smoothstep(0.1, 0.8, baseAo)) * mix(1.0, 0.5, faceStem);
// Each candle stands where it was set down: the hot place of a face is its own.
vec2 faceWick = vec2(0.5 + 0.13 * sin(float(faceId) * 2.4 + 0.7), 0.3 + 0.09 * cos(float(faceId) * 1.7));
float faceHot = exp(-dot(faceIn - faceWick, faceIn - faceWick) / 0.13);
float faceFlesh = baseNoise(vec3(faceIn * 30.0, 3.0)) * 0.6 + baseNoise(vec3(faceIn * 69.0, 8.0)) * 0.4;
vec3 faceCave = mix(vec3(1.0, 0.24, 0.035) * 0.44, vec3(1.0, 0.7, 0.12) * 1.6, smoothstep(0.32, 0.58, 0.75 * faceFlesh + 0.2 * faceHot));
vec3 faceWall = vec3(1.0, 0.17, 0.012) * (0.2 * (0.6 + 0.8 * baseNoise(vec3(faceUv * 46.0, 7.0))));
vec3 faceLight = mix(faceWall, faceCave, faceThrough) * faceGlowing * uFacePower;
float faceRidge = smoothstep(0.25, 0.85, baseAo);
// The cut wall of the rind is darker than the lit hollow. The skin carries a low ember of the candle in its streaks,
// and a thin line of it where the gourd turns away or meets the iron.
float faceBody = exp(-dot(faceUv - vec2(0.5, 0.45), faceUv - vec2(0.5, 0.45)) / 0.26);
float faceSink = length(vBasePos.xz) - (length(uFaceAt[faceId].xz) - 3.4 - 0.155 * faceFrom.y);
float faceRim = max(pow(abs(clamp(1.0 - dot(normalize(vBaseNormal), faceEye), 0.0, 1.0)), 8.0), smoothstep(0.85, 0.65, faceSink) * mix(0.3, 1.0, smoothstep(0.25, 0.55, faceSink)) * smoothstep(0.85, 0.45, abs(faceTall)) * step(0.0, faceLon * faceOutward.x));
vec3 faceSkin = faceGlowing * (vec3(1.0, 0.28, 0.09) * (PUMPKIN_BODY * faceBody * (1.0 - 0.8 * faceShade) * (1.0 - 0.68 * faceWest)) * (0.35 + 0.65 * faceRidge) * (0.15 + 1.9 * faceStreak) + vec3(1.0, 0.17, 0.018) * (3.0 * faceRim * (0.3 + 0.7 * faceStreak) * (1.0 - 0.7 * faceShade))) * (1.0 - faceStem);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.006, 0.002), faceOpen);
totalEmissiveRadiance += mix(faceSkin + vec3(0.6, 0.4, 0.3) * (0.008 * faceWest * (0.4 + 0.6 * faceRib) * (1.0 - faceStem)), faceLight, faceOpen);
float baseWrap = 0.3;
float baseNear = 0.0;
float baseCandle = 0.0;
`
const PUMPKIN_ROUGH = `
roughnessFactor = mix(0.42 + 0.2 * faceRib, 0.9, faceOpen);
metalnessFactor = 0.0;
`
const PUMPKIN_TILT = `
vec2 baseTilt = ((vec2(baseNoise(vBasePos * 3.3 + 11.0), baseNoise(vBasePos * 3.3 + 47.0)) - 0.5) * 0.7 + (vec2(baseNoise(vBasePos.yzx * 6.1 + 23.0), baseNoise(vBasePos.zxy * 6.1 + 59.0)) - 0.5) * 0.5 + vec2(0.6 * pow(abs(sin(faceTurn)), 9.0) * cos(faceTurn) * sign(sin(faceTurn)) * (1.0 - faceStem), 0.0)) * (1.0 - faceOpen);
`


// The wax: amber, thin, glossy. Light enters it and comes out again round the edges.
const WAX = { R: 0.5, G: 0.47, B: 0.3 }
const WAX_PAINT = `
float baseAo = vBasePaint.x * mix(0.25, 1.0, smoothstep(39.7, 39.25, vBasePos.y));
float waxDeep = vBasePaint.y;
float waxMottle = baseNoise(vBasePos * 0.9) * 0.6 + baseNoise(vBasePos * 3.7) * 0.4;
diffuseColor.rgb = mix(vec3(0.95, 0.88, 0.66), vec3(0.88, 0.72, 0.42), smoothstep(0.15, 0.8, waxDeep) * (0.5 + 0.5 * waxMottle)) * mix(0.7, 1.25, smoothstep(0.25, 0.75, waxMottle));
// A run thins toward its tip, and the thin wax is the warmer for the light in it.
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.98, 0.82, 0.54), 0.55 * smoothstep(0.5, 1.0, vBasePaint.z)) * vec3(${WAX.R.toFixed(3)}, ${WAX.G.toFixed(3)}, ${WAX.B.toFixed(3)});
float baseWrap = 0.55;
float baseNear = 0.0;
float baseCandle = 0.5;
`
const WAX_ROUGH = `
roughnessFactor = 0.14 + 0.14 * waxMottle;
metalnessFactor = 0.0;
`
const WAX_TILT = `
vec2 baseTilt = (vec2(baseNoise(vBasePos * 1.9 + 3.0), baseNoise(vBasePos * 1.9 + 31.0)) - 0.5) * 0.22 + (vec2(baseNoise(vBasePos * 6.0 + 13.0), baseNoise(vBasePos * 6.0 + 71.0)) - 0.5) * 0.05;
`
const WAX_AFTER = `
{
  vec3 waxKey = vec3(0.0, 1.0, 0.0);
  vec3 waxKeyC = vec3(0.0);
  #ifdef STAGE_LIGHT_DONE
  waxKey = stageKeyL;
  waxKeyC = stageKeyC * stageKeyS;
  #elif NUM_DIR_LIGHTS > 0
  waxKey = directionalLights[0].direction;
  waxKeyC = directionalLights[0].color;
  #endif
  vec3 waxCard = normalize(mat3(viewMatrix) * uRigCardDir);
  float waxK = clamp(dot(nonPerturbedNormal, waxKey) * 0.5 + 0.5, 0.0, 1.0);
  float waxC = clamp(dot(nonPerturbedNormal, waxCard) * 0.5 + 0.5, 0.0, 1.0);
  float waxThin = 1.0 - 0.6 * smoothstep(0.2, 0.9, waxDeep);
  vec3 waxThrough = vec3(1.0, 0.85, 0.6);
  reflectedLight.indirectDiffuse += material.diffuseContribution * RECIPROCAL_PI * waxThrough * (waxKeyC * 2.2 * waxK * waxK + uRigCardCol * 0.12 * waxC * waxC) * waxThin * baseAo;
  float waxEdge = pow(abs(1.0 - clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0)), 2.0);
  reflectedLight.indirectDiffuse += material.diffuseContribution * RECIPROCAL_PI * waxThrough * vec3(dot(waxKeyC * 0.5 + uRigCardCol * 0.15 + uRigSky * 3.2, vec3(0.3, 0.5, 0.2))) * mix(0.1, 1.0, waxEdge) * baseAo;
  vec3 waxTop = normalize(mat3(viewMatrix) * vec3(0.25, 1.0, 0.35));
  float waxTh = max(dot(geometryNormal, normalize(waxTop + geometryViewDir)), 0.0);
  reflectedLight.directSpecular += (vec3(dot(uRigSky, vec3(0.3, 0.5, 0.2))) * 5.0 + waxKeyC * 0.1) * (2.8 * pow(abs(waxTh), 90.0) + 0.05 * pow(abs(waxTh), 9.0)) * baseAo;
  vec3 waxSide = normalize(mat3(viewMatrix) * vec3(-0.7, 0.45, 0.55));
  float waxSh = max(dot(geometryNormal, normalize(waxSide + geometryViewDir)), 0.0);
  reflectedLight.directSpecular += (vec3(dot(uRigSky, vec3(0.3, 0.5, 0.2))) * 15.0 * pow(abs(waxSh), 120.0) + waxKeyC * (2.6 * pow(max(dot(geometryNormal, normalize(waxKey + geometryViewDir)), 0.0), 90.0) + 0.2 * pow(max(dot(geometryNormal, normalize(waxKey + geometryViewDir)), 0.0), 14.0))) * baseAo;
  float waxH = max(dot(geometryNormal, normalize(waxKey + geometryViewDir)), 0.0);
  float waxHc = max(dot(geometryNormal, normalize(waxCard + geometryViewDir)), 0.0);
  reflectedLight.directSpecular += (waxKeyC * (1.5 * pow(abs(waxH), 40.0) + 0.06 * pow(abs(waxH), 8.0)) * smoothstep(0.0, 0.2, dot(geometryNormal, waxKey)) + uRigCardCol * (0.4 * pow(abs(waxHc), 60.0) + 0.03 * pow(abs(waxHc), 8.0)) * smoothstep(0.0, 0.2, dot(geometryNormal, waxCard))) * baseAo;
}
`

const WEB_VERT_PARS = `
attribute vec3 color;
varying vec2 vWebUv;
varying vec3 vWebPaint;
varying vec3 vWebNormal;
`
const WEB_VERT_MAIN = `
vWebUv = uv;
vWebPaint = color;
vWebNormal = normalize(mat3(modelMatrix) * normal);
`
const WEB = { RIM_IN: 0.35, RIM_OUT: 1.25, RIM: 1.15, LONG: 0.12, LONG_MORE: 0.4, CROSS: 0.22, CROSS_MORE: 0.5, HAZE: 0.05 }
const WEB_FRAG = `
${Object.entries(WEB).map(([k, v]) => `#define WEB_${k} ${v.toFixed(3)}`).join('\n')}
uniform vec3 uBaseKeyDir;
uniform vec3 uBaseKeyCol;
uniform vec3 uBaseRimDir;
uniform vec3 uBaseRimCol;
uniform vec3 uBaseSky;
varying vec2 vWebUv;
varying vec3 vWebPaint;
varying vec3 vWebNormal;
float webLine(float x, float width) {
  float d = abs(fract(x + 0.5) - 0.5) / max(fwidth(x), 1e-4);
  return 1.0 - smoothstep(width, width + 1.0, d);
}
float webHash(float n) {
  return fract(sin(n * 91.7) * 43758.5453);
}
float webNoise(float x) {
  float f = fract(x);
  return mix(webHash(floor(x)), webHash(floor(x) + 1.0), f * f * (3.0 - 2.0 * f));
}
void main() {
  float c = stageChange();
  if (stageGone(c)) discard;
  float sheet = floor(vWebPaint.y * 4.0);
  float du = max(fwidth(vWebUv.x), 1e-4);
  float dv = max(fwidth(vWebUv.y), 1e-4);
  float hang = sin(3.14159265 * pow(clamp(vWebUv.y, 0.0, 1.0), 0.85));
  // The outer thread sags inward and the sheet ends at it. It is the one strong thread, wider than a pixel and a half.
  float rim = 1.0 - 0.09 * hang;
  float inside = 1.0 - smoothstep(0.4, 1.4, (vWebUv.x - rim) / du);
  float thread = (1.0 - smoothstep(WEB_RIM_IN, WEB_RIM_OUT, abs(vWebUv.x - rim) / du)) * (0.2 + 0.8 * smoothstep(0.05, 0.25, vWebUv.y)) * (0.8 + 0.2 * webNoise(vWebUv.y * 5.0 + sheet)) * WEB_RIM;
  thread = max(thread, (1.0 - smoothstep(0.0, 1.3, vWebUv.x / du)) * 0.25);
  float dew = 0.0;
  // No two threads alike: each hangs in its own bow and so crosses its neighbours, each is pale only where it
  // catches the light, and some end part of the way down.
  for (int k = 0; k < 7; k++) {
    float id = float(k) + sheet * 9.0;
    float at = (float(k) + 0.25 + 0.5 * webHash(id * 3.3)) / 7.0 * rim + (webHash(id * 5.9) - 0.5) * 0.3 * hang;
    float caught = 0.06 + 0.94 * smoothstep(0.45, 0.8, webNoise(vWebUv.y * 3.0 + id * 7.7));
    float whole = 1.0 - smoothstep(0.0, 0.04, vWebUv.y - 0.45 - 0.75 * webHash(id * 4.7));
    float off = abs(vWebUv.x - at) / du;
    thread = max(thread, (1.0 - smoothstep(0.0, 0.7, off)) * caught * (WEB_LONG + WEB_LONG_MORE * webHash(id * 2.1)) * whole);
    float beadAt = vWebUv.y * 23.0 + 9.0 * webHash(id * 4.3);
    dew = max(dew, step(0.9, webHash(floor(beadAt) + id * 13.0)) * (1.0 - smoothstep(0.7, 1.8, length(vec2(abs(fract(beadAt) - 0.5) / max(fwidth(beadAt), 1e-4), off)))) * whole * smoothstep(0.4, 0.6, vWebUv.y));
  }
  // Fine threads cross the others where they will: each at its own height and slant, over its own stretch, sagging
  // between the long ones and pale only in places.
  for (int k = 0; k < 16; k++) {
    float id = float(k) + sheet * 5.0 + 40.0;
    float from = 0.7 * webHash(id * 6.1);
    float till = from + 0.2 + 0.6 * webHash(id * 8.3);
    float at = 0.12 + 0.85 * webHash(id * 3.1) + (webHash(id * 1.7) - 0.5) * 0.5 * (vWebUv.x - 0.5) + 0.05 * (0.3 + webHash(id * 2.9)) * sin(3.14159265 * clamp((vWebUv.x - from) / (till - from), 0.0, 1.0));
    float caught = 0.15 + 0.85 * smoothstep(0.35, 0.75, webNoise(vWebUv.x * 5.0 + id * 3.7));
    thread = max(thread, (1.0 - smoothstep(0.0, 0.7, abs(vWebUv.y - at) / dv)) * caught * (WEB_CROSS + WEB_CROSS_MORE * webHash(id * 4.9)) * smoothstep(from, from + 0.03, vWebUv.x) * (1.0 - smoothstep(till - 0.03, till, vWebUv.x)));
  }
  // A faint haze of the finest threads lies between them, in patches.
  float haze = WEB_HAZE * (0.35 + 0.65 * webNoise(vWebUv.x * 3.0 + 5.0 * webNoise(vWebUv.y * 2.5 + sheet))) * smoothstep(0.03, 0.25, vWebUv.y);
  float u = vWebUv.x * 7.0;
  float cell = floor(u);
  vec3 view = normalize(cameraPosition - vStageWorld);
  float back = pow(max(dot(-view, uBaseRimDir) * 0.5 + 0.5, 0.0), 2.0);
  float fore = pow(max(dot(view, uBaseKeyDir) * 0.5 + 0.5, 0.0), 2.0);
  vec3 lit = uBaseKeyCol * (0.35 + 0.5 * fore) + uBaseRimCol * (0.1 + 0.5 * back) + uBaseSky * 0.8;
  lit = mix(lit, vec3(dot(lit, vec3(0.3, 0.5, 0.2))), 0.7);
  float tear = smoothstep(0.25, 0.6, webHash(floor(u * 0.5) + sheet * 9.0) + 0.5 * sin(vWebUv.y * 7.0 + cell));
  float veil = (0.02 + 0.03 * pow(abs(sin(vWebUv.x * 60.0 + 6.0 * webNoise(vWebUv.y * 4.0 + sheet))), 10.0) * (1.0 - smoothstep(0.3, 0.8, vWebUv.y)) + 0.015 * pow(abs(sin(u * 9.0 + 3.0 * sin(vWebUv.y * 5.0 + sheet))), 6.0) * webHash(floor(u * 2.87) + sheet)) * smoothstep(0.0, 0.3, vWebUv.y) * tear;
  float a = clamp(thread * 0.5 + veil * 0.8 + haze + dew * 0.3, 0.0, 1.0) * smoothstep(0.0, 0.03, vWebUv.y) * inside;
  gl_FragColor = vec4(lit * vec3(0.9, 0.94, 1.0) * (1.5 + 1.3 * dew) * a, a);
  if (uDiag != 0) {
    if (a < 0.2) discard;
    gl_FragColor = stageDiag(vec3(0.8, 0.82, 0.85), normalize(vWebNormal), 0.0, c, 0.0);
  }
}
`

export async function prepare(): Promise<void> {
  await prepareModel(MODEL)
}

function solid(name: string, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry(MODEL, name), material)
  mesh.castShadow = true
  mesh.receiveShadow = true
  return mesh
}

export function base(): THREE.Object3D {
  const group = new THREE.Group()
  const lit = { part: PART, standIn: false, change: 'base' }
  const extras = geometry(MODEL, 'pumpkin').userData.extras as FaceExtras
  faceList = extras.faces
  if (faceList.length !== FACE_COUNT) throw new Error(`${PART}: ${faceList.length} faces in the model, ${FACE_COUNT} in the shader`)
  const rad = Math.PI / 180
  faceUniforms.uFaceAt.value = faceList.map((f) => new THREE.Vector3(f.r * Math.sin(f.az * rad), f.h, f.r * Math.cos(f.az * rad)))
  faceUniforms.uFaceOut.value = faceList.map((f) => new THREE.Vector4(Math.sin(f.az * rad), Math.cos(f.az * rad), Math.max(f.rad, f.tall), f.cell))
  faceUniforms.uFaceGlow.value = faceList.map(() => 1)
  const rng = stream(`${PART}/candles`)
  flicker.length = 0
  for (let i = 0; i < FACE_COUNT; i++) flicker.push({ a: rng.range(0, 1), b: rng.range(0, 1), c: rng.range(0, 1) })

  const detail = { uBaseDetail: { value: map('iron-detail.lin.tile.w1024') } }
  const iron = stageMaterial({
    ...lit,
    key: `${PART}-iron`,
    physical: true,
    metalness: 0.8,
    hook: hookOf(detail, { pars: IRON_PARS, paint: IRON_PAINT, rough: IRON_ROUGH, tilt: IRON_TILT, after: SHADE + IRON_AFTER }),
  })
  const pumpkin = stageMaterial({
    ...lit,
    key: `${PART}-pumpkin`,
    physical: true,
    hook: hookOf(
      { ...detail, uFaceMap: { value: map('faces.lin.w1024') }, uFaceRange: { value: extras.faceRange }, uFaceRind: { value: 0.035 }, uFacePower: { value: 3.1 } },
      { pars: `uniform sampler2D uFaceMap;\nuniform float uFaceRange;\nuniform float uFaceRind;\nuniform float uFacePower;\n#define PUMPKIN_BODY ${PUMPKIN_BODY.toFixed(4)}`, paint: PUMPKIN_PAINT, rough: PUMPKIN_ROUGH, tilt: PUMPKIN_TILT, after: SHADE },
    ),
  })
  const wax = stageMaterial({
    ...lit,
    key: `${PART}-wax`,
    physical: true,
    hook: hookOf(detail, { paint: WAX_PAINT, rough: WAX_ROUGH, tilt: WAX_TILT, after: SHADE + WAX_AFTER }),
  })
  const web = stageShader({
    ...lit,
    vertexPars: WEB_VERT_PARS,
    vertexMain: WEB_VERT_MAIN,
    fragment: WEB_FRAG,
    params: { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor },
    uniforms: { ...baseUniforms },
  })
  // The slab is drawn after the globe, so threads strung over the slab are drawn with the floor (slab.ts adds them
  // there) and follow the base by its matrix.
  threads = new THREE.Mesh(geometry(MODEL, 'web'), web)
  threads.renderOrder = 4
  threads.frustumCulled = false
  threads.matrixAutoUpdate = false
  threads.matrixWorldAutoUpdate = false
  threads.onBeforeRender = () => {
    threads!.matrixWorld.copy(group.matrixWorld)
  }
  group.add(solid('iron', iron), solid('pumpkin', pumpkin), solid('wax', wax))
  return group
}

let threads: THREE.Mesh | null = null
/** The cobweb, for the floor's group: it hangs from the base and is drawn after the slab it is seen against. */
export function cobweb(): THREE.Object3D {
  if (!threads) throw new Error(`${PART}: the cobweb is asked for before the base`)
  return threads
}

// A rise from 0 to 1 that starts and ends with no slope (a critically damped step): 0.26 at `tau`, 0.8 at three of them.
const ease = (t: number, tau: number): number => (t > 0 ? 1 - (1 + t / tau) * Math.exp(-t / tau) : 0)

// How lit a face is `seconds` after the landing: nothing before its turn, then the ember it never falls under again,
// then the rise to its whole light.
export function faceLevel(index: number, seconds: number): number {
  const lit = seconds - (LIGHT.catchSeconds[index] ?? 1)
  if (!(lit > 0)) return 0
  if (!(lit < Infinity)) return 1
  const over = 0.08 * Math.exp(-(((lit - 0.14) / 0.08) ** 2))
  const tremble = (1 - LIGHT.floor) * Math.exp(-lit / 0.7) * Math.sin(lit * 19 + index * 2.3) * Math.sin(lit * 7 + index * 5.1)
  const ember = LIGHT.ember * ease(lit, 0.03) * (1 + over + tremble)
  const t = seconds - (LIGHT.takeSeconds[index] ?? 4)
  if (!(t > 0)) return ember
  return ember + (1 - LIGHT.ember) * (LIGHT.flare * ease(t, LIGHT.flareSeconds) + (1 - LIGHT.flare) * (1 - Math.exp(-t / LIGHT.creepSeconds)))
}

export function update(moment: KitMoment): void {
  const f = moment.frame
  // Under the cover of a change the base keeps the room's own light through the fall of the exposure (materials.ts,
  // `baseRoom`): what this base reads of the room by its own names is held as much. arrival.ts holds its candles.
  const hold = baseRoom.hold
  baseUniforms.uBaseKeyDir.value.copy(f.keyDir)
  baseUniforms.uBaseKeyCol.value.copy(f.keyCol).multiplyScalar(hold)
  baseUniforms.uBaseRimDir.value.copy(f.rimDir)
  baseUniforms.uBaseRimCol.value.copy(f.rimCol).multiplyScalar(hold)
  baseUniforms.uBaseSky.value.copy(f.sky).multiplyScalar(f.fill * hold)
  const card = lightUniforms.uRigCardCol.value
  const lift = (FLOOR_SHARE / Math.PI) * Math.max(lightUniforms.uRigCardDir.value.y, 0)
  const down = (FLOOR_SHARE / Math.PI) * Math.max(f.keyDir.y, 0)
  baseUniforms.uBaseFloor.value.setRGB(f.keyCol.r * down + card.r * lift, f.keyCol.g * down + card.g * lift, f.keyCol.b * down + card.b * lift).multiplyScalar(hold)
}

/** The candles on this frame: `seconds` since the landing they answer (0 and under: none lit yet; Infinity: all lit). */
export function setCandles(moment: KitMoment, seconds: number): void {
  const glow = faceUniforms.uFaceGlow.value
  const turn = (moment.time / moment.period) * 2 * Math.PI
  for (let i = 0; i < glow.length; i++) {
    const k = flicker[i]!
    const candle = 1 + 0.1 * Math.sin(turn * 5 + k.a * 6.283) + 0.07 * Math.sin(turn * 11 + k.b * 6.283) + 0.05 * Math.sin(turn * 23 + k.c * 6.283) + 0.03 * Math.sin(turn * 37 + k.a * 17)
    // No two candles are the same height: each face has its own share of light.
    glow[i] = faceLevel(i, seconds) * candle * (0.74 + 0.36 * k.c)
  }
}
