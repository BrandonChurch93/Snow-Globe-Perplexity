import * as THREE from 'three'
import { afterLight } from '../../../core/chunks/light'
import { stageMaterial, stageShader, type Rgb } from '../../../core/materials'
import { geometry, prepareModel } from '../../../core/models'
import { texture } from '../../../core/textures'
import { GLOW, glowGeometry, glowMaterial, glowPiece, haloGeometry, haloMaterial, type GlowLook } from '../../../miniature/glow'
import { MIRROR_GLSL, mirrorUniforms } from '../../../miniature/mirror'
import { prepareVillage, villageGeometry, villageGrain } from '../../../miniature/model'
import { isIvy, lampFlame, lampFoot, shrubs } from '../../../miniature/roof'
import { BUMP_GLSL, NEAR_LIGHT, SURFACE_VERT_MAIN, SURFACE_VERT_PARS, surfaceMaterial, surfacing, type Cover, type GlowSource } from '../../../miniature/surface'
import { anchors, cottage, cottageFrame, cottagePoint, fence, groundAt, moundSlope, pond, pondField, solidDistance, steps, stones, tree } from '../../../scene/layout'
import { gainOf } from '../../../scene/lightgrid'
import { ROW } from '../../../scene/steps'
import type { InnerLight, KitMoment } from '../../kit'
import { isTree, season, tones } from './palette'
import { PATH_LINE, PUMPKINS, ROCKS, STONES, atticAt, boardDistance, fenceBoards, pumpkinCentre, pumpkinFace, pumpkinTall, rockCentre, stoneBase, type Point } from './props'

const MODEL = 'fall/village-fall.glb'
const EARTH = 'fall/village-earth.srgb.tile.w1024.png'
const LITTER = 'fall/village-litter.srgb.tile.w1024.png'
const PART = `miniature-${season}`
const LIGHT = `light-${season}`

