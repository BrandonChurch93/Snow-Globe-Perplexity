import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { cameras } from '../src/config'
import { poseOfRig, rigGiven } from '../src/film/moves'
import { AIM_FIELDS, RIG_FIELDS as CAMERA_FIELDS } from '../src/film/shots'
import { lensById, poseById, poseOf, poseWith, type Pose } from '../src/scene/cameras'
import { RIG_FIELDS, plainWords, stillSpec } from '../tools/lib/page.mjs'
import { rel } from '../tools/lib/paths.mjs'

const five = { fovDeg: 16, distanceMm: 170, yawDeg: -20, pitchDeg: 6, aimHeightMm: 60 }
const spec = (rig: unknown): { rig?: Record<string, number> } => stillSpec({ season: 'spring', camera: 'macro', rig }) as { rig?: Record<string, number> }

describe("the still's --rig is held as a camera of a plan is (order 461 point 5-3, report 456 point 3)", () => {
  it("knows the nine fields of a camera, the ones the film's own words know", () => {
    expect([...RIG_FIELDS].sort()).toEqual([...CAMERA_FIELDS, ...AIM_FIELDS].sort())
  })

  it('refuses a field that is not one of them, and a value that is not a number', () => {
    expect(() => spec(JSON.stringify({ ...five, focusMm: 3 }))).toThrow("--rig has a field that is not a camera's: focusMm. A rig's fields are fovDeg, distanceMm, yawDeg, pitchDeg, aimHeightMm, aimXMm, aimZMm, apertureMm, focusShiftMm.")
    expect(() => spec({ ...five, camera: 'macro' })).toThrow("--rig has a field that is not a camera's: camera.")
    expect(() => spec(JSON.stringify({ ...five, yawDeg: '20' }))).toThrow('--rig: yawDeg is not a number')
    expect(() => spec('{"fovDeg":16,"distanceMm":null}')).toThrow('--rig: distanceMm is not a number')
  })

  it('refuses a --rig that is not JSON, that is not an object, and one without a value', () => {
    expect(() => spec('{fovDeg:16}')).toThrow(/^--rig is not JSON: /)
    expect(() => spec('[16, 170]')).toThrow('--rig is not a rig: it is the fields of a camera between braces, as cut/FORM.md gives them')
    expect(() => spec('16')).toThrow('--rig is not a rig')
    expect(() => spec(true)).toThrow('--rig needs the fields of a camera, as cut/FORM.md gives them')
  })

  it('takes the nine as they are given, as text and as an object', () => {
    const all = { ...five, aimXMm: -12, aimZMm: 18, apertureMm: 0.7, focusShiftMm: -9 }
    expect(spec(JSON.stringify(all)).rig).toEqual(all)
    expect(spec(all).rig).toEqual(all)
    expect(spec(undefined).rig).toBeUndefined()
  })

  it('ends the command in one plain line with exit code 1, before a browser is opened and without a picture', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'still-rig-'))
    try {
      const out = path.join(dir, 'still.png')
      const run = spawnSync(process.execPath, [rel('tools', 'still.mjs'), '--season', 'spring', '--camera', 'macro', '--format', 'preview', '--rig', JSON.stringify({ ...five, focusMm: 3 }), '--out', out], { encoding: 'utf8', timeout: 20000 })
      expect([run.status, run.stdout]).toEqual([1, ''])
      expect(run.stderr).toBe("--rig has a field that is not a camera's: focusMm. A rig's fields are fovDeg, distanceMm, yawDeg, pitchDeg, aimHeightMm, aimXMm, aimZMm, apertureMm, focusShiftMm.\n")
      expect(fs.readdirSync(dir)).toEqual([])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }, 30000)
})

