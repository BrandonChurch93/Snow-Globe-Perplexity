import * as THREE from 'three'
import type { SeasonKit } from '../seasons/kit'

/**
 * A picture of several globes draws each globe as the stage draws it, on the stage's own axis, with the room moved the
 * other way by the globe's place: `uRoomAt` is the room's middle in the stage's millimetres. What lies round the
 * globe's foot stays with the globe. At 0, 0 the room is where it always was.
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
 * One season's room for every globe of a picture: its wall, its table's tint and the lights the glass mirrors, and with
 * `itsLamps` its lamps. The light on a globe and round its foot stays its own season's.
 */
export function setRoomKit(kit: SeasonKit | null, itsLamps = false): void {
  room = kit
  lamps = kit !== null && itsLamps
}

export const roomKit = (): SeasonKit | null => room
export const roomLamps = (): boolean => lamps
