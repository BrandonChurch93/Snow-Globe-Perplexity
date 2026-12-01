import * as THREE from 'three'
import { cameraById, cameras, config, type CameraSpec } from '../config'
import type { Sample } from '../core/sampler'

export interface Pose {
  position: THREE.Vector3
  aim: THREE.Vector3
  fovDeg: number
  focusMm: number
  apertureMm: number
}

const RAD = Math.PI / 180

const LENS: Record<string, { apertureMm: number; focusShiftMm: number }> = {
  hero: { apertureMm: 2, focusShiftMm: -12 },
  macro: { apertureMm: 2.5, focusShiftMm: 1.7 },
  interior: { apertureMm: 0.5, focusShiftMm: -12 },
  base: { apertureMm: 0.5, focusShiftMm: -31 },
  surface: { apertureMm: 1.8, focusShiftMm: -52 },
  low: { apertureMm: 1.4, focusShiftMm: -12 },
}

export const FAR_FIELD = { apertureMm: 5.4, startsPastFocus: 0.12 }

export const farApertureMm = (pose: Pose): number => (pose.apertureMm > 0 ? FAR_FIELD.apertureMm : 0)
export const farFromMm = (pose: Pose): number => pose.focusMm * (1 + FAR_FIELD.startsPastFocus)

export const lensUniforms = {
  uFar: { value: new THREE.Vector4(0, 1, 0, 1) },
  uEye: { value: new THREE.Vector3() },
  uShift: { value: new THREE.Vector2() },
  uFocal: { value: 1 },
}

export const FAR_GLSL = `
uniform vec4 uFar;
uniform vec3 uEye;
uniform vec2 uShift;
uniform float uFocal;
float lensBlurMm(float depth) {
  return uFar.z * abs(depth * uFar.w - 1.0) + uFar.x * max(depth * uFar.y - 1.0, 0.0);
}
`

export function setLens(pose: Pose, sample: Sample | null, focalPx: number, on: boolean): void {
  lensUniforms.uFar.value.set(on ? farApertureMm(pose) : 0, 1 / farFromMm(pose), on ? pose.apertureMm : 0, 1 / pose.focusMm)
  lensUniforms.uEye.value.copy(pose.position)
  lensUniforms.uShift.value.set(sample ? sample.lu * pose.apertureMm : 0, sample ? sample.lv * pose.apertureMm : 0)
  lensUniforms.uFocal.value = focalPx
}

const PLAIN_LENS = { apertureMm: 8, focusShiftMm: 0 }

export function poseOf(spec: CameraSpec, lens = PLAIN_LENS): Pose {
  const yaw = spec.yawDeg * RAD
  const pitch = spec.pitchDeg * RAD
  const aim = new THREE.Vector3(spec.aimXMm ?? 0, spec.aimHeightMm, spec.aimZMm ?? 0)
  const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))
  return {
    position: aim.clone().addScaledVector(dir, spec.distanceMm),
    aim,
    fovDeg: spec.fovDeg,
    focusMm: spec.distanceMm + lens.focusShiftMm,
    apertureMm: lens.apertureMm,
  }
}

const lensOf = (id: string) => (Object.hasOwn(LENS, id) ? LENS[id] : undefined)

/** The aperture and the focus shift a camera is named with: the numbers themselves, not read back from a pose. */
export const lensById = (id: string): { apertureMm: number; focusShiftMm: number } => ({ ...(lensOf(id) ?? PLAIN_LENS) })

export const poseById = (id: string): Pose => poseOf(cameraById(id), lensOf(id))
/** A camera with a rig over it. Every field the rig leaves out is the named camera's, the aperture and the focus shift too: the camera that `{ camera: id, ...rig }` is in a plan (cut/FORM.md). */
export function poseWith(id: string, rig: Partial<CameraSpec> & { apertureMm?: number; focusShiftMm?: number }): Pose {
  const given = Object.fromEntries(Object.entries(rig).filter(([, v]) => v !== undefined))
  const whole = (['fovDeg', 'distanceMm', 'yawDeg', 'pitchDeg', 'aimHeightMm'] as const).every((k) => Object.hasOwn(given, k))
  const full = { ...(whole && !Object.hasOwn(cameras, id) ? {} : cameraById(id)), ...lensById(id), ...given } as CameraSpec & { apertureMm: number; focusShiftMm: number }
  if (!(full.distanceMm + full.focusShiftMm > 0)) throw new Error(`a rig over the camera ${id} puts the focus at or behind the lens: distanceMm (${full.distanceMm}) plus the focus shift (${full.focusShiftMm}) is not above zero`)
  return poseOf(full, { apertureMm: full.apertureMm, focusShiftMm: full.focusShiftMm })
}

export function mixPose(a: Pose, b: Pose, t: number): Pose {
  return {
    position: a.position.clone().lerp(b.position, t),
    aim: a.aim.clone().lerp(b.aim, t),
    fovDeg: a.fovDeg + (b.fovDeg - a.fovDeg) * t,
    focusMm: a.focusMm + (b.focusMm - a.focusMm) * t,
    apertureMm: a.apertureMm + (b.apertureMm - a.apertureMm) * t,
  }
}

const right = new THREE.Vector3()
const up = new THREE.Vector3()
const back = new THREE.Vector3()

export const ROOM_RADIUS_MM = 5000
export const NEAR_MM = 20
const FAR_MM = 2.4 * ROOM_RADIUS_MM

export function applyPose(camera: THREE.PerspectiveCamera, pose: Pose, width: number, height: number, sample: Sample | null): void {
  camera.fov = pose.fovDeg
  camera.aspect = width / height
  camera.near = NEAR_MM
  camera.far = FAR_MM
  camera.position.copy(pose.position)
  camera.up.set(0, 1, 0)
  camera.lookAt(pose.aim)
  if (sample) camera.setViewOffset(width, height, sample.px, sample.py, width, height)
  else camera.clearViewOffset()
  camera.updateProjectionMatrix()
  if (sample && pose.apertureMm > 0) {
    camera.updateMatrixWorld(true)
    camera.matrixWorld.extractBasis(right, up, back)
    const dx = sample.lu * pose.apertureMm
    const dy = sample.lv * pose.apertureMm
    camera.position.addScaledVector(right, dx).addScaledVector(up, dy)
    const e = camera.projectionMatrix.elements
    e[8] -= (e[0] * dx) / pose.focusMm
    e[9] -= (e[5] * dy) / pose.focusMm
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  }
  camera.updateMatrixWorld(true)
}

export const sphereCentreMm = config.globe.baseHeightMm - config.globe.collarDepthMm + config.globe.sphereDiameterMm / 2
