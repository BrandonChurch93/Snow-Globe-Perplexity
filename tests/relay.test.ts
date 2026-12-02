// The channel's tool, held to tools/relay/SPEC.md. Bare repositories in a temporary folder whose path holds a space,
// no network, and no real waiting: the clock and the sleep are handed in, or the seconds are 0.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import * as R from '../tools/lib/relay.mjs'
import { keepAwake as machineAwake } from '../tools/lib/handoff-machine.mjs'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const TOOL = path.join(REPO, 'tools', 'relay.mjs')
const ADDRESS = '200545962+BrandonChurch93@users.noreply.github.com'
const TRAILER = 'Co-authored-by: Perplexity <noreply@perplexity.ai>'
const BRANCH = 'relay/4k'
const A = 'a'.repeat(40)
// What git takes from the environment before it takes "-c user.name": cleared here, so that the tool's own word is what is tested.
const CLEARED = ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_AUTHOR_DATE', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'GIT_COMMITTER_DATE', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']
const SET = ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'GIT_TERMINAL_PROMPT']
const before: Record<string, string | undefined> = {}

let root = ''
let toolRepo = ''
let toolSha = ''
let worlds = 0

/** Plain git for the tests' own steps, as a list of arguments. It throws when git fails. */
function g(cwd: string, ...args: string[]): string {
  const r = spawnSync('git', ['-c', 'user.name=test', '-c', `user.email=${ADDRESS}`, ...args], { cwd, encoding: 'utf8', windowsHide: true })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} in ${cwd}: ${r.stderr}`)
  return r.stdout.trim()
}

/** The command itself, started as the owner's machines start it. */
function run(...args: string[]) {
  const r = spawnSync(process.execPath, [TOOL, ...args], { cwd: toolRepo, encoding: 'utf8', windowsHide: true })
  const lines = r.stdout.split(/\r?\n/).filter((l) => l !== '')
  return { code: r.status, out: r.stdout, err: r.stderr, lines, last: lines[lines.length - 1] ?? '' }
}

beforeAll(() => {
  for (const name of [...CLEARED, ...SET]) before[name] = process.env[name]
  for (const name of CLEARED) delete process.env[name]
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'relay test '))
  fs.writeFileSync(path.join(root, 'gitconfig'), '')
  process.env.GIT_CONFIG_GLOBAL = path.join(root, 'gitconfig')
  process.env.GIT_CONFIG_NOSYSTEM = '1'
  process.env.GIT_TERMINAL_PROMPT = '0'
  // A repository of its own that holds the two texts of the page in one commit: what `init` reads by git show.
  toolRepo = path.join(root, 'tool repo')
  fs.mkdirSync(path.join(toolRepo, 'tools', 'relay'), { recursive: true })
  for (const name of ['README.md', 'KICKOFF.md']) fs.copyFileSync(path.join(REPO, 'tools', 'relay', name), path.join(toolRepo, 'tools', 'relay', name))
  g(toolRepo, 'init', '--quiet')
  g(toolRepo, '-c', 'core.autocrlf=false', 'add', '--', 'tools')
  g(toolRepo, 'commit', '--quiet', '-m', 'the texts')
  toolSha = g(toolRepo, 'rev-parse', 'HEAD')
})

afterAll(() => {
  for (const name of [...CLEARED, ...SET]) {
    if (before[name] === undefined) delete process.env[name]
    else process.env[name] = before[name]
  }
  if (root) fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 })
})

/** One channel of its own: a bare origin, the Builder's clone made by makeChannel and pushed, the PC's clone. */
function world() {
  const dir = path.join(root, `w${++worlds}`)
  fs.mkdirSync(dir)
  const origin = path.join(dir, 'origin.git')
  g(dir, 'init', '--bare', '--quiet', origin)
  const builder = path.join(dir, 'builder side')
  const made = R.makeChannel({ repoDir: toolRepo, tool: toolSha, repo: origin, branch: BRANCH, renderBranch: 'agent/render-x', partsBranch: 'parts/x', dir: builder, push: true })
  if (!made.ok) throw new Error(`makeChannel: ${made.error}`)
  const pc = path.join(dir, 'pc side')
  g(dir, 'clone', '--quiet', '-c', 'core.autocrlf=false', '--branch', BRANCH, '--single-branch', origin, pc)
  return { dir, origin, builder, pc, sha: String(made.sha) }
}

/** A text for --text, in a file whose path holds a space. */
function textFile(dir: string, text: string, name = 'entry.txt'): string {
  const file = path.join(dir, name)
  fs.writeFileSync(file, text)
  return file
}

type Who = 'builder' | 'pc'
const logOf = (clone: string, who: Who) => path.join(clone, 'relay', `from-${who}.md`)
const read = (file: string) => fs.readFileSync(file, 'utf8')

/** Adds raw text to a side's log by hand, commits and pushes it: what a hand or a broken tool could leave there. */
function byHand(clone: string, who: Who, text: string) {
  fs.appendFileSync(logOf(clone, who), text)
  g(clone, 'add', '--', 'relay')
  g(clone, 'commit', '--quiet', '-m', 'by hand')
  g(clone, 'push', '--quiet', 'origin', `HEAD:${BRANCH}`)
}

const TIME = '1:34 PM Mountain, December 2'
/** An entry as the tool writes it, and a log made of its first line and such entries. */
const entry = (who: Who, n: number, body: string) => R.formatEntry({ who, n, time: TIME, body })
const log = (who: Who, ...parts: string[]) => `${R.HEADS[who]}\n${parts.join('')}`

/** Every file under a folder with the hash of its bytes: the state of the folder, to show that nothing was written. */
function state(dir: string): string {
  const out: string[] = []
  const walk = (d: string) => {
    for (const name of fs.readdirSync(d).sort()) {
      const p = path.join(d, name)
      if (fs.statSync(p).isDirectory()) walk(p)
      else out.push(`${path.relative(dir, p)} ${crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex')}`)
    }
  }
  walk(dir)
  return out.join('\n')
}

