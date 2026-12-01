import { CARD, SHAPE } from './looks'

const n = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v))

/**
 * The storm's sheets in a ball that is small on the picture (order 485).
 *
 * A sheet's width is given in pixels of the picture (looks.ts, CARD.line.stormMistPx) and its card is cut straight
 * where it ends: across its band at a little over two of its widths, along it at its stroke's own length (cards.ts,
 * `reachC` and `extC`). The glow the lanterns lay on a sheet is wider than that along the band (stormGlowLong of its
 * width), and it is added to the picture as it is, so where a stroke is short the card's end cuts the glow at most of
 * its light. The frame of one globe never shows it: there the ball is some hundreds of pixels wide, a stroke is many
 * times longer than its sheet is wide, and every card is drawn further in until it stands inside the ball's outline
 * (cards.ts, `mostS`). In a picture of several globes a ball is a fifth as wide and a sheet as wide as ever: its card is
 * larger than the ball, cannot be drawn in, and stood past the ball's outline as a pale box with a hard corner in the
 * dark beside the globe (four-v2, frame 612, the second globe in its change).
 *
 * So where `uOutline` is 1, as a picture of several globes sets it for each of its globes (capture/globes.ts), a
 * sheet's glow ends with its card, round and soft whatever the card is cut to, and nothing of a sheet stands past the
 * ball's outline. A stroke that is no sheet is as long and as wide as its thing in the globe and keeps what it had.
 * At 0 nothing is read of all this and every picture has the bytes it had.
 *
 * An ember near the eye (order 496) is a disc out of focus, as wide in pixels of the picture as in a frame of one globe
 * (looks.ts, CARD.spark.nearPx), and its middle alone is held inside the ball (shader.ts, `rim`). In a small ball the
 * disc is wider than the room about its middle, so nothing of an ember stands past the ball's outline either.
 */
export const outlineUniforms = {
  uOutline: { value: 0 },
}

export const OUTLINE_GLSL = `
uniform float uOutline;
`

/**
 * `held`: a sheet is whole as far as the first of the two from the ball's middle, in radii of the ball's outline on the
 * picture, and nothing of it is left at the second, which is as far as a card is drawn in (CARD.hair.inside).
 * `ends`: a sheet's glow is whole as far as this share of its card's half sides and nothing where the card ends.
 */
export const OUTLINE = { held: [0.9, CARD.hair.inside] as const, ends: 0.55 }

/** The balls of a picture of several globes are small on it: the sheets of each one's storm and its embers end at its outline. */
export function setOutline(on: boolean): void {
  outlineUniforms.uOutline.value = on ? 1 : 0
}

/**
 * The vertex stage, after the card's middle is where it is drawn: a stroke's card says the ray through its middle and
 * its half sides. A stroke reads nothing else there (cardStreak), and without `uOutline` the card says what it said.
 * An ember's card says the ray alone: its glow reads the fourth number there (cardGlow), which it keeps.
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
