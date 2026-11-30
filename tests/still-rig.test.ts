import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { AIM_FIELDS, RIG_FIELDS as CAMERA_FIELDS } from '../src/film/shots'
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

describe('a refusal is said in its own words', () => {
  it("takes the caller's name and the stack off a page's refusal, and makes one line of a refusal with one reason", () => {
    const page = new Error("page.evaluate: Error: the plan is not valid:\n- the plan has a field that is not a plan's: extra\n    at Object.usePlan (http://localhost:5173/src/capture/showcase.ts:512:35)\n    at eval (eval at evaluate (:290:30), <anonymous>:1:38)")
    expect(plainWords(page)).toBe("the plan is not valid: the plan has a field that is not a plan's: extra")
    expect(plainWords(new Error('the cut is not valid and nothing was written:\n- one\n- two'))).toBe('the cut is not valid and nothing was written:\n- one\n- two')
    expect(plainWords(new Error('no such camera: door'))).toBe('no such camera: door')
    expect(plainWords('a word')).toBe('a word')
  })
})
