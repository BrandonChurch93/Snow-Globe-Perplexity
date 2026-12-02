import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { lockWaitLine } from '../tools/lib/page.mjs'
import { parseArgs, rel } from '../tools/lib/paths.mjs'
import { ANIMATIC_PLAN_SWITCHES, ANIMATIC_STILLS_SWITCHES, CUT_SWITCHES, animaticNotKnown, given, notKnown } from '../tools/lib/switches.mjs'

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
  const tool = (timeout: number, plan: string[]): { status: number | null; stdout: string; stderr: string } =>
    spawnSync(process.execPath, [rel('tools', 'cut.mjs'), '--plan', ...plan, '--out', path.join(dir, 'out')], { encoding: 'utf8', timeout, env: { ...process.env, SHOWCASE_RENDERER: 'none' } })
  const cut = (...plan: string[]): { status: number | null; stdout: string; stderr: string } => tool(60000, plan)
  const LOCK_WAIT = 20 * 60 * 1000
  const NO_PAGE = /^(dist\/ does not match the source\. Run npm run build\.|SHOWCASE_RENDERER is none\. It is swiftshader or lavapipe\.)\n$/
  const holder = { pid: 4321, what: 'film.mjs --what film-b', since: '2026-11-30T16:00:00.000Z' }
  const waitWords = `${lockWaitLine(holder, 0).split(': ')[0]}: `
  const ownWords = (stderr: string): string =>
    stderr
      .split('\n')
      .filter((line) => !line.startsWith(waitWords))
      .join('\n')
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

  // the tool waits for the clone's lock with no limit, and another file of the suite can hold it for minutes
  it('ends in one line as well where the plan is cut and the page cannot be opened', () => {
    const run = tool(LOCK_WAIT, [file('valid.json', JSON.stringify(valid))])
    expect([run.status, run.stdout]).toEqual([1, ''])
    expect(ownWords(run.stderr)).toMatch(NO_PAGE)
    expect(fs.existsSync(path.join(dir, 'out'))).toBe(false)
  }, LOCK_WAIT + 30000)

  it("holds that one line also where the tool waited for the clone's lock first, as it does where tests or a render share the tree: the lines of the wait are the lock's and not the tool's end (order 476, should 5)", () => {
    expect(waitWords).toBe("waiting for the render that holds this clone's lock: ")
    const end = 'SHOWCASE_RENDERER is none. It is swiftshader or lavapipe.\n'
    const waited = `${lockWaitLine(holder, 0)}\n${lockWaitLine(holder, 60)}\n${lockWaitLine(holder, 120)}\n${end}`
    expect(waited.split('\n').length).toBe(5)
    expect(ownWords(waited)).toBe(end)
    expect(ownWords(waited)).toMatch(NO_PAGE)
    expect(ownWords(end)).toBe(end)
    expect(ownWords(`${lockWaitLine(holder, 0)}\n`)).toBe('')
    const two = `the plan is not valid:\n- it speaks of waiting for the render that holds this clone's lock: no\n`
    expect(ownWords(two)).toBe(two)
    expect(ownWords(`${end}${end}`)).not.toMatch(NO_PAGE)
  })

  it('says of --plan without a file, and of a file that holds no plan, what is wanted', () => {
    expect(refused(cut())).toBe('--plan needs the file of a plan, as cut/FORM.md describes it\n')
    const at = file('null.json', 'null\n')
    expect(refused(cut(at))).toBe(`the plan in ${at} is not an object with an id and a list of shots\n`)
    const list = file('list.json', '[]\n')
    expect(refused(cut(list))).toBe(`the plan in ${list} is not an object with an id and a list of shots\n`)
  }, 180000)
})