const LAMP = { power: 3, reachMm: 10, flicker: 0.06, cycles: 3, phase: 0.1 }
const WINDOW = { power: 1.5, reachMm: 8, flicker: 0.1, cycles: 5, phase: 0.4 }
const SIDE = { power: 0.75, reachMm: 7, flicker: 0.1, cycles: 4, phase: 0.75 }
const ATTIC_LIGHT = { power: 0.6, reachMm: 6, flicker: 0.1, cycles: 4, phase: 0.2 }
const PUMPKIN = { power: 1.3, reachMm: 7, flicker: 0.16, cycles: 6 }
const POND = { power: 0.3, reachMm: 20, flicker: 0.08, cycles: 2, phase: 0.8, liftMm: 2.5 }
const NEAR = { lamp: { power: 16, reachMm: 13 }, pane: { power: 5, reachMm: 3.2 }, greenPane: { power: 5, reachMm: 3.2 }, greenRing: { power: 0, reachMm: 1 }, atticPane: { power: 5, reachMm: 3.2 }, pumpkin: { power: 8, reachMm: 5.5, ends: 4 }, door: { power: 7, reachMm: 4.5 } }
const NEAR_WALL = { lamp: { power: 4.5, reachMm: 14, ends: 3 }, pane: { power: 1.4, reachMm: 2.4, ends: 3 }, greenPane: { power: 2.2, reachMm: 1.7, ends: 3 }, greenRing: { power: 115, reachMm: 2.2, ends: 1.45 }, atticPane: { power: 4.6, reachMm: 4.2, ends: 3 }, pumpkin: { power: 4, reachMm: 4.5, ends: 3 }, door: { power: 2.5, reachMm: 5, ends: 3 } }
const HALO = { radiusMm: 0.75, strength: 1, hot: 2, pullMm: 1.6, flicker: 0.07, cycles: 2, through: 5, wide: 2.4, bloom: 1, glare: [1.6, 1.12, 0.66] as Rgb }
const HALO_KIND = { lamp: { size: 5.6, rest: 0.32, hot: 0, bloom: 0.3 }, pumpkin: { size: 4.2, rest: 0.16, hot: 0, bloom: 0.2 }, pool: { size: 7, rest: 0, hot: 0, bloom: 0.17 } }
const PANE_HALO = { radiusMm: 0.75, strength: 0.5, hot: 0, pullMm: 1.6, flicker: 0.07, cycles: 2, through: 5, wide: 2.4, bloom: 0.6 }
const PANE_SIZE = { size: 3.2, rest: 0.3, hot: 0, bloom: 0.3 }
const GREEN_SIZE = { ...PANE_SIZE, size: 1.5 }
const THROUGH = 6
const LAMP_GLASS: Rgb = [3.4, 1.25, 0.24]
const PIER = { power: 45, reachMm: 6, ends: 1.5, jamb: [3.4, 3.0, 3.1] as Rgb, stone: [6.6, 5.5, 5.0] as Rgb, topMm: 4.5 }
const WALL_FILL = 3.8
const GROUND_FILL = 8
// The made path stones stand up to 2 mm proud and read as boulders. The approved path is flat slabs, so at load every
// stone on the path keeps `keep` of its height over the ground, which also brings the tops down to the level the
// leaves land on. Under the lamp the made tone reads orange; the approved slabs are grey brown (143,112,90 to
// 172,132,108) with dark gaps, so the slabs are cooled by `slab` and their sides darkened by `gap`.
const PATH = { tone: [0.96, 0.76, 0.58] as Rgb, nearMm: 2.6, highMm: 1.4, keep: 0.45, reachMm: 5, stepMm: 4.4, lowMm: -1.2, topMm: 2.7, slab: [0.5, 0.625, 1.24] as Rgb, sideBelow: 0.55, gap: 0.15 }
const FENCE = { reachMm: 1.25, sinkMm: 5, keep: 0.92, footMm: 0.6, nearMm: 0.9 }
// The made posts are boards 2 mm wide with a round top and read as bollards beside the approved's stout posts (a
// post there is about an eighth as wide as it is tall), so at load each post keeps `keep` of its width.
const POST = { keep: 0.64, point: 0, from: 0.84, deepMm: 0.36, slackMm: 0.2 }
const MOSS = { low: [0.7, 0.9, 0.6] as Rgb, high: [0.88, 1.02, 0.86] as Rgb, tallMm: 9, soot: 0.8 }
// The shared stones run from 0.03 (a joint) over 0.12 (the middle stone) to 0.9 (a few white ones). The approved wall is
// dark grey green stones with joints only a little darker, so the tone is bent: joints are held at `floor` of `top` and
// lose their hue, and only the palest stones reach `top`. The gable is cooler than the side, darker below the purple
// window's head and lighter toward the side wall's corner, as the approved wall is.
const STONE = { top: 0.041, knee: 0.17, power: 2.7, floor: 0.215, tone: [0.6, 0.78, 1.0] as Rgb, gable: [0.75, 0.82, 1.05] as Rgb, low: [0.82, 0.8, 0.86] as Rgb, high: [1.12, 1.22, 1.3] as Rgb, corner: [3.0, 2.21, 2.28] as Rgb, gableFloor: 0.78, lowFloor: 0.32, mossed: 0.6, lowMm: 3, eaveMm: 1.2, side: [1.5, 1, 0.98] as Rgb, faceMm: 1.2 }
const WALL_LAMP: Rgb = [0.85, 0.6, 0.5]
const WHITE: Rgb = [1, 1, 1]
// The shared chimney is pale brick. The approved one is the wall's dark stone, a little greyer: warm on the side that
// faces the eave and blue grey on the side that faces the gable. Fall's own stones stand over the shared brick.
const CHIMNEY = { tone: [0.9, 0.95, 0.9] as Rgb, top: 0.08, knee: 0.5, power: 3.4, vary: [0.4, 1.2] as [number, number], fromMm: 1.5, reachMm: 0.9, side: [0.78, 0.5, 0.52] as Rgb, front: [0.55, 0.9, 1.6] as Rgb, sideMm: 0.15, madeVary: [0.75, 0.5] as [number, number] }
// The shared slates run from 0.02 (a slate's shadowed top edge) to 0.12 (its lit lower edge). The approved roof is big warm
// slates with bright lower edges over black gaps, so the tone is bent about `mid` and weathered in patches a few slates wide.
const ROOF = { tone: [1.65, 1.22, 0.95] as Rgb, grey: 0.55, mid: 0.045, bend: 1.6, patch: [0.6, 1.7] as [number, number] }
const DOOR: Rgb = [0.15, 0.31, 0.33]
// The shared stones are a few large blocks; the approved wall is small chipped stones. Upright stone is broken up by the
// grain map read coarser, through its levels, so the chips hold their size at any distance.
const CHIP = { scale: 0.4, low: 0.4, span: 1.2, edges: [0.3, 0.7] as [number, number] }
// The shared stones are smooth pillows. Each approved stone has a face of its own: a flat rough face, a thin lit upper
// edge, a shade under the stone and darker flanks. At load the normals inside a stone are turned to the wall (those
// that already face out more than `flatFrom`), so only its rim is bevelled; the edges are then read from that rim's
// normal and sit on the real stone at any size. The face is the grain map read finer, through its levels.
// The shared stones are also about 1.4 times as wide as the approved's. Each face keeps a lean of `split` toward the
// flank it was nearer to, so the lean changes sign once inside a stone; there, in patches of the wall, a crack is drawn
// that parts the stone in two.
const FACE = { lit: 0.9, warm: [1.15, 1.0, 0.8] as Rgb, litAt: [0.3, 0.6] as [number, number], shade: 0.6, shadeAt: [0.3, 0.6] as [number, number], flank: 0.55, flankAt: [0.4, 0.7] as [number, number], rough: [0.4, 1.1] as [number, number], scale: 0.57, reachMm: 1.6, flatFrom: 0.72, flat: 0.85, split: 0.12, crack: 0.85, cracked: [0.42, 0.5] as [number, number] }
// Fall draws its own wall stones on the gable and the side wall (field stone of unequal sizes in stepping courses, in the make). The shared
// round stones of those two walls are put behind the mortar at load and darkened, round the same openings the shared
// make leaves, so the door's ring, the lintels and the sills stay. The made blocks carry `made` in their roughness.
// A made stone's steep sides (those whose normal turns less than `turned` out of the wall) and the mortar behind them
// keep `gap` and `bed` of their tone, so the gap round a stone is dark down to its bottom.
const WALLS = { deepMm: 0.56, proudMm: 0.45, backMm: 0.62, lowMm: -1.95, doorMm: 3.97, keyMm: 0.85, mortar: 0.87, dark: 0.9, made: 0.9, gap: 0.3, bed: 0.25, turned: [0.4, 0.62] as [number, number] }
// The made stones are already the approved's size, so the coarse chips and the drawn crack that break up the shared
// stones are held back on them and the fine grain is read gentler.
const MADE_FACE = { even: 0.8, rough: [0.67, 0.66] as [number, number], scale: 1.7, lit: 1.1, shade: 0.45, flank: 0.25 }
// Each approved stone carries two to four pits a pixel or two wide at hd over a finer speckle. The grain map's blobs
// are lost to its levels at that size, so both are drawn: an oval for most cells of a grid `cellMm` wide on the stone's
// own face, its edge held one pixel soft, the pits with a pale lip on the side below. One under a pixel wide fades out.
// Each oval sits anywhere in its cell and the four nearest cells are read: held to the cell's middle they stood in rows
// at 3840.
const PIT = { cellMm: 0.4, radius: [0.16, 0.3] as [number, number], share: 0.8, dark: 0.85, lip: 0.7, lipMm: 0.06, tileMm: 12 }
const SPECK = { cellMm: 0.17, radius: [0.22, 0.38] as [number, number], share: 0.8, dark: 0.7 }
const FLECK = { cellMm: 0.55, radius: [0.2, 0.36] as [number, number], share: 0.85, dark: 0.8, pale: 1.4, shift: 0.43 }
// The shared ring round the door is nine round lumps. The approved one is a ring of flat wedge stones, paler and warmer
// than the wall, on jambs of the same stone. Fall draws its own in the make; the shared ring and jambs above `fromMm`
// go behind the mortar with the wall's stones, and the made ring is toned by `crown` at its top, which
// reads brighter than the approved's, by `flank` at its sides, which read darker, and the jambs by `jamb`.
const RING = { crown: [2.4, 3.2, 3.85] as Rgb, flank: [7.9, 5.7, 5.05] as Rgb, crownFrom: [0.55, 0.9] as [number, number], jamb: [2.1, 1.55, 0.95] as Rgb, lampSide: [1.3, 1.35, 1.2] as Rgb, reachMm: 0.45, outMm: 1.5, fromMm: 0.35, insideMm: 0.1 }
// The made shingles are smooth. The approved ones are split wood: the grain map read through its levels along each one.
const SHAKE = { scale: 0.5, low: 0.35, span: 1.3, reachMm: 3.5 }
// The shared door is one smooth leaf. The approved one is planks: each a tone of its own, a dark groove between them,
// drawn across the door with the groove's edge held one pixel soft.
const PLANK = { wideMm: 0.84, groove: 0.16, dark: 0.92, tone: [0.4, 1.35] as [number, number], grain: [0.55, 0.9] as [number, number] }
const doorFrame = cottageFrame()
const glslOf = (c: Rgb): string => `vec3(${c[0].toFixed(4)}, ${c[1].toFixed(4)}, ${c[2].toFixed(4)})`
const chipped: Cover = {
  uniforms: {},
  pars: `
float fallPitIn(vec2 p, vec2 c, float px, float r0, float r1, float share) {
  vec2 h = fract(sin(vec2(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)))) * 43758.5453);
  float r = mix(r0, r1, fract(h.x * 7.31 + h.y * 3.17));
  vec2 d = (p - c - h) * vec2(1.0 + 0.8 * h.y, 1.0 + 0.8 * h.x);
  float soft = max(r * px, 1e-4);
  return (1.0 - smoothstep(r * r - soft, r * r + soft, dot(d, d))) * step(fract(h.x * 13.7 + h.y * 5.3), share) * clamp(2.0 * r / px, 0.0, 1.0);
}
float fallPitAt(vec2 p, float px, float r0, float r1, float share) {
  vec2 c = floor(p - 0.5);
  return max(
    max(fallPitIn(p, c, px, r0, r1, share), fallPitIn(p, c + vec2(1.0, 0.0), px, r0, r1, share)),
    max(fallPitIn(p, c + vec2(0.0, 1.0), px, r0, r1, share), fallPitIn(p, c + vec2(1.0, 1.0), px, r0, r1, share)));
}`,
  apply: `
{
  float fallChip = texture2D(map, vMapUv * ${CHIP.scale.toFixed(2)} + 0.61).r;
  float fallUpright = 1.0 - smoothstep(0.3, 0.6, abs(vObjN.y) / max(length(vObjN), 1e-4));
  float fallMade = villageStone * step(${WALLS.made.toFixed(2)}, fract(vSurf.x));
  diffuseColor.rgb *= mix(1.0, ${CHIP.low.toFixed(2)} + ${CHIP.span.toFixed(2)} * smoothstep(${CHIP.edges[0].toFixed(2)}, ${CHIP.edges[1].toFixed(2)}, fallChip), villageStone * fallUpright * (1.0 - ${MADE_FACE.even.toFixed(2)} * fallMade));
  vec2 fallAt = vStageLocal.xz - vec2(${cottage.x.toFixed(3)}, ${cottage.z.toFixed(3)});
  float fallAcross = dot(fallAt, vec2(${doorFrame.v[0].toFixed(5)}, ${doorFrame.v[1].toFixed(5)})) - ${cottage.door.across.toFixed(3)};
  float fallAlong = dot(fallAt, vec2(${doorFrame.u[0].toFixed(5)}, ${doorFrame.u[1].toFixed(5)})) - ${cottage.halfLength.toFixed(3)};
  float fallDoor = villageWood * step(abs(fallAcross), ${(cottage.door.width / 2 + 0.6).toFixed(3)}) * step(abs(fallAlong), 1.4) * step(vStageLocal.y, ${(doorFrame.floor + cottage.wall).toFixed(3)});
  float fallPlank = fallAcross / ${PLANK.wideMm.toFixed(3)};
  float fallSoft = max(fwidth(fallPlank), 1e-4);
  float fallGroove = smoothstep(${(0.5 - PLANK.groove).toFixed(3)} - fallSoft, ${(0.5 - PLANK.groove).toFixed(3)} + fallSoft, abs(fract(fallPlank) - 0.5));
  float fallBoard = ${PLANK.tone[0].toFixed(2)} + ${PLANK.tone[1].toFixed(2)} * fract(sin(floor(fallPlank) * 12.9898) * 43758.5453);
  float fallGrain = ${PLANK.grain[0].toFixed(2)} + ${PLANK.grain[1].toFixed(2)} * texture2D(map, vec2(fallAcross * 0.5, vStageLocal.y * 0.05) + 0.37).r;
  diffuseColor.rgb *= mix(1.0, fallBoard * fallGrain * (1.0 - ${PLANK.dark.toFixed(2)} * fallGroove), fallDoor);
  vec3 fallN = vObjN / max(length(vObjN), 1e-4);
  float fallNa = dot(fallN.xz, vec2(${doorFrame.v[0].toFixed(5)}, ${doorFrame.v[1].toFixed(5)}));
  float fallNl = dot(fallN.xz, vec2(${doorFrame.u[0].toFixed(5)}, ${doorFrame.u[1].toFixed(5)}));
  float fallTilt = mix(fallNl, fallNa, step(abs(fallNa), abs(fallNl)));
  float fallWide = abs(fallAcross + ${cottage.door.across.toFixed(3)}) - ${cottage.halfWidth.toFixed(3)};
  float fallLong = abs(fallAlong + ${cottage.halfLength.toFixed(3)}) - ${cottage.halfLength.toFixed(3)};
  float fallStack = step(abs(fallAcross + ${(cottage.door.across - cottage.chimney.across).toFixed(3)}), ${(cottage.chimney.half + CHIMNEY.reachMm).toFixed(3)}) * step(abs(fallAlong + ${(cottage.halfLength - cottage.chimney.along).toFixed(3)}), ${(cottage.chimney.halfAlong + CHIMNEY.reachMm).toFixed(3)}) * step(${(doorFrame.floor + cottage.wall + CHIMNEY.fromMm).toFixed(3)}, vStageLocal.y);
  float fallHouse = villageStone * step(fallWide, ${FACE.reachMm.toFixed(2)}) * step(fallLong, ${FACE.reachMm.toFixed(2)}) * (1.0 - fallStack * (1.0 - fallMade));
  float fallLit = smoothstep(${FACE.litAt[0].toFixed(2)}, ${FACE.litAt[1].toFixed(2)}, fallN.y) * (1.0 - smoothstep(0.8, 0.95, fallN.y));
  float fallUnder = smoothstep(${FACE.shadeAt[0].toFixed(2)}, ${FACE.shadeAt[1].toFixed(2)}, -fallN.y);
  float fallFlank = smoothstep(${FACE.flankAt[0].toFixed(2)}, ${FACE.flankAt[1].toFixed(2)}, abs(fallTilt));
  float fallTurn = fwidth(fallTilt);
  float fallCrack = (1.0 - smoothstep(0.5, 1.5, abs(fallTilt) / max(fallTurn, 1e-4))) * step(1e-3, fallTurn) * (1.0 - smoothstep(0.15, 0.35, abs(fallN.y))) * smoothstep(${FACE.cracked[0].toFixed(2)}, ${FACE.cracked[1].toFixed(2)}, villageMottle);
  float fallRough = mix(${FACE.rough[0].toFixed(2)}, ${MADE_FACE.rough[0].toFixed(2)}, fallMade) + mix(${FACE.rough[1].toFixed(2)}, ${MADE_FACE.rough[1].toFixed(2)}, fallMade) * smoothstep(0.35, 0.6, texture2D(map, vMapUv.yx * mix(${FACE.scale.toFixed(2)}, ${MADE_FACE.scale.toFixed(2)}, fallMade) + 0.23).r);
  vec3 fallFace = (1.0 + mix(${FACE.lit.toFixed(2)}, ${MADE_FACE.lit.toFixed(2)}, fallMade) * fallLit * ${glslOf(FACE.warm)}) * ((1.0 - mix(${FACE.shade.toFixed(2)}, ${MADE_FACE.shade.toFixed(2)}, fallMade) * fallUnder) * (1.0 - mix(${FACE.flank.toFixed(2)}, ${MADE_FACE.flank.toFixed(2)}, fallMade) * fallFlank) * (1.0 - ${FACE.crack.toFixed(2)} * fallCrack * (1.0 - fallMade)) * mix(1.0, fallRough, fallUpright));
  diffuseColor.rgb *= mix(vec3(1.0), fallFace, fallHouse);
  vec2 fallPitP = vMapUv * ${(PIT.tileMm / PIT.cellMm).toFixed(3)};
  float fallPitPx = max(max(fwidth(fallPitP.x), fwidth(fallPitP.y)), 1e-4);
  float fallPit = fallPitAt(fallPitP, fallPitPx, ${PIT.radius[0].toFixed(3)}, ${PIT.radius[1].toFixed(3)}, ${PIT.share.toFixed(2)});
  float fallPitOver = fallPitAt(fallPitP + vec2(0.0, ${(PIT.lipMm / PIT.cellMm).toFixed(3)}), fallPitPx, ${PIT.radius[0].toFixed(3)}, ${PIT.radius[1].toFixed(3)}, ${PIT.share.toFixed(2)});
  float fallSpeck = fallPitAt(vMapUv.yx * ${(PIT.tileMm / SPECK.cellMm).toFixed(3)} + 0.37, fallPitPx * ${(PIT.cellMm / SPECK.cellMm).toFixed(3)}, ${SPECK.radius[0].toFixed(3)}, ${SPECK.radius[1].toFixed(3)}, ${SPECK.share.toFixed(2)});
  diffuseColor.rgb *= mix(1.0, (1.0 - ${PIT.dark.toFixed(2)} * fallPit) * (1.0 + ${PIT.lip.toFixed(2)} * fallPitOver * (1.0 - fallPit)) * (1.0 - ${SPECK.dark.toFixed(2)} * fallSpeck), fallMade * fallHouse * fallUpright);
  vec2 fallFleckP = vMapUv * ${(PIT.tileMm / FLECK.cellMm).toFixed(3)} + 0.19;
  float fallFleckPx = max(max(fwidth(fallFleckP.x), fwidth(fallFleckP.y)), 1e-4);
  float fallHole = fallPitAt(fallFleckP, fallFleckPx, ${FLECK.radius[0].toFixed(3)}, ${FLECK.radius[1].toFixed(3)}, ${FLECK.share.toFixed(2)});
  float fallFleck = fallPitAt(fallFleckP.yx + ${FLECK.shift.toFixed(2)}, fallFleckPx, ${FLECK.radius[0].toFixed(3)}, ${FLECK.radius[1].toFixed(3)}, ${FLECK.share.toFixed(2)});
  diffuseColor.rgb *= mix(1.0, (1.0 - ${FLECK.dark.toFixed(2)} * fallHole) * (1.0 + ${FLECK.pale.toFixed(2)} * fallFleck * (1.0 - fallHole)), fallMade * fallStack * fallUpright);
  float fallShake = villageWood * step(${(doorFrame.floor + cottage.wall).toFixed(3)}, vStageLocal.y) * step(fallWide, ${SHAKE.reachMm.toFixed(2)}) * step(fallLong, ${SHAKE.reachMm.toFixed(2)});
  diffuseColor.rgb *= mix(1.0, ${SHAKE.low.toFixed(2)} + ${SHAKE.span.toFixed(2)} * smoothstep(0.3, 0.7, texture2D(map, vMapUv * ${SHAKE.scale.toFixed(2)} + 0.41).g), fallShake);
}
`,
}
const TIMBER: Rgb = [0.4, 0.42, 0.34]
const CASING = { tone: [0.1, 0.085, 0.1] as Rgb, reachMm: 1.1, deepMm: 1.4 }
const DRY: readonly Rgb[] = [[0.42, 0.16, 0.05], [0.5, 0.26, 0.07], [0.3, 0.12, 0.05], [0.4, 0.3, 0.1]]
// The shared shrubs are one soft mass. Dry leaves stand apart: each takes its own tone and its own depth of shade.
const BUSH = { gain: 5.2, cap: 2, low: 0.35 }
const GROUND = { soil: 0.16, tint: [0.8, 0.58, 0.55] as Rgb, mossTone: [0.02, 0.038, 0.034] as Rgb, leaf: 0.68, grey: 0.85, mould: [0.83, 0.8, 0.72] as Rgb, cover: 1.0, moss: 0.12, leafScale: 1.0, soilMm: 0.26, wideMm: 0.5, leafMm: 0.34 }
// The stage's light on a ripple of the pond is a highlight far over white on one pixel. Where the lens blurs the water
// each of its samples leaves that pixel as a hard dot of its own, so there a sample carries less of the highlight: all
// of it while the blur circle is under `sharpPx` pixels across, which the samples cover, and from `blurPx` on no more
// than `ceiling`, in linear light.
const POND_DOT = { ceiling: 0.06, sharpPx: 6, blurPx: 24 }
const WATER = { rough: 0.07, rippleMm: 0.18, lamp: 4.5, pane: 1.6, pumpkin: 4.5, tight: 0.003, wide: 0.012, wideShare: 0.012, calm: 0.3, lowMm: 3.4, fog: 0.2, trunkMm: 3.4, dim: 0.85, shore: [0.9, 0.99] as [number, number] }

