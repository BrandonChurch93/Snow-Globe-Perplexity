import * as THREE from 'three'
import type { SeasonKit } from '../seasons/kit'

/**
 * Where the room stands against the stage. The stage draws one globe on its own axis, and the room round it (the slab's
 * shape and stone, the wall, the lamps) stands on that axis too. A picture of several globes draws each globe by itself,
 * as the stage draws it, with the room moved the other way by the globe's place on the table: `uRoomAt` is the room's
 * own middle in the stage's millimetres, across and toward the hero camera. What lies round the globe's foot (a season's
 * scatter, the pool of light, the shade, the mirror image) stays with the globe. At 0, 0 the room is where it always was
 * and every picture has the bytes it had.
 */
export const placeUniforms = {
  uRoomAt: { value: new THREE.Vector2(0, 0) },
}

export const PLACE_GLSL = `
uniform vec2 uRoomAt;
`

/** The room for a globe that stands at `x`, `z` on the table: moved against it. */
export function setGlobePlace(x: number, z: number): void {
  placeUniforms.uRoomAt.value.set(x === 0 ? 0 : -x, z === 0 ? 0 : -z)
}

export const roomAt = (): THREE.Vector2 => placeUniforms.uRoomAt.value

let room: SeasonKit | null = null
let lamps = false

/**
 * One season's room for every globe of a picture: its wall, the tint of its table and the lights the glass mirrors, and
 * with `itsLamps` its lamps too. Each globe keeps the light on itself and round its foot, and without `itsLamps` the
 * colours of its own season's lamps. With no room a globe stands in its own season's, as the stage draws it.
 */
export function setRoomKit(kit: SeasonKit | null, itsLamps = false): void {
  room = kit
  lamps = kit !== null && itsLamps
}

export const roomKit = (): SeasonKit | null => room
export const roomLamps = (): boolean => lamps