describe('a switch that a tool does not know is refused before anything is written or drawn (order 476, should 4)', () => {
  const CUT = '--plan, --out, --local'
  const OF_A_PLAN = '--tier, --format, --step, --coarse, --first, --last, --frames, --gather, --join, --partial, --strip, --sound, --plates, --out, --engine'
  const cutLine = (what: string): string => `${what} not known to npm run cut: it takes ${CUT}. Nothing was written or drawn.`
  const stillsLine = (what: string): string => `${what} not known to npm run animatic without --plan: it takes --frames-only, --sheet, and with --plan <file> it takes ${OF_A_PLAN}. Nothing was written or drawn.`
  const planLine = (what: string): string => `${what} not known to npm run animatic with --plan: it takes --plan, ${OF_A_PLAN}. Nothing was written or drawn.`
  const lies = ['cut/CUTLIST.json', 'cut/CUES.md', 'cut/SHOTS.md', 'cut/JUDGED.md', 'out/roughcut.mp4', 'out/roughcut.json', 'out/work/animatic/roughcut.part.mp4']
  const held = (): unknown[] =>
    lies.map((f) => {
      const at = rel(...f.split('/'))
      return fs.existsSync(at) ? [f, fs.statSync(at).mtimeMs, fs.statSync(at).size] : [f, 'is not there']
    })
  const run = (tool: string, ...given: string[]): { status: number | null; stdout: string; stderr: string } => spawnSync(process.execPath, [rel('tools', tool), ...given], { encoding: 'utf8', timeout: 15000, env: { ...process.env, SHOWCASE_RENDERER: 'none' } })
  const refused = (r: { status: number | null; stdout: string; stderr: string }, line: string): void => expect([r.status, r.stdout, r.stderr]).toEqual([1, '', `${line}\n`])
  let dir = ''
  let plan = ''

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'switches-'))
    plan = path.join(dir, 'plan.json')
    fs.writeFileSync(plan, JSON.stringify(valid))
  })
  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('npm run cut: --help, a switch that is misspelt, one written with =, and a word that stands by itself each end in one line with exit code 1, and nothing of cut/ is touched', () => {
    const before = held()
    expect(before.slice(0, 4).every((f) => (f as unknown[]).length === 3), 'the cut of the film lies in cut/').toBe(true)
    refused(run('cut.mjs', '--help'), cutLine('--help is'))
    refused(run('cut.mjs', '--plan', plan, '--out', path.join(dir, 'cut'), '--help'), cutLine('--help is'))
    refused(run('cut.mjs', '--plann', plan, '--out', path.join(dir, 'cut')), cutLine('--plann is'))
    refused(run('cut.mjs', '--out=x', '--verbose'), cutLine('--out=x and --verbose are'))
    refused(run('cut.mjs', '-h'), cutLine('-h is'))
    refused(run('cut.mjs', plan), cutLine(`${plan} is`))
    refused(run('cut.mjs', '--plan', plan, '--no-air'), cutLine('--no-air is'))
    expect(fs.existsSync(path.join(dir, 'cut'))).toBe(false)
    expect(held()).toEqual(before)
  }, 120000)

  it('npm run animatic without --plan: --help, a switch of the animatic of a plan, and a word by itself are refused, and no frame of the rough cut is laid out', () => {
    const before = held()
    refused(run('animatic.mjs', '--help'), stillsLine('--help is'))
    refused(run('animatic.mjs', '--join', '--step', '12'), stillsLine('--join and --step are'))
    refused(run('animatic.mjs', '--sheet', '--frames-only', '0', '--frame-only', '1'), stillsLine('--frame-only is'))
    refused(run('animatic.mjs', '-h'), stillsLine('-h is'))
    refused(run('animatic.mjs', '--no-air', '--sheet'), stillsLine('--no-air is'))
    expect(held()).toEqual(before)
  }, 120000)

  it('npm run animatic with --plan: --help and a switch of the other animatic are refused, a word by itself is a folder only after --gather, and a --plan without a file is no animatic without a plan', () => {
    const before = held()
    refused(run('animatic.mjs', '--plan', plan, '--help'), planLine('--help is'))
    refused(run('animatic.mjs', '--plan', plan, '--join', '--sheet'), planLine('--sheet is'))
    refused(run('animatic.mjs', '--plan', plan, '--join', 'no', 'stray'), planLine('stray is'))
    refused(run('animatic.mjs', '--plan', plan, '--no-air'), planLine('--no-air is'))
    refused(run('animatic.mjs', '--plan', ''), '--plan needs the file of a plan, as cut/FORM.md describes it')
    refused(run('animatic.mjs', '--plan'), '--plan needs the file of a plan, as cut/FORM.md describes it')
    expect(fs.readdirSync(dir)).toEqual(['plan.json'])
    const gathered = run('animatic.mjs', '--plan', plan, '--gather', path.join(dir, 'a'), path.join(dir, 'b'), '--frames', path.join(dir, 'all'))
    expect(gathered.status).toBe(1)
    expect(gathered.stdout + gathered.stderr).not.toContain('not known')
    expect(gathered.stdout + gathered.stderr).toContain(path.join(dir, 'b'))
    expect(held()).toEqual(before)
  }, 120000)

  it('names every switch that the two tools read, and no other, so that a switch that is added is known', () => {
    const text = (...file: string[]): string => fs.readFileSync(rel(...file), 'utf8')
    const read = (source: string): string[] => [...new Set([...source.matchAll(/\bargs(?:\.([a-zA-Z]+)|\['([a-z-]+)'\])/g)].map((m) => m[1] ?? m[2]!))].sort()
    expect(read(text('tools', 'cut.mjs'))).toEqual([...CUT_SWITCHES].sort())
    expect(read(text('tools', 'animatic.mjs'))).toEqual(['plan', ...ANIMATIC_STILLS_SWITCHES].sort())
    const drawn = text('tools', 'lib', 'drawn.mjs')
    const from = drawn.indexOf('export async function drawnAnimatic(')
    expect(from).toBeGreaterThan(0)
    expect(read(drawn.slice(0, from))).toEqual([])
    expect(read(drawn.slice(from))).toEqual([...ANIMATIC_PLAN_SWITCHES].sort())
  })

  it('says nothing where all is known, takes the words after --gather for its folders, and says a switch once and in the order given', () => {
    expect(notKnown(['--plan', 'p.json', '--out', 'x', '--local'], CUT_SWITCHES, 'npm run cut')).toBe(null)
    expect(notKnown([], CUT_SWITCHES, 'npm run cut')).toBe(null)
    expect(notKnown(['--out', '--local', '--plan'], CUT_SWITCHES, 'npm run cut')).toBe(null)
    expect(notKnown(['one', '--help', '--plan', 'p.json', '', '--help', '--', 'one'], CUT_SWITCHES, 'npm run cut')).toBe(cutLine("one and --help and '' and -- are"))
    expect(animaticNotKnown([])).toBe(null)
    expect(animaticNotKnown(['--sheet', '--frames-only', '0,12'])).toBe(null)
    expect(animaticNotKnown(['--plan', 'p.json', '--gather', 'a', 'b', 'c', '--join', '--partial', '--strip', 'no', '--step', '12'])).toBe(null)
    expect(animaticNotKnown(['--plan', 'p.json', '--join', 'yes', 'b'])).toBe(planLine('b is'))
    expect(animaticNotKnown(['--plan', '--help'])).toBe(planLine('--help is'))
    expect(animaticNotKnown(['--gather', 'a', 'b'])).toBe(stillsLine('--gather and b are'))
  })

  it("reads a command line as the tools' own reader does: the same switches, and the same words that stand by themselves", () => {
    const lines = [[], ['--plan', 'p.json'], ['--plan'], ['--plan', '', '--out', 'x'], ['a', '--out', 'b', 'c', '--local', '--step', '12', 'd'], ['--out=x', '--verbose', '-h'], ['--', '--help', 'x', 'y'], ['--gather', 'a,b', 'c', '--frames', 'all'], ['--step', '-2', '--first', '--last']]
    for (const argv of lines) {
      const args = (parseArgs as (argv: string[]) => Record<string, unknown>)(argv)
      const got = given(argv)
      expect([...new Set(got.switches)], argv.join(' ')).toEqual(Object.keys(args).filter((k) => k !== '_'))
      expect(got.words, argv.join(' ')).toEqual(args._)
    }
  })
})