const TALL_LAMP = { reachMm: 2.6, neckMm: 9.5, post: [1.6, 1.2] as [number, number], head: [1.5, 1.5] as [number, number] }
const foot = lampFoot()

function tallLamp(p: Point): Point {
  const h = p[1] - foot[1]
  const head = h > TALL_LAMP.neckMm
  const wide = head ? TALL_LAMP.head[0] : TALL_LAMP.post[0]
  const up = head ? TALL_LAMP.neckMm * TALL_LAMP.post[1] + (h - TALL_LAMP.neckMm) * TALL_LAMP.head[1] : h * TALL_LAMP.post[1]
  return [foot[0] + (p[0] - foot[0]) * wide, foot[1] + up, foot[2] + (p[2] - foot[2]) * wide]
}

function stretched(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = source.clone()
  const P = g.getAttribute('position')
  for (let i = 0; i < P.count; i++) {
    const q = tallLamp([P.getX(i), P.getY(i), P.getZ(i)])
    P.setXYZ(i, q[0], q[1], q[2])
  }
  return g
}

const flame = tallLamp(lampFlame())
const STACK = { fromMm: 17.6, keep: 0.84, reachMm: 0.5, capMm: 0.8 }
const BUSHES = shrubs().filter((s) => !isIvy(s.r))
const IVY = shrubs().filter((s) => isIvy(s.r))
const inIvy = (x: number, y: number, z: number): boolean => IVY.some((s) => Math.hypot((x - s.centre[0]) / s.r[0], (y - s.centre[1]) / s.r[1], (z - s.centre[2]) / s.r[2]) < 1.5)

function bushDistance(x: number, y: number, z: number): number {
  let d = Infinity
  for (const s of BUSHES) {
    const k = Math.hypot((x - s.centre[0]) / s.r[0], (y - s.centre[1]) / s.r[1], (z - s.centre[2]) / s.r[2])
    d = Math.min(d, (k - 1) * Math.min(s.r[0], s.r[1], s.r[2]))
  }
  return d
}
const mirrored: Point = [flame[0], flame[1] - WATER.lowMm, flame[2]]
const attic = atticAt()
const pumpkinLights = PUMPKINS.map((p) => pumpkinFace(p, 0.55, 0.05))
// The approved door has warm light at its foot, on the step and up the planks.
const doorFoot: Point = cottagePoint(cottage.door.across + 1.2, 1.2, cottage.halfLength + 2.2)
// The approved pier right of the door stands in the lamp's light, brightest under the eave's foot (214,184,136).
const pierAt: Point = cottagePoint(cottage.door.across + cottage.door.width / 2 + 2.6, cottage.door.height - 2.8, cottage.halfLength + 6)
const pumpkinPools = PUMPKINS.map((p): Point => {
  const f = pumpkinFace(p, 1.45)
  return [f[0], groundAt(f[0], f[2]) + 1.1, f[2]]
})
const pondAt: Point = [anchors.pond[0], groundAt(pond.x, pond.z) + POND.liftMm, anchors.pond[2]]

const list: InnerLight[] = [
  { at: flame, color: tones.lampLight, ...LAMP },
  { at: anchors.window, color: tones.purpleLight, ...WINDOW },
  { at: anchors.sideWindow, color: tones.greenLight, ...SIDE },
  { at: attic, color: tones.greenLight, ...ATTIC_LIGHT },
  ...pumpkinLights.map((at, i): InnerLight => ({ at, color: tones.pumpkinLight, power: PUMPKIN.power, reachMm: PUMPKIN.reachMm, flicker: PUMPKIN.flicker, cycles: PUMPKIN.cycles, phase: 0.27 + 0.41 * i })),
  { at: pondAt, color: tones.pondLight, power: POND.power, reachMm: POND.reachMm, flicker: POND.flicker, cycles: POND.cycles, phase: POND.phase },
]

export const innerLights = (): InnerLight[] => list

const sources = (on: typeof NEAR | typeof NEAR_WALL, lampTone: Rgb, made = false): GlowSource[] => [
  ...bounce(on === NEAR ? BOUNCE.fence.onGround : BOUNCE.fence.power),
  { at: flame, color: lampTone, ...on.lamp },
  { at: anchors.window, color: tones.purpleLight, ...on.pane },
  { at: anchors.sideWindow, color: tones.greenLight, ...on.greenPane },
  ...(on.greenRing.power > 0 ? [{ at: anchors.sideWindow, color: tones.greenLight, ...on.greenRing }] : []),
  { at: attic, color: tones.greenLight, ...on.atticPane },
  ...pumpkinPools.map((at): GlowSource => ({ at, color: tones.pumpkinLight, ...on.pumpkin })),
  { at: doorFoot, color: tones.pumpkinLight, ...on.door },
  ...(made ? [{ at: pierAt, color: lampTone, ...PIER }, ...fenceEnds()] : []),
]

