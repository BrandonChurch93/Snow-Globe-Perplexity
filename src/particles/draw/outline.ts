import { CARD, SHAPE } from './looks'

const n = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v))

/**
 * A card's width is in pixels of the picture. In a ball that is small on it, as in a picture of several globes, a
 * storm's sheet and an ember near the eye are wider than the ball and stood past its outline. Where `uOutline` is 1
 * (capture/globes.ts) they end at the outline. At 0 nothing of this is read and every picture has the bytes it had.
 */
export const outlineUniforms = {
  uOutline: { value: 0 },
}

export const OUTLINE_GLSL = `
uniform float uOutline;
`

/**
 * `held`: a sheet is whole as far as the first and gone at the second, in radii of the ball's outline on the picture.
 * `ends`: a sheet's glow is whole as far as this share of its card's half sides and gone where the card ends.
 */
export const OUTLINE = { held: [0.9, CARD.hair.inside] as const, ends: 0.55 }

/** The balls of a picture of several globes are small on it: the sheets of each one's storm and its embers end at its outline. */
export function setOutline(on: boolean): void {
  outlineUniforms.uOutline.value = on ? 1 : 0
}

/**
 * After the card's middle is placed: a stroke's card says the ray through its middle and its half sides. An ember's
 * says the ray alone, since its glow reads the fourth number there (cardGlow).
 */
export const OUTLINE_VERT = `
    if (uOutline > 0.5 && lineC > 0.5) vL2 = vec4((clip.xy / clip.w + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), extC);
    if (uOutline > 0.5 && lineC < 0.5 && shape > ${n(SHAPE.spark - 0.5)} && shape < ${n(SHAPE.spark + 0.5)}) vL2.xy = (clip.xy / clip.w + vec2(projectionMatrix[2][0], projectionMatrix[2][1])) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
`

export const OUTLINE_FRAG = `
/** How much of a sheet or of an ember stands at a pixel \`p\` of its card (outline.ts): all of it well inside the ball's outline, none of it past the outline. The ray is the pixel's own, from the ray through the card's middle. */
float outlineHeld(vec2 p) {
  vec3 rayO = normalize(vec3(vL2.xy + p / uPoint.y, -1.0));
  vec3 midO = (viewMatrix * vec4(uLensCentre, 1.0)).xyz;
  float nearO = dot(rayO, midO);
  return 1.0 - smoothstep(${n(OUTLINE.held[0])}, ${n(OUTLINE.held[1])}, sqrt(max(dot(midO, midO) - nearO * nearO, 0.0)) / uLens.x);
}
/** How much of a sheet's glow is left at a pixel \`p\` of its card: all of it about the middle, none where the card ends, whatever the card is cut to. */
float outlineEnds(vec2 p) {
  return 1.0 - smoothstep(${n(OUTLINE.ends)}, 1.0, length(p / max(vL2.zw, vec2(1.0))));
}
`

/** The fragment stage of a stroke, once its cover and its glow are known. */
export const OUTLINE_STREAK = `
  // a ball that is small on the picture (outline.ts): the sheet's glow ends with its card, and nothing of the sheet stands past the ball's outline
  if (uOutline > 0.5 && mist) {
    float heldO = outlineHeld(p);
    cover *= heldO;
    glowM *= heldO * outlineEnds(p);
  }
`

/** The fragment stage of an ember, once its light and its cover are known. */
export const OUTLINE_GLOW = `
  // a ball that is small on the picture (outline.ts): nothing of an ember stands past the ball's outline
  if (uOutline > 0.5 && spark) {
    float heldO = outlineHeld(p);
    lum *= heldO;
    cover *= heldO;
  }
`