describe('the grammar of the two logs', () => {
  it('holds the fixed names of the page', () => {
    expect(R.HEADS).toEqual({ builder: '# From the Builder to Claude Code on the render PC', pc: '# From Claude Code on the render PC to the Builder' })
    expect(R.VERCEL_JSON).toBe('{"git":{"deploymentEnabled":false}}\n')
    expect(R.MAX_FILE_BYTES).toBe(2000000)
    expect(R.PLACEHOLDERS).toEqual(['REPO', 'RELAY_BRANCH', 'RENDER_BRANCH', 'PARTS_BRANCH', 'TOOL_COMMIT'])
  })

  it('reads whole entries with every name of their shape', () => {
    const { entries, open, faults } = R.parseLog(log('builder', entry('builder', 1, 'First.\nGO render'), entry('builder', 2, 'Second.')), 'builder')
    expect(open).toBeNull()
    expect(faults).toEqual([])
    expect(entries).toEqual([
      { who: 'builder', n: 1, time: TIME, head: `## BUILDER 1, ${TIME}`, body: 'First.\nGO render', line: 3, index: 0, inOrder: true, controls: [{ kind: 'go', step: 'render' }] },
      { who: 'builder', n: 2, time: TIME, head: `## BUILDER 2, ${TIME}`, body: 'Second.', line: 10, index: 1, inOrder: true, controls: [] },
    ])
    // The PC's log holds no controls, whatever its lines say.
    const pc = R.parseLog(log('pc', entry('pc', 1, 'STOP\nGO render')), 'pc')
    expect(pc.entries.map((e) => [e.who, e.n, e.controls])).toEqual([['pc', 1, []]])
    expect(pc.faults).toEqual([])
  })

  it('does not act on a half written entry: parseLog, builderState, nextNumber', () => {
    const text = log('builder', entry('builder', 1, 'First.'), `\n## BUILDER 2, ${TIME}\n\nSTOP\nGO render\nRENDER PIN ${A}\n`)
    const parsed = R.parseLog(text, 'builder')
    expect(parsed.entries.map((e) => e.n)).toEqual([1])
    expect(parsed.open).toEqual({ n: 2, line: 9 })
    expect(parsed.faults).toEqual([])
    const s = R.builderState(text)
    expect([s.last, s.stop, s.go, s.commits.render, s.done, s.open]).toEqual([1, null, {}, null, null, { n: 2, line: 9 }])
    expect(R.stoppedFor(s, 'render')).toBeNull()
    // Not counted: the next number is still 2, and the same text with its end line is entry 2 whole.
    expect(R.nextNumber(text, 'builder')).toBe(2)
    const whole = R.builderState(`${text}\nEND OF ENTRY 2\n`)
    expect([whole.last, whole.stop, whole.open]).toEqual([2, { n: 2, index: 1 }, null])
  })

  it('names a broken entry in faults and never acts on it', () => {
    // A head followed by another head before its end; an end line with no head; an end line with another number; the other side's head.
    const text = log('builder', `\n## BUILDER 1, x\nSTOP\n`, entry('builder', 1, 'Whole.'), '\nEND OF ENTRY 7\n', `\n## BUILDER 2, x\nGO render\nEND OF ENTRY 3\n`, `\n## PC 2, x\nSTOP\nEND OF ENTRY 2\n`, entry('builder', 2, 'Two.'))
    const parsed = R.parseLog(text, 'builder')
    expect(parsed.entries.map((e) => [e.n, e.inOrder])).toEqual([[1, true], [2, true]])
    expect(parsed.faults.length).toBeGreaterThanOrEqual(4)
    for (const f of parsed.faults) {
      expect(Object.keys(f).sort()).toEqual(['line', 'n', 'why'])
      expect(f.why).toMatch(/^[\x20-\x7e]+\.$/)
    }
    expect(parsed.faults.map((f) => f.line)).toEqual([...parsed.faults.map((f) => f.line)].sort((a, b) => a - b))
    const s = R.builderState(text)
    expect([s.last, s.stop, s.go]).toEqual([2, null, {}])
  })
})