// Light the glass and the lit fog throw back: on the faces of the fence the viewer sees, on the cottage's side wall and
// on the rocks of the east bank, which the key (upper right) and the lamp all miss. The approved shows them lit,
// grey-brown, olive and pale green.
const BOUNCE = { fence: { color: [0.78, 0.76, 0.6] as Rgb, power: 5, onGround: 0.8, reachMm: 9, ends: 2.6, outMm: 5, upMm: 6.5, far: [0.1, 0.9] as [number, number], farPower: 4.5 }, side: { color: [0.86, 0.9, 0.66] as Rgb, power: 6, reachMm: 13, ends: 2.4, outMm: 9, upMm: 7, alongMm: 2 }, bank: { color: [0.8, 0.95, 0.7] as Rgb, power: 7, reachMm: 10, ends: 2.4, outMm: 7, upMm: 5 } }

// The one source at the middle of the fence leaves its two ends dark. The approved fence carries a pale edge on every
// board, so fall's own boards get the same light at each end.
function fenceEnds(): GlowSource[] {
  const dx = fence.to[0] - fence.from[0]
  const dz = fence.to[1] - fence.from[1]
  const len = Math.hypot(dx, dz)
  const out = dx / len > 0 ? [-dz / len, dx / len] : [dz / len, -dx / len]
  return BOUNCE.fence.far.map((t): GlowSource => {
    const x = fence.from[0] + dx * t + out[0]! * BOUNCE.fence.outMm
    const z = fence.from[1] + dz * t + out[1]! * BOUNCE.fence.outMm
    return { at: [x, groundAt(x, z) + BOUNCE.fence.upMm, z], color: BOUNCE.fence.color, power: BOUNCE.fence.farPower, reachMm: BOUNCE.fence.reachMm, ends: BOUNCE.fence.ends }
  })
}

function bounce(fencePower: number): GlowSource[] {
  const dx = fence.to[0] - fence.from[0]
  const dz = fence.to[1] - fence.from[1]
  const len = Math.hypot(dx, dz)
  const out = dx / len > 0 ? [-dz / len, dx / len] : [dz / len, -dx / len]
  const fx = (fence.from[0] + fence.to[0]) / 2 + out[0]! * BOUNCE.fence.outMm
  const fz = (fence.from[1] + fence.to[1]) / 2 + out[1]! * BOUNCE.fence.outMm
  const f = cottageFrame()
  const across = -(cottage.halfWidth + BOUNCE.side.outMm)
  const sx = cottage.x + across * f.v[0] + BOUNCE.side.alongMm * f.u[0]
  const sz = cottage.z + across * f.v[1] + BOUNCE.side.alongMm * f.u[1]
  const rocks = ROCKS.map(rockCentre)
  const bx = rocks.reduce((m, c) => m + c[0], 0) / rocks.length
  const bz = rocks.reduce((m, c) => m + c[2], 0) / rocks.length + BOUNCE.bank.outMm
  return [
    { at: [bx, groundAt(bx, bz) + BOUNCE.bank.upMm, bz], color: BOUNCE.bank.color, power: BOUNCE.bank.power, reachMm: BOUNCE.bank.reachMm, ends: BOUNCE.bank.ends },
    { at: [fx, groundAt(fx, fz) + BOUNCE.fence.upMm, fz], color: BOUNCE.fence.color, power: fencePower, reachMm: BOUNCE.fence.reachMm, ends: BOUNCE.fence.ends },
    { at: [sx, f.floor + BOUNCE.side.upMm, sz], color: BOUNCE.side.color, power: BOUNCE.side.power, reachMm: BOUNCE.side.reachMm, ends: BOUNCE.side.ends },
  ]
}

const gain = { value: 1 }
const clock = { value: 0 }
const glsl = (c: Rgb): string => `vec3(${c[0].toFixed(4)}, ${c[1].toFixed(4)}, ${c[2].toFixed(4)})`
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const wave = (x: number, y: number, z: number): number => 0.5 + 0.25 * Math.sin(x * 1.31 + z * 0.77 + 1.7) * Math.sin(z * 1.13 - x * 0.41 + y * 0.9 + 0.6) + 0.25 * Math.sin(x * 2.9 + y * 2.3 + 4.1) * Math.sin(z * 3.3 + y * 1.7 + 2.2)

export async function prepare(): Promise<void> {
  await Promise.all([prepareVillage(), prepareModel(MODEL)])
}

const lowered = (p: Point): Point => {
  const foot = groundAt(p[0], p[2]) - FENCE.footMm
  return [p[0], foot + (p[1] - foot) * FENCE.keep, p[2]]
}
const MADE = fenceBoards()
const BOARDS = MADE.filter((b) => !b.hidden).map((b) => ({ ...b, a: lowered(b.a), b: lowered(b.b), wide: b.post && !b.picket ? b.wide * POST.keep : b.wide }))
const POSTS = MADE.filter((b) => b.post && !b.picket)
function narrowed(at: Point): Point {
  for (const b of POSTS) {
    const e: Point = [b.b[0] - b.a[0], b.b[1] - b.a[1], b.b[2] - b.a[2]]
    const t = ((at[0] - b.a[0]) * e[0] + (at[1] - b.a[1]) * e[1] + (at[2] - b.a[2]) * e[2]) / (e[0] * e[0] + e[1] * e[1] + e[2] * e[2])
    if (t < -0.08 || t > 1.08) continue
    const ox = at[0] - b.a[0] - e[0] * t
    const oz = at[2] - b.a[2] - e[2] * t
    const along = ox * b.out[1] - oz * b.out[0]
    if (Math.abs(ox * b.out[0] + oz * b.out[1]) > POST.deepMm || Math.abs(along) > b.wide / 2 + POST.slackMm) continue
    const cut = along * (1 - POST.keep * (1 - POST.point * smooth(POST.from, 1, t)))
    return [at[0] - b.out[1] * cut, at[1], at[2] + b.out[0] * cut]
  }
  return at
}
const fenceBox = BOARDS.reduce(
  (m, b) => ({ x0: Math.min(m.x0, b.a[0], b.b[0]), x1: Math.max(m.x1, b.a[0], b.b[0]), z0: Math.min(m.z0, b.a[2], b.b[2]), z1: Math.max(m.z1, b.a[2], b.b[2]) }),
  { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity },
)

const madeBox = MADE.reduce(
  (m, b) => ({ x0: Math.min(m.x0, b.a[0] - 3, b.b[0] - 3), x1: Math.max(m.x1, b.a[0] + 3, b.b[0] + 3), z0: Math.min(m.z0, b.a[2] - 3, b.b[2] - 3), z1: Math.max(m.z1, b.a[2] + 3, b.b[2] + 3) }),
  { x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity },
)

const inFence = (x: number, y: number, z: number): boolean => {
  const dx = fence.to[0] - fence.from[0]
  const dz = fence.to[1] - fence.from[1]
  const t = Math.min(1.1, Math.max(-0.1, ((x - fence.from[0]) * dx + (z - fence.from[1]) * dz) / (dx * dx + dz * dz)))
  if (Math.hypot(x - fence.from[0] - dx * t, z - fence.from[1] - dz * t) > FENCE.reachMm) return false
  const up = y - groundAt(x, z)
  return up > -1.5 && up < fence.height + 2
}

const frame = cottageFrame()
function cottageLocal(x: number, z: number): { across: number; along: number } {
  const dx = x - cottage.x
  const dz = z - cottage.z
  return { across: dx * frame.v[0] + dz * frame.v[1], along: dx * frame.u[0] + dz * frame.u[1] }
}


function inCasing(across: number, up: number, along: number): boolean {
  const w = cottage.window
  const s = cottage.sideWindow
  const gable = Math.abs(across - w.across) < w.width / 2 + CASING.reachMm && Math.abs(along - cottage.halfLength) < CASING.deepMm && up > w.sill - CASING.reachMm && up < w.sill + w.height + CASING.reachMm
  const side = Math.abs(along - s.along) < s.width / 2 + CASING.reachMm && Math.abs(across + cottage.halfWidth) < CASING.deepMm && up > s.sill - CASING.reachMm && up < s.sill + s.height + CASING.reachMm
  return gable || side
}

function nearPath(x: number, z: number): boolean {
  if (steps.some(([sx, sz]) => Math.hypot(x - sx, z - sz) < PATH.stepMm)) return true
  for (let i = 0; i < PATH_LINE.length - 1; i++) {
    const [ax, az] = PATH_LINE[i]!
    const [bx, bz] = PATH_LINE[i + 1]!
    const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)))
    if (Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t) < PATH.reachMm) return true
  }
  return false
}

type Column = THREE.BufferAttribute | THREE.InterleavedBufferAttribute
function flattened(P: Column, N: Column, i: number, C?: Column): void {
  const x = P.getX(i)
  const z = P.getZ(i)
  const up = P.getY(i) - groundAt(x, z)
  if (up < PATH.lowMm || up > PATH.topMm || !nearPath(x, z)) return
  P.setY(i, groundAt(x, z) + up * PATH.keep)
  if (C) {
    const k = N.getY(i) < PATH.sideBelow ? PATH.gap : 1
    C.setXYZ(i, C.getX(i) * PATH.slab[0] * k, C.getY(i) * PATH.slab[1] * k, C.getZ(i) * PATH.slab[2] * k)
  }
  const n = [N.getX(i), N.getY(i) / PATH.keep, N.getZ(i)]
  const len = Math.hypot(n[0]!, n[1]!, n[2]!)
  if (len > 0) N.setXYZ(i, n[0]! / len, n[1]! / len, n[2]! / len)
}

