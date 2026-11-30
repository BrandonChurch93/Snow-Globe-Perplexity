import { PLACE_GLSL, placeUniforms } from './place'
import { SLAB_SHAPE_GLSL } from './surface'

/**
 * Where the table ends under a globe that stands off the room's middle. A season lays its scatter round its own globe
 * as if the table had no end: at the room's middle it has none in reach, and a placed globe (place.ts) carries its
 * scatter toward an edge and past it. So what a season lays on the table asks the slab's own shape, moved as the slab is
 * moved, and leaves out what is past its edge. A piece (a leaf, a petal, a grain) is asked once, at the place of its
 * middle at that moment, and goes or stays whole: it may lie over the edge by less than half of itself, as a thing on a
 * table does, and is never cut along the edge. What is no piece (a film of frost, a heap of sand, a sheet of light or of
 * painted petals) ends at the edge's line. With the room at 0, 0 nothing is asked and every picture has the bytes it had.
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