describe("the still's --rig takes every field it leaves out from the camera named by --camera (order 476, should 2)", () => {
  const NINE = ['fovDeg', 'distanceMm', 'yawDeg', 'pitchDeg', 'aimHeightMm', 'aimXMm', 'aimZMm', 'apertureMm', 'focusShiftMm'] as const
  const other = { fovDeg: 21, distanceMm: 233, yawDeg: -31, pitchDeg: 9.5, aimHeightMm: 41, aimXMm: -12, aimZMm: 18, apertureMm: 0.7, focusShiftMm: -9 }
  const fiveOther = { fovDeg: 21, distanceMm: 233, yawDeg: -31, pitchDeg: 9.5, aimHeightMm: 41 }
  const numbers = (p: Pose): number[] => [p.position.x, p.position.y, p.position.z, p.aim.x, p.aim.y, p.aim.z, p.fovDeg, p.focusMm, p.apertureMm]
  const names = Object.keys(cameras)

  it('is the camera that a plan writes as a name and the fields that differ: for each camera of the config and each choice among the nine fields, the numbers that the code of a take gives', () => {
    expect(names.sort()).toEqual(['base', 'hero', 'interior', 'low', 'macro', 'surface'])
    let held = 0
    for (const id of names) {
      for (let chosen = 0; chosen < 2 ** NINE.length; chosen++) {
        const rig = Object.fromEntries(NINE.filter((_, k) => chosen & (1 << k)).map((k) => [k, other[k]]))
        const still = numbers(poseWith(id, rig))
        if (!still.every(Number.isFinite)) throw new Error(`--camera ${id} --rig ${JSON.stringify(rig)} gives a camera that is not nine numbers: ${still.join(', ')}`)
        expect(still, `--camera ${id} --rig ${JSON.stringify(rig)}`).toEqual(numbers(poseOfRig(rigGiven({ camera: id, ...rig }))))
        held++
      }
    }
    expect(held).toBe(6 * 512)
  })

  it('is the camera itself where the rig gives nothing, aims where the camera aims where the height is left out, and stands at an angle that is a number where the yaw is left out', () => {
    for (const id of names) expect(numbers(poseWith(id, {})), id).toEqual(numbers(poseById(id)))
    const { aimHeightMm: _height, ...noHeight } = five
    expect(poseWith('macro', noHeight).aim.y).toBe(cameras.macro!.aimHeightMm)
    expect(cameras.macro!.aimHeightMm).toBe(66)
    const { yawDeg: _yaw, ...noYaw } = five
    expect(numbers(poseWith('macro', noYaw))).toEqual(numbers(poseWith('macro', { ...five, yawDeg: cameras.macro!.yawDeg })))
    expect(numbers(poseWith('macro', { fovDeg: undefined, distanceMm: 170 }))).toEqual(numbers(poseWith('macro', { distanceMm: 170 })))
  })

  it('changes nothing of a rig that gives the five fields of a camera, with the aperture, the focus shift and the aim off the axis or without them', () => {
    for (const id of names) {
      const lens = lensById(id)
      expect(numbers(poseWith(id, fiveOther)), id).toEqual(numbers(poseOf(fiveOther, lens)))
      expect(numbers(poseWith(id, { ...fiveOther, apertureMm: 0.7 })), id).toEqual(numbers(poseOf(fiveOther, { apertureMm: 0.7, focusShiftMm: lens.focusShiftMm })))
      expect(numbers(poseWith(id, { ...fiveOther, focusShiftMm: -9 })), id).toEqual(numbers(poseOf(fiveOther, { apertureMm: lens.apertureMm, focusShiftMm: -9 })))
      expect(numbers(poseWith(id, other)), id).toEqual(numbers(poseOf(other, { apertureMm: 0.7, focusShiftMm: -9 })))
    }
  })

  it('keeps a rig of the five over a name that is no camera of the config as the rig itself with the plain lens, as it was, and refuses that name where a field is left out', () => {
    for (const id of ['constructor', '__proto__', 'toString', 'no-such-camera']) {
      expect(numbers(poseWith(id, fiveOther)), id).toEqual(numbers(poseOf(fiveOther)))
      expect(numbers(poseWith(id, { ...fiveOther, apertureMm: 0.7 })), id).toEqual(numbers(poseOf(fiveOther, { apertureMm: 0.7, focusShiftMm: 0 })))
      const { yawDeg: _yaw, ...noYaw } = fiveOther
      expect(() => poseWith(id, noYaw), id).toThrow(`no such camera: ${id}`)
      expect(() => poseWith(id, {}), id).toThrow(`no such camera: ${id}`)
      expect(() => poseById(id), id).toThrow(`no such camera: ${id}`)
    }
  })

  it("refuses a focus at or behind the lens with the camera's own distance where the rig gives none", () => {
    expect(() => poseWith('macro', { focusShiftMm: -150 })).toThrow('a rig over the camera macro puts the focus at or behind the lens: distanceMm (150) plus the focus shift (-150) is not above zero')
    expect(() => poseWith('macro', { distanceMm: 1, focusShiftMm: -1 })).toThrow('distanceMm (1) plus the focus shift (-1) is not above zero')
    expect(() => poseWith('base', { distanceMm: 31 })).toThrow('a rig over the camera base puts the focus at or behind the lens: distanceMm (31) plus the focus shift (-31) is not above zero')
    expect(poseWith('macro', { focusShiftMm: -149 }).focusMm).toBe(1)
  })

  it('hands the page the rig as it is given, what is left out left out, and takes no misspelt field for a field left out', () => {
    expect(spec('{"distanceMm":170}').rig).toEqual({ distanceMm: 170 })
    expect(spec('{}').rig).toEqual({})
    expect(() => spec('{"aimHeightmm":60}')).toThrow("--rig has a field that is not a camera's: aimHeightmm. A rig's fields are fovDeg, distanceMm, yawDeg, pitchDeg, aimHeightMm, aimXMm, aimZMm, apertureMm, focusShiftMm.")
    expect(() => spec({ ...five, yawdeg: 3 })).toThrow("--rig has a field that is not a camera's: yawdeg. A rig's fields are fovDeg, distanceMm, yawDeg, pitchDeg, aimHeightMm, aimXMm, aimZMm, apertureMm, focusShiftMm.")
  })
})

describe('a refusal is said in its own words', () => {
  it("takes the caller's name and the stack off a page's refusal, and makes one line of a refusal with one reason", () => {
    const page = new Error("page.evaluate: Error: the plan is not valid:\n- the plan has a field that is not a plan's: extra\n    at Object.usePlan (http://localhost:5173/src/capture/showcase.ts:512:35)\n    at eval (eval at evaluate (:290:30), <anonymous>:1:38)")
    expect(plainWords(page)).toBe("the plan is not valid: the plan has a field that is not a plan's: extra")
    expect(plainWords(new Error('the cut is not valid and nothing was written:\n- one\n- two'))).toBe('the cut is not valid and nothing was written:\n- one\n- two')
    expect(plainWords(new Error('no such camera: door'))).toBe('no such camera: door')
    expect(plainWords('a word')).toBe('a word')
  })
})