// The make marks every second picket black. Folded to one point under the ground it is not drawn, and the mesh keeps
// its count of triangles at every level. The boards left are lowered here toward the approved fence, which tops out
// near the pumpkin's crown and leaves the door free.
function* thinned(source: THREE.BufferGeometry): Generator<void, THREE.BufferGeometry> {
  const g = source.clone()
  const P = g.getAttribute('position')
  const N = g.getAttribute('normal')
  const C = g.getAttribute('color')
  const S = g.getAttribute('uv1')
  const under: Point = [fence.from[0], groundAt(fence.from[0], fence.from[1]) - FENCE.sinkMm, fence.from[1]]
  for (let i = 0; i < P.count; i++) {
    if (i % ROW === 0) yield
    const kind = Math.floor(S.getX(i) + 0.001)
    if (kind === 0 && S.getX(i) > WALLS.made) {
      const c = cottageLocal(P.getX(i), P.getZ(i))
      const up = P.getY(i) - frame.floor
      const n = wave(P.getX(i), P.getY(i), P.getZ(i))
      const na = N.getX(i) * frame.v[0] + N.getZ(i) * frame.v[1]
      const nl = N.getX(i) * frame.u[0] + N.getZ(i) * frame.u[1]
      if (stackAt(c, up)) {
        const da = (c.across - cottage.chimney.across) / cottage.chimney.half
        const dl = (c.along - cottage.chimney.along) / cottage.chimney.halfAlong
        const capped = up > STACK.fromMm + (cottage.chimney.top - STACK.fromMm) * STACK.keep - STACK.capMm
        const sunk = capped ? 1 : WALLS.gap + (1 - WALLS.gap) * smooth(WALLS.turned[0], WALLS.turned[1], Math.abs(da) > Math.abs(dl) ? Math.sign(da) * na : Math.sign(dl) * nl)
        const face = c.across < cottage.chimney.across - cottage.chimney.half - CHIMNEY.sideMm ? CHIMNEY.side : CHIMNEY.front
        const v = (CHIMNEY.madeVary[0] + CHIMNEY.madeVary[1] * n) * sunk
        C.setXYZ(i, C.getX(i) * face[0] * v, C.getY(i) * face[1] * v, C.getZ(i) * face[2] * v)
        continue
      }
      const t = stoned(c, up, [C.getX(i), C.getY(i), C.getZ(i)], n, true)
      const set = ringed(c, up)
      const warm = !set ? WHITE : arched(up, c.across - cottage.door.across)
      const gable = c.along > cottage.halfLength - STONE.faceMm
      const sunk = set ? 1 : WALLS.gap + (1 - WALLS.gap) * smooth(WALLS.turned[0], WALLS.turned[1], gable ? nl : -na)
      const lamp = gable ? washed(c, up, set) : WHITE
      C.setXYZ(i, t[0] * warm[0] * lamp[0] * sunk, t[1] * warm[1] * lamp[1] * sunk, t[2] * warm[2] * lamp[2] * sunk)
      continue
    }
    if (kind === 0) flattened(P, N, i, C)
    if (kind !== 1) continue
    const at: Point = [P.getX(i), P.getY(i), P.getZ(i)]
    if (C.getX(i) + C.getY(i) + C.getZ(i) === 0) P.setXYZ(i, under[0], under[1], under[2])
    else if (at[0] > madeBox.x0 && at[0] < madeBox.x1 && at[2] > madeBox.z0 && at[2] < madeBox.z1 && boardDistance(at[0], at[1], at[2], MADE) < FENCE.nearMm) {
      const q = narrowed(at)
      P.setXYZ(i, q[0], lowered(q)[1], q[2])
    }
  }
  return g
}

function stackAt(c: { across: number; along: number }, up: number): boolean {
  return up > cottage.wall + CHIMNEY.fromMm && Math.abs(c.across - cottage.chimney.across) < cottage.chimney.half + CHIMNEY.reachMm && Math.abs(c.along - cottage.chimney.along) < cottage.chimney.halfAlong + CHIMNEY.reachMm
}

function stoned(c: { across: number; along: number }, up: number, tone: Rgb, n: number, near: boolean): Rgb {
  const [r, gr, b] = tone
  const m = (1 - smooth(0, MOSS.tallMm, up)) * (0.35 + 0.65 * n) + 0.35 * smooth(0.55, 0.8, n)
  const k = Math.min(1, Math.max(0, m))
  const soot = near ? 1 - MOSS.soot * smooth(cottage.wall, cottage.wall + 6, up) : 1
  const lum = 0.3 * r + 0.6 * gr + 0.1 * b
  const lit = 1 - Math.exp(-Math.pow(lum / STONE.knee, STONE.power))
  const onGable = near && c.along > cottage.halfLength - STONE.faceMm
  const drop = onGable ? 1 - smooth(cottage.window.sill + cottage.window.height, cottage.window.sill + cottage.window.height + STONE.lowMm, up) : 0
  const floor = onGable ? STONE.lowFloor + (STONE.gableFloor - STONE.lowFloor) * (1 - drop) : STONE.floor
  const bite = ((STONE.top * (floor + (1 - floor) * lit)) / Math.max(lum, 1e-4)) * soot
  const corner = 1 - smooth(-cottage.halfWidth, 0.5 * cottage.halfWidth, c.across)
  const tint = (j: number): number => STONE.gable[j]! * (STONE.high[j]! * (1 + (STONE.corner[j]! - 1) * corner) * (1 - drop) + STONE.low[j]! * drop)
  const face: Rgb = !near ? WHITE : onGable ? [tint(0), tint(1), tint(2)] : c.across < STONE.faceMm - cottage.halfWidth ? STONE.side : WHITE
  return [
    (lum + (r - lum) * lit) * (MOSS.high[0] + (MOSS.low[0] - MOSS.high[0]) * k) * bite * STONE.tone[0] * face[0],
    (lum + (gr - lum) * lit) * (MOSS.high[1] + (MOSS.low[1] - MOSS.high[1]) * k) * bite * STONE.tone[1] * face[1] * (1 + STONE.mossed * Math.pow(1 - lit, 3) * drop),
    (lum + (b - lum) * lit) * (MOSS.high[2] + (MOSS.low[2] - MOSS.high[2]) * k) * bite * STONE.tone[2] * face[2],
  ]
}

const inBox = (x: number, y: number, cx: number, half: number, y0: number, y1: number): boolean => Math.abs(x - cx) < half && y > y0 && y < y1
const opening = (x: number, up: number, w: { across?: number; along?: number; width: number; height: number; sill: number }): boolean => {
  const cx = w.across ?? w.along ?? 0
  return inBox(x, up, cx, w.width / 2 + 0.42, w.sill - 0.95, w.sill + w.height + 1.25) || inBox(x, up, cx, w.width / 2 + 0.98, w.sill + w.height + 0.3, w.sill + w.height + 1.42) || inBox(x, up, cx, w.width / 2 + 0.88, w.sill - 0.95, w.sill - 0.25)
}

// The shared gable stones are cut at the rake. Their cut tops face up and were toned as roof, which left pale flecks
// under the bargeboard, so what lies in the wall's depth below the rake is wall.
const rakeAt = (across: number): number => cottage.wall + cottage.rise * (1 - Math.abs(across) / cottage.halfWidth)

function arched(up: number, dx: number): Rgb {
  const over = (up - cottage.door.height + cottage.door.width / 2) / WALLS.doorMm
  const side = smooth(0, 1.5, dx)
  const lamp = (j: number): number => 1 + (RING.lampSide[j]! - 1) * side
  if (over < 0) return [RING.jamb[0] * lamp(0), RING.jamb[1] * lamp(1), RING.jamb[2] * lamp(2)]
  const w = smooth(RING.crownFrom[0], RING.crownFrom[1], over)
  const tone = (j: number): number => (RING.flank[j]! * lamp(j)) * (1 - w) + RING.crown[j]! * w
  return [tone(0), tone(1), tone(2)]
}

function washed(c: { across: number; along: number }, up: number, set: boolean): Rgb {
  const spring = cottage.door.height - cottage.door.width / 2
  const w = smooth(-0.3, 0.6, c.across - cottage.door.across - cottage.door.width / 2) * (1 - smooth(spring + (set ? 0 : 1), spring + (set ? 0.5 : PIER.topMm), up))
  const tone = set ? PIER.jamb : PIER.stone
  return [1 + (tone[0] - 1) * w, 1 + (tone[1] - 1) * w, 1 + (tone[2] - 1) * w]
}

function ringed(c: { across: number; along: number }, up: number): boolean {
  const front = c.along - cottage.halfLength
  const dx = c.across - cottage.door.across
  const spring = cottage.door.height - cottage.door.width / 2
  if (front < -WALLS.deepMm || front > RING.outMm || up < RING.fromMm || Math.abs(dx) > WALLS.doorMm + RING.reachMm) return false
  return up < spring || Math.hypot(dx, up - spring) < WALLS.doorMm + RING.reachMm
}

function buried(c: { across: number; along: number }, up: number, rough: number): boolean {
  if (rough > WALLS.mortar || up < WALLS.lowMm) return false
  const front = c.along - cottage.halfLength
  const dx = c.across - cottage.door.across
  const spring = cottage.door.height - cottage.door.width / 2
  if (front > -WALLS.deepMm && front < RING.outMm && up > RING.fromMm && Math.abs(dx) < WALLS.doorMm + RING.reachMm && (up < spring ? Math.abs(dx) > cottage.door.width / 2 - RING.insideMm : Math.hypot(dx, up - spring) < WALLS.doorMm + RING.reachMm && Math.hypot(dx, up - spring) > cottage.door.width / 2 - RING.insideMm)) return true
  if (front > -WALLS.deepMm && front < WALLS.proudMm && Math.abs(c.across) < cottage.halfWidth + 0.5 && up < cottage.wall + cottage.rise) {
    if (Math.abs(dx) < WALLS.doorMm && (up < spring || Math.hypot(dx, up - spring) < WALLS.doorMm)) return false
    if (Math.abs(dx) < WALLS.keyMm && up < spring + WALLS.doorMm + 0.5) return up > RING.fromMm
    return !opening(c.across, up, cottage.window)
  }
  const left = -c.across - cottage.halfWidth
  if (left > -WALLS.deepMm && left < WALLS.proudMm && Math.abs(c.along) < cottage.halfLength + 0.5 && up < cottage.wall + 0.3) return !opening(c.along, up, cottage.sideWindow)
  return false
}

