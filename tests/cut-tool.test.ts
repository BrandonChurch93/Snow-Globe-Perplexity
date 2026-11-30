import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { rel } from '../tools/lib/paths.mjs'

const valid = {
  id: 'test-cut-tool',
  shots: [
    {
      id: 'open',
      kind: 'hold',
      season: 'winter',
      bars: 3,
      takes: [
        { id: 'pull', beats: 8, shows: 'the pull back', from: 'macro', to: 'hero', ease: 'pull' },
        { id: 'near', beats: 4, shows: 'a near look', camera: 'interior' },
      ],
    },
  ],
}

describe('npm run cut -- --plan ends a plan it cannot cut in plain words (order 461 point 5-4, report 456 point 4)', () => {
  let dir = ''
  const file = (name: string, text: string): string => {
    const at = path.join(dir, name)
    fs.writeFileSync(at, text)
    return at
  }
  const cut = (...plan: string[]): { status: number | null; stdout: string; stderr: string } =>
    spawnSync(process.execPath, [rel('tools', 'cut.mjs'), '--plan', ...plan, '--out', path.join(dir, 'out')], { encoding: 'utf8', timeout: 60000, env: { ...process.env, SHOWCASE_RENDERER: 'none' } })
  const refused = (run: { status: number | null; stdout: string; stderr: string }): string => {
    expect([run.status, run.stdout]).toEqual([1, ''])
    expect(run.stderr).not.toMatch(/^\s+at /m)
    expect(run.stderr).not.toMatch(/SHOWCASE_RENDERER/)
    expect(fs.existsSync(path.join(dir, 'out'))).toBe(false)
    return run.stderr
  }

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cut-tool-'))
  })
  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('says of a file that is not JSON that it is not, in one line that names the file', () => {
    const at = file('nan.json', '{\n  "id": "test-cut-tool",\n  "shots": NaN\n}\n')
    const words = refused(cut(at))
    expect(words.startsWith(`the plan in ${at} is not JSON: `)).toBe(true)
    expect(words.trimEnd().split('\n').length).toBe(1)
  }, 90000)

  it('says of a file that is not there that it is not there, in one line', () => {
    const at = path.join(dir, 'none.json')
    expect(refused(cut(at))).toBe(`there is no plan at ${at}: the file is not there\n`)
  }, 90000)

  it('says the one reason a plan is refused for in one line, and several reasons in a line each', () => {
    expect(refused(cut(file('extra.json', JSON.stringify({ ...valid, extra: 1 }))))).toBe("the plan is not valid: the plan has a field that is not a plan's: extra\n")
    expect(refused(cut(file('two.json', JSON.stringify({ ...valid, extra: 1, more: 2 }))))).toBe("the plan is not valid:\n- the plan has a field that is not a plan's: extra\n- the plan has a field that is not a plan's: more\n")
  }, 180000)

  it('says the reason a cut is refused for, which is found once the cameras are worked out', () => {
    const near = { ...valid.shots[0]!.takes[1]!, camera: { camera: 'surface', distanceMm: 40 } }
    const plan = { ...valid, shots: [{ ...valid.shots[0]!, takes: [valid.shots[0]!.takes[0]!, near] }] }
    expect(refused(cut(file('focus.json', JSON.stringify(plan))))).toMatch(/^the plan's cut is not valid: take near puts the focus at or behind the lens at frame \d+: the distance \(40 mm\) plus the focus shift \(-52 mm\) is not above zero\n$/)
  }, 90000)

  it('ends in one line as well where the plan is cut and the page cannot be opened', () => {
    const run = cut(file('valid.json', JSON.stringify(valid)))
    expect([run.status, run.stdout]).toEqual([1, ''])
    expect(run.stderr).toMatch(/^(dist\/ does not match the source\. Run npm run build\.|SHOWCASE_RENDERER is none\. It is swiftshader or lavapipe\.)\n$/)
    expect(fs.existsSync(path.join(dir, 'out'))).toBe(false)
  }, 90000)

  it('says of --plan without a file, and of a file that holds no plan, what is wanted', () => {
    expect(refused(cut())).toBe('--plan needs the file of a plan, as cut/FORM.md describes it\n')
    const at = file('null.json', 'null\n')
    expect(refused(cut(at))).toBe(`the plan in ${at} is not an object with an id and a list of shots\n`)
    const list = file('list.json', '[]\n')
    expect(refused(cut(list))).toBe(`the plan in ${list} is not an object with an id and a list of shots\n`)
  }, 180000)
})
