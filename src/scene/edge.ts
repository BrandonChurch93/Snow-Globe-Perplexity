import { PLACE_GLSL, placeUniforms } from './place'
import { SLAB_SHAPE_GLSL } from './surface'

/**
 * Where the table ends under a placed globe (place.ts): a season lays its scatter as if the table had no end. A piece
 * (a leaf, a petal, a grain) is asked at its own place, not at each pixel, so the edge does not cut it. What is no
 * piece ends at the edge's line. With the room at 0, 0 nothing is asked.
 */
export const edgeUniforms = placeUniforms

export const EDGE_GLSL = `${PLACE_GLSL}${SLAB_SHAPE_GLSL}
bool pastEdge(vec2 at) {
  return uRoomAt != vec2(0.0) && slabInside(at - uRoomAt) < 0.0;
}
`

/** For a vertex shader, after its last word on gl_Position: the whole piece whose middle is at `at` on the table is left out past the edge. */
export const pieceEdge = (at: string): string => `if (pastEdge(${at})) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);`

/** For a fragment shader: nothing is drawn at `at` on the table past the edge. */
export const sheetEdge = (at: string): string => `if (pastEdge(${at})) discard;`