function* autumn(source: THREE.BufferGeometry): Generator<void, THREE.BufferGeometry> {
  const g = source.clone()
  const P = g.getAttribute('position')
  const N = g.getAttribute('normal')
  const C = g.getAttribute('color')
  const S = g.getAttribute('uv1')
  for (let i = 0; i < P.count; i++) {
    if (i % ROW === 0) yield
    const x = P.getX(i)
    const y = P.getY(i)
    const z = P.getZ(i)
    const kind = Math.floor(S.getX(i) + 0.001)
    let r = C.getX(i)
    let gr = C.getY(i)
    let b = C.getZ(i)
    const n = wave(x, y, z)
    if (kind === 2 && Math.hypot(x - foot[0], z - foot[2]) < TALL_LAMP.reachMm && y > foot[1] - 0.5) {
      const q = tallLamp([x, y, z])
      P.setXYZ(i, q[0], q[1], q[2])
    }
    const cl = cottageLocal(x, z)
    const inStack = Math.abs(cl.across - cottage.chimney.across) < cottage.chimney.half + STACK.reachMm && Math.abs(cl.along - cottage.chimney.along) < cottage.chimney.halfAlong + STACK.reachMm && y - frame.floor > STACK.fromMm
    if (inStack) {
      const top = frame.floor + STACK.fromMm + (y - frame.floor - STACK.fromMm) * STACK.keep
      if (kind === 2) P.setXYZ(i, x, Math.min(top, frame.floor + STACK.fromMm + (cottage.chimney.top - STACK.fromMm) * STACK.keep - 0.6), z)
      else P.setY(i, top)
    }
    if (kind === 3 && inIvy(x, y, z)) {
      P.setXYZ(i, IVY[0]!.centre[0], groundAt(IVY[0]!.centre[0], IVY[0]!.centre[2]) - FENCE.sinkMm, IVY[0]!.centre[2])
    } else if (inFence(x, y, z) && kind === 1) {
      P.setXYZ(i, fence.from[0], groundAt(fence.from[0], fence.from[1]) - FENCE.sinkMm, fence.from[1])
    } else if (kind === 3) {
      const lum = Math.min(BUSH.cap, (0.3 * r + 0.6 * gr + 0.1 * b) * BUSH.gain) * (BUSH.low + (1 - BUSH.low) * wave(x * 5.3, y * 6.1, z * 4.7))
      const tone = DRY[Math.floor(wave(x * 7.1, y * 6.7, z * 7.3) * 3.999)]!
      r = tone[0] * lum
      gr = tone[1] * lum
      b = tone[2] * lum
    } else if (kind === 0) {
      const c = cottageLocal(x, z)
      const up = y - frame.floor
      const near = Math.abs(c.across) < cottage.halfWidth + 3.5 && Math.abs(c.along) < cottage.halfLength + 3.5
      const stack = near && stackAt(c, up)
      if (near && !stack) {
        const na = N.getX(i) * frame.v[0] + N.getZ(i) * frame.v[1]
        const nl = N.getX(i) * frame.u[0] + N.getZ(i) * frame.u[1]
        if (Math.max(Math.abs(na), Math.abs(nl)) > FACE.flatFrom) {
          const side = Math.abs(na) >= Math.abs(nl)
          const out = (side ? Math.sign(na) : Math.sign(nl)) * Math.sqrt(1 - FACE.split * FACE.split)
          const lean = ((side ? nl : na) >= 0 ? 1 : -1) * FACE.split
          const fa = side ? out : lean
          const fl = side ? lean : out
          const nx = fa * frame.v[0] + fl * frame.u[0]
          const ny = N.getY(i) * (1 - FACE.flat)
          const nz = fa * frame.v[1] + fl * frame.u[1]
          const len = Math.hypot(nx, ny, nz)
          N.setXYZ(i, nx / len, ny / len, nz / len)
        }
      }
      const onPath = y - groundAt(x, z) < PATH.highMm && [...steps, ...stones].some(([sx, sz]) => Math.hypot(x - sx, z - sz) < PATH.nearMm)
      if (onPath) {
        flattened(P, N, i)
        r *= PATH.tone[0] * (0.8 + 0.4 * n)
        gr *= PATH.tone[1] * (0.8 + 0.4 * n)
        b *= PATH.tone[2] * (0.8 + 0.4 * n)
      } else if (stack) {
        const lum = 0.3 * r + 0.6 * gr + 0.1 * b
        const v = CHIMNEY.top * (1 - Math.exp(-Math.pow(lum / CHIMNEY.knee, CHIMNEY.power))) * (CHIMNEY.vary[0] + CHIMNEY.vary[1] * n)
        r = v * CHIMNEY.tone[0]
        gr = v * CHIMNEY.tone[1]
        b = v * CHIMNEY.tone[2]
      } else if (near && up > cottage.wall - 1.2 && Math.abs(c.across) > 0.01 && N.getY(i) > 0.25 && (c.along < cottage.halfLength - STONE.faceMm || (up > rakeAt(c.across) - STONE.eaveMm && !(c.along < cottage.halfLength + WALLS.proudMm && up < rakeAt(c.across))))) {
        const lum = 0.3 * r + 0.6 * gr + 0.1 * b
        r = (lum * ROOF.grey + r * (1 - ROOF.grey)) * ROOF.tone[0]
        gr = (lum * ROOF.grey + gr * (1 - ROOF.grey)) * ROOF.tone[1]
        b = (lum * ROOF.grey + b * (1 - ROOF.grey)) * ROOF.tone[2]
      } else {
        const t = stoned(c, up, [r, gr, b], n, near)
        const rough = S.getX(i) - kind
        const sunk = near && buried(c, up, rough)
        const bed = near && rough > WALLS.mortar && (Math.abs(c.along - cottage.halfLength) < 1.2 || Math.abs(c.across + cottage.halfWidth) < 1.2)
        const hide = sunk ? WALLS.dark : bed ? WALLS.bed : 1
        r = t[0] * hide
        gr = t[1] * hide
        b = t[2] * hide
        if (sunk) {
          const da = Math.max(WALLS.backMm - cottage.halfWidth, Math.min(cottage.halfWidth - WALLS.backMm, c.across)) - c.across
          const dl = Math.max(WALLS.backMm - cottage.halfLength, Math.min(cottage.halfLength - WALLS.backMm, c.along)) - c.along
          P.setXYZ(i, x + da * frame.v[0] + dl * frame.u[0], y, z + da * frame.v[1] + dl * frame.u[1])
        }
      }
    } else if (kind === 1) {
      const c = cottageLocal(x, z)
      if (inCasing(c.across, y - frame.floor, c.along)) {
        const lum = 0.3 * r + 0.6 * gr + 0.1 * b
        r = lum * CASING.tone[0]
        gr = lum * CASING.tone[1]
        b = lum * CASING.tone[2]
      } else if (Math.abs(c.across - cottage.door.across) < cottage.door.width / 2 + 0.6 && Math.abs(c.along - cottage.halfLength) < 1.4 && y - frame.floor < cottage.wall) {
        r *= DOOR[0]
        gr *= DOOR[1]
        b *= DOOR[2]
      } else if (Math.abs(c.across) < cottage.halfWidth + 3.5 && Math.abs(c.along) < cottage.halfLength + 3.5 && y - frame.floor > cottage.wall - 1.2 && N.getY(i) > 0.25) {
        const lum = 0.3 * r + 0.6 * gr + 0.1 * b
        const bend = (Math.pow(lum / ROOF.mid, ROOF.bend) * ROOF.mid) / Math.max(lum, 1e-4) * (ROOF.patch[0] + (ROOF.patch[1] - ROOF.patch[0]) * wave(x * 0.9, y * 0.9, z * 0.9))
        r = (lum * ROOF.grey + r * (1 - ROOF.grey)) * ROOF.tone[0] * bend
        gr = (lum * ROOF.grey + gr * (1 - ROOF.grey)) * ROOF.tone[1] * bend
        b = (lum * ROOF.grey + b * (1 - ROOF.grey)) * ROOF.tone[2] * bend
      } else {
        const lum = 0.3 * r + 0.6 * gr + 0.1 * b
        r = (0.5 * lum + 0.5 * r) * TIMBER[0]
        gr = (0.5 * lum + 0.5 * gr) * TIMBER[1]
        b = (0.5 * lum + 0.5 * b) * TIMBER[2]
      }
    }
    C.setXYZ(i, r, gr, b)
  }
  return g
}

function groundMaterial(): THREE.MeshStandardMaterial {
  return stageMaterial({
    part: PART,
    standIn: false,
    inside: true,
    miniature: true,
    vertexColors: true,
    map: texture(EARTH),
    roughness: 0.95,
    metalness: 0,
    change: 'miniature',
    key: 'village-ground-fall',
    hook: (shader) => {
      Object.assign(shader.uniforms, { uGlowGain: gain, uLitter: { value: texture(LITTER) } })
      shader.vertexShader = shader.vertexShader.replace('#include <uv_pars_vertex>', `#include <uv_pars_vertex>\n${SURFACE_VERT_PARS}`).replace('#include <uv_vertex>', `#include <uv_vertex>\n${SURFACE_VERT_MAIN}`)
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_pars_fragment>',
          `#include <map_pars_fragment>
${BUMP_GLSL}
uniform sampler2D uLitter;
float fallRough = 0.95;
vec4 fallLeaf(vec2 at) {
  vec2 uv = at * ${GROUND.leafScale.toFixed(2)};
  vec4 a = texture2D(uLitter, uv);
  vec4 b = texture2D(uLitter, vec2(0.7071 * (uv.x - uv.y), 0.7071 * (uv.x + uv.y)) * 0.77 + vec2(0.31, 0.57));
  a.a *= step(1.0 - ${GROUND.cover.toFixed(2)} * vSurf.x, a.a);
  b.a *= step(1.0 - ${(0.8 * GROUND.cover).toFixed(3)} * vSurf.x, b.a);
  return a.a >= b.a ? a : b;
}
float fallHeight(vec2 uv) {
  vec4 e = texture2D(map, uv);
  vec4 l = fallLeaf(uv);
  float soil = e.a * ${GROUND.soilMm.toFixed(3)} + texture2D(map, uv * 0.23 + 0.41).a * ${GROUND.wideMm.toFixed(3)};
  return mix(soil, soil * 0.4 + ${GROUND.leafMm.toFixed(3)} * (0.6 + 0.4 * l.a) + 0.08 * dot(l.rgb, vec3(0.6, 0.3, 0.1)), step(0.03, l.a));
}`,
        )
        .replace(
          '#include <map_fragment>',
          `
vec4 fallE = texture2D(map, vMapUv);
vec4 fallL = fallLeaf(vMapUv);
float fallShow = step(0.03, fallL.a);
float fallWide = texture2D(map, vMapUv * 0.19 + 0.37).a;
float fallMoss = smoothstep(0.42, 0.62, vSurf.y + ${GROUND.moss.toFixed(2)} + 0.55 * (fallE.a - 0.5) + 0.3 * (fallWide - 0.5));
vec3 fallSoil = mix(sqrt(max(fallE.rgb, vec3(1e-4))) * ${glsl(scaled(GROUND.tint, GROUND.soil))}, ${glsl(GROUND.mossTone)} * (0.3 + 0.7 * fallE.a), fallMoss);
diffuseColor.rgb *= mix(fallSoil, mix(fallL.rgb, ${glsl(GROUND.mould)} * dot(fallL.rgb, vec3(0.4, 0.45, 0.15)), ${GROUND.grey.toFixed(2)}) * ${GROUND.leaf.toFixed(2)}, fallShow);
fallRough = mix(0.96, 0.8, fallShow);
`,
        )
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = fallRough;')
        .replace(
          '#include <normal_fragment_maps>',
          `
{
  float fallH = fallHeight(vMapUv);
  vec2 fallDh = vec2(fallHeight(vMapUv + dFdx(vMapUv)) - fallH, fallHeight(vMapUv + dFdy(vMapUv)) - fallH);
  normal = villageBump(-vViewPosition, normal, fallDh, faceDirection);
}
`,
        )
      afterLight(shader, `${NEAR_LIGHT}\nreflectedLight.directDiffuse += stageKeyC * (RECIPROCAL_PI * ${GROUND_FILL.toFixed(2)} * stageWrap(dot(geometryNormal, stageKeyL), 2.0)) * material.diffuseContribution;`)
    },
  })
}

const trunkFoot: Point = [tree.x, groundAt(tree.x, tree.z), tree.z]
const vec = (p: Point): string => `vec3(${p[0].toFixed(3)}, ${p[1].toFixed(3)}, ${p[2].toFixed(3)})`

function waterMaterial(): THREE.MeshStandardMaterial {
  const lit = [{ at: mirrored, strength: WATER.lamp }, { at: anchors.window, strength: WATER.pane }, ...PUMPKINS.map((p) => ({ at: pumpkinFace(p, 0.9, -0.9), strength: WATER.pumpkin }))]
  return stageMaterial({
    part: PART,
    standIn: false,
    inside: true,
    miniature: true,
    vertexColors: true,
    map: texture(EARTH),
    roughness: WATER.rough,
    metalness: 0,
    change: 'miniature',
    key: 'village-water-fall',
    hook: (shader) => {
      Object.assign(shader.uniforms, { uGlowGain: gain, uClock: clock }, mirrorUniforms(lit))
      // vPondImage: one over the depth of the image of this point behind the glass, which is what the lens blurs by. It is
      // taken as the stage's texels view takes it, from the parallax of an eye moved 4 mm across and 4 mm up; the depth a
      // point is placed at is right only near the middle of the globe, and the pond lies at its rim.
      shader.vertexShader = shader.vertexShader
        .replace('#include <uv_pars_vertex>', `#include <uv_pars_vertex>\n${SURFACE_VERT_PARS}\nvarying float vPondImage;`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>\n${SURFACE_VERT_MAIN}`)
        .replace(
          '#include <fog_vertex>',
          `#include <fog_vertex>
vPondImage = 1.0 / max(-mvPosition.z, 1.0);
#ifdef STAGE_INSIDE
{
  vec3 pondRight = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 pondUp = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float pondSeenA;
  float pondSeenB;
  vec3 pondA = (viewMatrix * vec4(lensPlace(stageWorld.xyz, cameraPosition + 4.0 * pondRight, pondSeenA).xyz, 1.0)).xyz;
  vec3 pondB = (viewMatrix * vec4(lensPlace(stageWorld.xyz, cameraPosition + 4.0 * pondUp, pondSeenB).xyz, 1.0)).xyz;
  float pondAcross = ((pondA.x - 4.0) / pondA.z - stageView.x / stageView.z) / 4.0;
  float pondDown = ((pondB.y - 4.0) / pondB.z - stageView.y / stageView.z) / 4.0;
  if (vStageSeen + pondSeenA + pondSeenB > 2.5) vPondImage = abs(pondAcross - uCoc.y) > abs(pondDown - uCoc.y) ? pondAcross : pondDown;
}
#endif
`,
        )
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <map_pars_fragment>',
          `#include <map_pars_fragment>
${BUMP_GLSL}
${MIRROR_GLSL}
uniform float uClock;
varying float vPondImage;
vec3 pondFlat = vec3(0.0, 0.0, 1.0);
float pondHeight(vec2 uv) {
  vec2 drift = vec2(cos(6.2831853 * uClock), sin(6.2831853 * uClock)) * 0.02;
  return (texture2D(map, uv * 0.55 + drift).a + 0.6 * texture2D(map, uv * 1.3 - drift.yx + 0.37).a) * ${WATER.rippleMm.toFixed(4)};
}`,
        )
        .replace(
          '#include <map_fragment>',
          `
float pondShore = smoothstep(${WATER.shore[0].toFixed(2)}, ${WATER.shore[1].toFixed(2)}, vSurf.x + 0.03 * (texture2D(map, vMapUv * 0.8).a - 0.5));
diffuseColor.rgb = mix(${glsl(tones.water)}, ${glsl(tones.moss)} * 0.5, pondShore);
`,
        )
        .replace('#include <roughnessmap_fragment>', `float roughnessFactor = mix(${WATER.rough.toFixed(3)}, 0.6, pondShore);`)
        .replace(
          '#include <normal_fragment_maps>',
          `
{
  float pondH = pondHeight(vMapUv);
  vec2 pondDh = vec2(pondHeight(vMapUv + dFdx(vMapUv)) - pondH, pondHeight(vMapUv + dFdy(vMapUv)) - pondH);
  pondFlat = normal;
  normal = villageBump(-vViewPosition, normal, pondDh, faceDirection);
}
`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `
{
  vec3 pondN = villageInside(normal);
  vec3 pondSight = villageSight();
  float pondFresnel = 0.03 + 0.97 * pow(abs(1.0 - clamp(dot(pondN, pondSight), 0.0, 1.0)), 5.0);
  vec3 pondStill = mix(pondFlat, normal, ${WATER.calm.toFixed(2)});
  vec3 pondCalm = villageInside(dot(pondStill, pondStill) > 0.0 ? normalize(pondStill) : normal);
  float pondGlint = villageMirror(pondCalm, pondSight, ${WATER.tight.toFixed(5)}, ${WATER.wide.toFixed(5)}, ${WATER.wideShare.toFixed(3)});
  float pondLap = 0.5 * (texture2D(map, vMapUv * 0.11 + 0.2).a + texture2D(map, vMapUv * 0.07 + 0.6).a);
  float pondPosts = max(villagePost(pondN, pondSight, ${vec(trunkFoot)}, ${WATER.trunkMm.toFixed(1)}, 80.0), villagePost(pondN, pondSight, ${vec(foot)}, 0.8, ${(flame[1] - foot[1] + 2).toFixed(1)}));
  totalEmissiveRadiance += (${glsl(tones.lamp)} * pondGlint * pondFresnel + ${glsl(tones.fogGlint)} * (${WATER.fog.toFixed(2)} * pondFresnel * (0.55 + 0.9 * smoothstep(0.3, 0.75, pondLap)) * (1.0 - ${WATER.dim.toFixed(2)} * pondPosts))) * uGlowGain * (1.0 - pondShore);
}
`,
        )
      afterLight(
        shader,
        `reflectedLight.indirectDiffuse += vGlow * (uGlowGain * 0.3) * material.diffuseContribution;
{
  float pondHold = smoothstep(${POND_DOT.sharpPx.toFixed(1)}, ${POND_DOT.blurPx.toFixed(1)}, uCoc.x * abs(clamp(vPondImage, 1e-5, 1.0) - uCoc.y));
  float pondPeak = max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b));
  reflectedLight.directSpecular *= min(1.0, ${POND_DOT.ceiling.toFixed(3)} / max(pondPeak * pondHold * pondHold, 1e-6));
}`,
      )
    },
  })
}

const shadowed = <T extends THREE.Mesh>(m: T, cast = true): T => {
  m.castShadow = cast
  m.receiveShadow = true
  return m
}

export function* making(): Generator<void, THREE.Object3D> {
  const stone = surfaceMaterial({ part: PART, map: villageGrain(), gain, cover: chipped, key: 'village-solid-fall', fill: WALL_FILL })
  const turned = yield* autumn(villageGeometry('solid'))
  yield
  const walls = shadowed(new THREE.Mesh(yield* surfacing(turned, sources(NEAR_WALL, WALL_LAMP)), stone))
  yield
  const decor = shadowed(new THREE.Mesh(yield* surfacing(yield* thinned(geometry(MODEL, 'decor')), sources(NEAR_WALL, tones.lampLight, true)), stone))
  yield
  const earth = shadowed(new THREE.Mesh(yield* surfacing(geometry(MODEL, 'ground').clone(), sources(NEAR, tones.lampLight)), groundMaterial()), false)
  yield
  const water = shadowed(new THREE.Mesh(yield* surfacing(geometry(MODEL, 'water').clone(), sources(NEAR, tones.lampLight)), waterMaterial()), false)
  return new THREE.Group().add(walls, decor, earth, water)
}

const scaled = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k]

// The shared pane gives a room, a hot centre and a frost at the corners and the sill: fall dims the room and uses the
// frost slot as dark grime on the glass. The approved panes have four lights each and pale drapes hanging in folds.
const PANE = { drape: 0.3, grime: [0.014, 0.013, 0.009] as Rgb, grimeAmount: 0.8, lights: [2, 2] as [number, number] }
const PURPLE_PANE = { room: 0.04, hot: 0.18, grime: [0.012, 0.001, 0.013] as Rgb }
const GREEN_PANE = { room: 0.22, hot: 0.3, grime: PANE.grime }
const DRAPE = { folds: 2.3, bend: 0.2, gain: 1.5, patch: [0.4, 0.62] as [number, number], flicker: 0.07, cycles: 3 }

function paneLook(room: Rgb, drape: Rgb, level: { room: number; hot: number; grime: Rgb }): GlowLook {
  return { bulb: 1, bulbCore: 1, glass: scaled(room, 2.4), flame: tones.flame, room: scaled(room, level.room), curtain: scaled(drape, PANE.drape), frost: level.grime, frostAmount: PANE.grimeAmount, flicker: DRAPE.flicker, cycles: DRAPE.cycles, through: THROUGH, paneHot: level.hot, lights: PANE.lights }
}

const glsl3 = (c: Rgb): string => `vec3(${c[0].toFixed(4)}, ${c[1].toFixed(4)}, ${c[2].toFixed(4)})`

function drapeMaterial(tone: Rgb): THREE.ShaderMaterial {
  const lights = `vec2(${PANE.lights[0].toFixed(1)}, ${PANE.lights[1].toFixed(1)})`
  return stageShader({
    part: LIGHT,
    standIn: false,
    inside: true,
    change: 'light',
    uniforms: { uClock: clock },
    params: { side: THREE.DoubleSide, transparent: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 },
    vertexPars: `
attribute vec4 aKind;
varying vec4 vKind;
varying vec2 vUv;
`,
    vertexMain: `
vKind = aKind;
vUv = uv;
`,
    fragment: `
uniform float uClock;
varying vec4 vKind;
varying vec2 vUv;
float drapeHash(float n) {
  vec3 q = fract(vec3(n, n + 0.37, n + 0.71) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float drapeCloud(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = drapeHash(i.x + 57.0 * i.y);
  float b = drapeHash(i.x + 1.0 + 57.0 * i.y);
  float c = drapeHash(i.x + 57.0 * (i.y + 1.0));
  float d = drapeHash(i.x + 1.0 + 57.0 * (i.y + 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float drapeNoise(float x) {
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(drapeHash(i), drapeHash(i + 1.0), f);
}
void main() {
  if (uDiag != 0) discard;
  float c = stageChange();
  if (stageGone(c)) discard;
  #ifdef STAGE_INSIDE
  if (stageOutside()) discard;
  #endif
  float seed = vKind.w * 17.0;
  float u = vUv.x * ${DRAPE.folds.toFixed(2)} + ${DRAPE.bend.toFixed(2)} * sin(vUv.y * 2.6 + seed) + 0.4 * drapeNoise(vUv.y * 1.7 + seed);
  float wide = 0.5 + 0.5 * sin(6.2831853 * u);
  float fine = 0.5 + 0.5 * sin(6.2831853 * (u * 1.73 + drapeNoise(seed + 5.0)));
  float cloud = drapeCloud(vec2(u * 1.3, vUv.y * 2.4) + seed) * 0.65 + drapeCloud(vec2(u * 3.1, vUv.y * 5.3) + seed + 9.0) * 0.35;
  float hang = smoothstep(${DRAPE.patch[0].toFixed(2)}, ${DRAPE.patch[1].toFixed(2)}, cloud * mix(1.25, 0.8, smoothstep(0.35, 0.75, vUv.y)));
  float crest = wide * wide;
  float thread = fine * fine * fine * fine;
  float fold = hang * (0.7 + 0.5 * crest) + 0.1 * thread * thread;
  vec2 bars = (0.5 - abs(fract(vUv * ${lights}) - 0.5)) * vKind.yz / ${lights};
  float open = smoothstep(0.14, 0.34, min(bars.x, bars.y));
  float beat = 1.0 + ${DRAPE.flicker.toFixed(3)} * sin(6.2831853 * (${DRAPE.cycles.toFixed(1)} * uClock + vKind.y)) * (0.6 + 0.4 * sin(6.2831853 * (${(DRAPE.cycles * 3 + 1).toFixed(1)} * uClock + vKind.y * 5.0)));
  float fog = stageVeil(vStageAux.x);
  vec3 col = ${glsl3(tone)} * (1.0 + 0.5 * (beat - 1.0)) * min(1.0, ${THROUGH.toFixed(2)} * (1.0 - fog)) / max(1.0 - fog, 1e-3);
  gl_FragColor = vec4(stageFogged(col, stageGrid(vStageLocal), fog), clamp(${DRAPE.gain.toFixed(3)} * fold * open, 0.0, 1.0));
}
`,
  })
}

export function lights(): THREE.Object3D {
  const warm: GlowLook = { bulb: 2.2, bulbCore: 4.4, glass: LAMP_GLASS, flame: scaled(tones.flame, 6), room: tones.lamp, curtain: tones.lamp, frost: [0, 0, 0], frostAmount: 0, flicker: 0.1, cycles: 5, through: THROUGH, paneHot: 0 }
  const warmPieces = [
    glowPiece(stretched(villageGeometry('lamp-glass')), (_i, isFlame) => [isFlame > 0.5 ? GLOW.flame : GLOW.glass, LAMP.phase, 0, 0]),
    glowPiece(geometry(MODEL, 'glow'), (_i, _inner, index) => [GLOW.bulb, 0.27 + 0.41 * index, index, 0]),
  ]
  const purpleGlass = glowGeometry([glowPiece(villageGeometry('pane-gable'), (_i, w, h) => [GLOW.pane, w, h, 1])])
  const greenGlass = glowGeometry([glowPiece(villageGeometry('pane-side'), (_i, w, h) => [GLOW.pane, w, h, 2]), glowPiece(geometry(MODEL, 'pane-attic'), (_i, w, h) => [GLOW.pane, w, h, 3])])
  const purple = new THREE.Mesh(purpleGlass, glowMaterial(LIGHT, paneLook(tones.purple, tones.purpleDrape, PURPLE_PANE), clock))
  const green = new THREE.Mesh(greenGlass, glowMaterial(LIGHT, paneLook(tones.green, tones.greenDrape, GREEN_PANE), clock))
  const purpleFolds = new THREE.Mesh(purpleGlass, drapeMaterial(tones.purpleFold))
  const greenFolds = new THREE.Mesh(greenGlass, drapeMaterial(tones.greenFold))
  purpleFolds.renderOrder = 2
  greenFolds.renderOrder = 2
  const lit = (x: number, z: number): Point => [x, groundAt(x, z) + 1.5, z]
  const pools = [lit(flame[0] + 0.4, flame[2] + 1.6)]
  const faces = PUMPKINS.map((p) => pumpkinFace(p, 0.95, -0.1))
  const halos = new THREE.Mesh(
    haloGeometry([flame, ...faces, ...pools], HALO.radiusMm, [HALO_KIND.lamp, ...faces.map(() => HALO_KIND.pumpkin), ...pools.map(() => HALO_KIND.pool)], HALO.wide),
    haloMaterial(LIGHT, tones.haloEdge, tones.haloCore, HALO, clock),
  )
  halos.renderOrder = 3
  const purpleHalo = new THREE.Mesh(haloGeometry([anchors.window], PANE_HALO.radiusMm, [PANE_SIZE], PANE_HALO.wide), haloMaterial(LIGHT, scaled(tones.purple, 0.5), tones.purpleLight, PANE_HALO, clock))
  purpleHalo.renderOrder = 3
  const greenHalo = new THREE.Mesh(haloGeometry([anchors.sideWindow, attic], PANE_HALO.radiusMm, [GREEN_SIZE, GREEN_SIZE], PANE_HALO.wide), haloMaterial(LIGHT, scaled(tones.green, 0.5), tones.greenLight, PANE_HALO, clock))
  greenHalo.renderOrder = 3
  return new THREE.Group().add(new THREE.Mesh(glowGeometry(warmPieces), glowMaterial(LIGHT, warm, clock)), purple, green, purpleFolds, greenFolds, halos, purpleHalo, greenHalo)
}

const keep = (role: string): boolean => !isTree(role) && role !== 'ground' && role !== 'pond' && role !== 'fence'
const SINK = { depthMm: 3.2, from: 0.74, to: 0.97 }

function groundDistance(x: number, y: number, z: number): number {
  const t = smooth(SINK.from, SINK.to, pondField(x, z))
  const slope = moundSlope(z)
  return (y - (groundAt(x, z) - (SINK.depthMm - pond.dip) * (1 - t))) / Math.sqrt(1 + slope * slope)
}

function fenceDistance(x: number, y: number, z: number): number {
  const far = Math.hypot(Math.max(fenceBox.x0 - x, 0, x - fenceBox.x1), Math.max(fenceBox.z0 - z, 0, z - fenceBox.z1))
  return far > 6 ? far - 1 : boardDistance(x, y, z, BOARDS)
}

function propDistance(x: number, y: number, z: number): number {
  let d = Infinity
  for (const p of PUMPKINS) {
    const c = pumpkinCentre(p)
    const tall = pumpkinTall(p)
    const k = Math.hypot((x - c[0]) / p.r, (y - c[1]) / tall, (z - c[2]) / p.r)
    d = Math.min(d, (k - 1) * Math.min(p.r, tall))
  }
  {
    const top = flame[1] + 1.2
    const dy = y - Math.min(top, Math.max(foot[1], y))
    const r = y > flame[1] - 2.4 ? 1.7 : 1.1
    d = Math.min(d, Math.hypot(x - foot[0], dy, z - foot[2]) - r)
  }
  for (const r of ROCKS) {
    const c = rockCentre(r)
    const cs = Math.cos(r.yaw)
    const sn = Math.sin(r.yaw)
    const dx = x - c[0]
    const dz = z - c[2]
    const k = Math.hypot((dx * cs - dz * sn) / r.r[0], (y - c[1]) / r.r[1], (dx * sn + dz * cs) / r.r[2])
    d = Math.min(d, (k - 1) * Math.min(r.r[0], r.r[1], r.r[2]))
  }
  for (const s of STONES) {
    const cy = stoneBase(s)
    const c = Math.cos(s.yaw)
    const sn = Math.sin(s.yaw)
    const dx = x - s.at[0]
    const dz = z - s.at[1]
    const qx = Math.abs(dx * c - dz * sn) - s.w / 2
    const qy = Math.abs(y - cy) - s.h / 2
    const qz = Math.abs(dx * sn + dz * c) - s.d / 2
    d = Math.min(d, Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0))
  }
  return d
}

export function solid(x: number, y: number, z: number): number {
  return Math.min(solidDistance(x, y, z, keep), bushDistance(x, y, z), groundDistance(x, y, z), fenceDistance(x, y, z), propDistance(x, y, z))
}

export const places = { pond: { x: pond.x, z: pond.z, rx: pond.rx, rz: pond.rz, yaw: pond.yaw }, tree: { x: tree.x, z: tree.z }, lampFoot: lampFoot() }

export function update(moment: KitMoment): void {
  clock.value = (((moment.time / moment.period) % 1) + 1) % 1
  gain.value = gainOf(list, moment.time, moment.period)
}
