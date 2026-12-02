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
const ADDRESS = '200545962+BrandonChurch93@users.noreply.github.com'
const TRAILER = 'Co-authored-by: Perplexity <noreply@perplexity.ai>'
const BRANCH = 'relay/4k'
const A = 'a'.repeat(40)
// What git takes from the environment before it takes "-c user.name": cleared here, so that the tool's own word is what is tested.
const CLEARED = ['GIT_TERMINAL_PROMPT', 'GCM_INTERACTIVE', 'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_AUTHOR_DATE', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'GIT_COMMITTER_DATE', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']
const SET = ['GIT_CONFIG_GLOBAL', 'GIT_CONFIG_SYSTEM']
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

beforeAll(() => {
  for (const name of [...CLEARED, ...SET]) before[name] = process.env[name]
  for (const name of CLEARED) delete process.env[name]
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'relay test '))
  // Git knows no name here: its two files of settings are one empty file, so every name on a commit is the tool's own word.
  fs.writeFileSync(path.join(root, 'gitconfig'), '')
  process.env.GIT_CONFIG_GLOBAL = path.join(root, 'gitconfig')
  process.env.GIT_CONFIG_SYSTEM = path.join(root, 'gitconfig')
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
function state(dir: string, withGit = true): string {
  const out: string[] = []
  const walk = (d: string) => {
    for (const name of fs.readdirSync(d).sort()) {
      const p = path.join(d, name)
      if (name === '.git' && !withGit) continue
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

describe('numbers, controls and STOP', () => {
  it('goes on counting from the last entry in order: a gap, a number twice, a lower number', () => {
    const text = log('builder', entry('builder', 1, 'One.'), entry('builder', 3, 'A gap.\nGO render'), entry('builder', 1, 'Twice.'), entry('builder', 2, 'Two.'), entry('builder', 2, 'Twice again.'), entry('builder', 1, 'Lower.'), entry('builder', 3, 'Three.'))
    const parsed = R.parseLog(text, 'builder')
    expect(parsed.entries.map((e) => [e.n, e.inOrder, e.index])).toEqual([[1, true, 0], [3, false, 1], [1, false, 2], [2, true, 3], [2, false, 4], [1, false, 5], [3, true, 6]])
    expect(parsed.faults.map((f) => f.n)).toEqual([3, 1, 2, 1])
    expect(parsed.faults.map((f) => f.line)).toEqual(parsed.entries.filter((e) => !e.inOrder).map((e) => e.line))
    const s = R.builderState(text)
    expect(s.entries.map((e) => e.n)).toEqual([1, 2, 3])
    // The GO in the entry out of order is not acted on, and the count goes on.
    expect([s.last, s.go]).toEqual([3, {}])
    expect(R.nextNumber(text, 'builder')).toBe(4)
  })

  it('reads every control line, in the order of the body', () => {
    const B = 'b'.repeat(40)
    const C = '0123456789abcdef0123456789abcdef01234567'
    const body = ['Text before.', 'STOP', '  GO render  ', 'GO send-2', `TOOL COMMIT ${A}`, `RENDER PIN ${B}`, `SEND TOOLS ${C}`, 'THE JOB IS DONE', 'Text after.'].join('\n')
    expect(R.controlsOf(body)).toEqual([
      { kind: 'stop' },
      { kind: 'go', step: 'render' },
      { kind: 'go', step: 'send-2' },
      { kind: 'commit', role: 'tool', sha: A },
      { kind: 'commit', role: 'render', sha: B },
      { kind: 'commit', role: 'send', sha: C },
      { kind: 'done' },
    ])
    const s = R.builderState(log('builder', entry('builder', 1, body)))
    expect(s.commits).toEqual({ tool: { sha: A, n: 1 }, render: { sha: B, n: 1 }, send: { sha: C, n: 1 } })
    expect([s.done, s.stop, s.go]).toEqual([1, { n: 1, index: 0 }, { render: { n: 1, index: 0 }, 'send-2': { n: 1, index: 0 } }])
    expect(s.faults).toEqual([])
  })

  it('takes a line that is almost a control for none and names it in faults', () => {
    const almost = ['RENDER PIN abc', `RENDER PIN ${A.toUpperCase()}`, `TOOL COMMIT ${A.slice(1)}`, `SEND TOOLS ${A}0`, 'GO Render', 'GO', 'GO render now', 'STOP now', 'THE JOB IS DONE.', `RENDER PIN  ${A}`]
    expect(R.controlsOf(almost.join('\n'))).toEqual([])
    const text = log('builder', entry('builder', 1, ['A sentence that says STOP in its middle, or GO render.', 'stop', ...almost].join('\n')))
    const parsed = R.parseLog(text, 'builder')
    expect(parsed.entries[0].controls).toEqual([])
    expect(parsed.faults.map((f) => [f.n, f.line])).toEqual(almost.map((_, i) => [1, 7 + i]))
    for (const f of parsed.faults) expect(f.why).toMatch(/^[\x20-\x7e]+\.$/)
    const s = R.builderState(text)
    expect([s.stop, s.go, s.commits, s.done]).toEqual([null, {}, { tool: null, render: null, send: null }, null])
  })

  it('obeys a STOP in order and out of order, not in a half written entry, and lifts it by a later GO for its step alone', () => {
    const one = log('builder', entry('builder', 1, 'GO render'), entry('builder', 2, 'STOP'))
    let s = R.builderState(one)
    expect(s.stop).toEqual({ n: 2, index: 1 })
    // The GO stands before the STOP: it lifts nothing and is no answer.
    expect([R.stoppedFor(s, 'render'), R.stoppedFor(s, 'send'), R.answered(s, 'render', 0)]).toEqual([{ n: 2 }, { n: 2 }, null])
    // A later GO lifts it, for its step alone.
    s = R.builderState(one + entry('builder', 3, 'GO render'))
    expect([R.stoppedFor(s, 'render'), R.stoppedFor(s, 'send')]).toEqual([null, { n: 2 }])
    expect([R.answered(s, 'render', 0), R.answered(s, 'render', 2), R.answered(s, 'render', 3), R.answered(s, 'send', 0)]).toEqual([3, 3, null, null])
    // Out of order: the STOP counts, the GO of such an entry does not.
    s = R.builderState(one + entry('builder', 3, 'GO render') + entry('builder', 7, 'STOP') + entry('builder', 9, 'GO render'))
    expect(s.stop).toEqual({ n: 7, index: 3 })
    expect([s.last, R.stoppedFor(s, 'render'), R.answered(s, 'render', 0)]).toEqual([3, { n: 7 }, null])
    // In a half written entry it does not count.
    s = R.builderState(log('builder', entry('builder', 1, 'GO render'), `\n## BUILDER 2, ${TIME}\n\nSTOP\n`))
    expect([s.stop, R.stoppedFor(s, 'render'), R.answered(s, 'render', 0)]).toEqual([null, null, 1])
    // The entry is the unit: a GO in the entry that holds the STOP neither lifts it nor answers.
    s = R.builderState(log('builder', entry('builder', 1, 'STOP\nGO render')))
    expect([R.stoppedFor(s, 'render'), R.answered(s, 'render', 0)]).toEqual([{ n: 1 }, null])
    // No word of a log is taken for a step because an object holds that name by itself.
    expect([R.stoppedFor(s, 'constructor'), R.answered(s, 'constructor', 0)]).toEqual([{ n: 1 }, null])
  })
})

describe('what the tool writes', () => {
  it('formats an entry and numbers the next one', () => {
    expect(R.formatEntry({ who: 'pc', n: 4, time: TIME, body: '\uFEFF\r\n\r\nOne.  \r\n\r\nTwo.\r\n\r\n' })).toBe(`\n## PC 4, ${TIME}\n\nOne.\n\nTwo.\n\nEND OF ENTRY 4\n`)
    expect(R.formatEntry({ who: 'builder', n: 1, time: TIME, body: 'GO render' })).toBe(`\n## BUILDER 1, ${TIME}\n\nGO render\n\nEND OF ENTRY 1\n`)
    expect(R.nextNumber(`${R.HEADS.pc}\n`, 'pc')).toBe(1)
    expect(R.nextNumber('', 'builder')).toBe(1)
    expect(R.nextNumber(log('pc', entry('pc', 1, 'a'), entry('pc', 2, 'b'), entry('pc', 5, 'out of order')), 'pc')).toBe(3)
    // What was formatted reads back as it was given.
    const back = R.parseLog(log('pc', entry('pc', 1, 'One.\n\nTwo.')), 'pc').entries[0]
    expect([back.body, back.time, back.head]).toEqual(['One.\n\nTwo.', TIME, `## PC 1, ${TIME}`])
  })

  it('writes the time of a head in Mountain Time, in ASCII, summer and winter', () => {
    expect(R.mountainTime(new Date('2026-12-02T20:34:00Z'))).toBe('1:34 PM Mountain, December 2')
    expect(R.mountainTime(new Date('2026-07-04T06:05:00Z'))).toBe('12:05 AM Mountain, July 4')
    expect(R.mountainTime(new Date('2027-01-01T19:00:00Z'))).toBe('12:00 PM Mountain, January 1')
    expect(R.mountainTime()).toMatch(/^([1-9]|1[0-2]):[0-5][0-9] (AM|PM) Mountain, [A-Z][a-z]+ ([1-9]|[12][0-9]|3[01])$/)
  })

  it('refuses a body that is empty or holds a head or an end line', () => {
    for (const bad of ['', ' \n\t\r\n', 'Text.\n## BUILDER 3, x', '## PC 1', 'Text.\nEND OF ENTRY 2  \nMore.']) expect(R.bodyProblem(bad)).toMatch(/^[\x20-\x7e]+\.$/)
    for (const good of ['Text.', '### A smaller head\n## BUILDER x\nEND OF ENTRY\nEND OF ENTRY 0\n # BUILDER 1', 'STOP']) expect(R.bodyProblem(good)).toBeNull()
  })

  it('fills every placeholder and throws when one is left or a value is missing', () => {
    const values = { REPO: 'https://example.invalid/r', RELAY_BRANCH: 'relay/4k', RENDER_BRANCH: 'render', PARTS_BRANCH: 'parts', TOOL_COMMIT: A }
    expect(R.fill('{{REPO}} {{RELAY_BRANCH}} {{RENDER_BRANCH}} {{PARTS_BRANCH}} {{TOOL_COMMIT}} {{REPO}}', values)).toBe(`https://example.invalid/r relay/4k render parts ${A} https://example.invalid/r`)
    expect(() => R.fill('{{REPO}} and {{OTHER}}', values)).toThrow(/OTHER/)
    expect(() => R.fill('no placeholder at all', { ...values, TOOL_COMMIT: undefined })).toThrow(/TOOL_COMMIT/)
    for (const name of ['README.md', 'KICKOFF.md']) expect(R.fill(read(path.join(REPO, 'tools', 'relay', name)), values)).not.toMatch(/\{\{|\}\}/)
  })
})

describe('line ends', () => {
  it('reads a CRLF log as the LF log, and a log with no final line feed', () => {
    const lf = log('builder', entry('builder', 1, 'One.\nGO render'), entry('builder', 3, 'Out of order.\nSTOP'), `\n## BUILDER 2, ${TIME}\n\nHalf.`)
    const crlf = lf.replace(/\n/g, '\r\n')
    expect(R.parseLog(crlf, 'builder')).toEqual(R.parseLog(lf, 'builder'))
    expect(R.builderState(crlf)).toEqual(R.builderState(lf))
    expect([R.builderState(crlf).stop, R.builderState(crlf).open]).toEqual([{ n: 3, index: 1 }, { n: 2, line: 17 }])
    // No final line feed: the end line is the last of the file's bytes, and the entry is whole.
    const cut = log('pc', entry('pc', 1, 'One.')).replace(/\n$/, '')
    expect(cut.endsWith('END OF ENTRY 1')).toBe(true)
    expect([R.parseLog(cut, 'pc').entries.map((e) => e.n), R.parseLog(cut, 'pc').open]).toEqual([[1], null])
    expect(R.nextNumber(cut.replace(/\n/g, '\r\n'), 'pc')).toBe(2)
  })
})

describe('init', () => {
  const blob = (clone: string, name: string) => spawnSync('git', ['cat-file', 'blob', `HEAD:${name}`], { cwd: clone, windowsHide: true }).stdout
  const make = (w: { origin: string; dir: string }, more: object) => R.makeChannel({ repoDir: toolRepo, tool: toolSha, repo: w.origin, branch: 'relay/other', renderBranch: 'r', partsBranch: 'p', dir: path.join(w.dir, 'unused'), ...more })

  it('makes one commit on the orphan branch that holds the five files and no other', () => {
    const w = world()
    expect(g(w.builder, 'ls-tree', '-r', '--name-only', 'HEAD').split('\n')).toEqual(['relay/KICKOFF.md', 'relay/README.md', 'relay/from-builder.md', 'relay/from-pc.md', 'vercel.json'])
    expect([g(w.builder, 'rev-list', '--count', 'HEAD'), g(w.builder, 'rev-list', '--max-parents=0', 'HEAD')]).toEqual(['1', w.sha])
    expect([g(w.builder, 'symbolic-ref', '--short', 'HEAD'), g(w.builder, 'remote', 'get-url', 'origin'), g(w.builder, 'status', '--porcelain')]).toEqual([BRANCH, w.origin, ''])
    expect(g(w.origin, 'for-each-ref', '--format=%(objectname) %(refname)')).toBe(`${w.sha} refs/heads/${BRANCH}`)
    // The bytes as the commit holds them.
    expect(blob(w.builder, 'vercel.json').equals(Buffer.from('{"git":{"deploymentEnabled":false}}\n'))).toBe(true)
    expect(blob(w.builder, 'relay/from-builder.md').toString()).toBe('# From the Builder to Claude Code on the render PC\n')
    expect(blob(w.builder, 'relay/from-pc.md').toString()).toBe('# From Claude Code on the render PC to the Builder\n')
    const values: Record<string, string> = { REPO: w.origin, RELAY_BRANCH: BRANCH, RENDER_BRANCH: 'agent/render-x', PARTS_BRANCH: 'parts/x', TOOL_COMMIT: toolSha }
    for (const name of ['README.md', 'KICKOFF.md']) {
      const text = blob(w.builder, `relay/${name}`).toString()
      expect(text).not.toMatch(/\{\{|\}\}/)
      expect(text).toBe(read(path.join(REPO, 'tools', 'relay', name)).replace(/\{\{([A-Z_]+)\}\}/g, (_, key: string) => values[key]))
    }
    expect(blob(w.builder, 'relay/KICKOFF.md').toString()).toContain(`THE COMMIT OF THE CHANNEL'S TOOL: ${toolSha}`)
    // Who commits: the Builder, and the message ends once with the co-author line.
    expect(g(w.builder, 'log', '-1', '--format=%an <%ae>|%cn <%ce>')).toBe(`Brandon Church <${ADDRESS}>|Brandon Church <${ADDRESS}>`)
    const message = g(w.builder, 'log', '-1', '--format=%B').split('\n')
    expect([message.filter((l) => l === TRAILER).length, message[message.length - 1]]).toEqual([1, TRAILER])
  })

  it('refuses a branch that is on origin already and a folder that is not empty, and makes nothing then', () => {
    const w = world()
    const full = path.join(w.dir, 'full')
    fs.mkdirSync(full)
    fs.writeFileSync(path.join(full, 'kept.txt'), 'kept')
    const was = state(w.dir)
    const again = make(w, { branch: BRANCH, dir: path.join(w.dir, 'again'), push: true })
    expect([again.ok, again.pushed, again.sha, again.error]).toEqual([false, false, null, `The branch ${BRANCH} is on origin already.`])
    expect(make(w, { dir: full }).error).toBe(`The folder ${full} is there already and is not empty.`)
    expect(make(w, { tool: 'abc' }).ok).toBe(false)
    expect(make(w, { tool: 'f'.repeat(40) }).error).toMatch(/^tools\/relay\/README\.md cannot be read in the commit f{40}: /)
    expect(make(w, { branch: 'no..name' }).ok).toBe(false)
    expect(state(w.dir)).toBe(was)
    // An empty folder is taken, and without push nothing goes to origin.
    const empty = path.join(w.dir, 'empty')
    fs.mkdirSync(empty)
    const made = make(w, { dir: empty })
    expect([made.ok, made.pushed, made.branch, made.dir, made.sha]).toEqual([true, false, 'relay/other', empty, g(empty, 'rev-parse', 'HEAD')])
    expect(g(w.origin, 'for-each-ref', '--format=%(refname)')).toBe(`refs/heads/${BRANCH}`)
  })
})

/** The commits of a branch on origin, newest first: author, committer, subject, parents. */
const history = (origin: string) => g(origin, 'log', '--format=%an <%ae>|%cn <%ce>|%s|%P', BRANCH).split('\n').map((l) => l.split('|'))
const message = (repo: string, sha: string) => g(repo, 'log', '-1', '--format=%B', sha).trimEnd()
const isIn = (repo: string, sha: string, head: string) => spawnSync('git', ['merge-base', '--is-ancestor', sha, head], { cwd: repo, windowsHide: true }).status === 0
const BUILDER = `Brandon Church <${ADDRESS}>`
const PC = `render-pc <${ADDRESS}>`

describe('say and read between two clones of one bare origin', () => {
  it('adds entries with their files, each by its side, and each side reads the other', () => {
    const w = world()
    const file = textFile(w.dir, 'a report\r\nof two lines\r\n', 'report one.txt')
    const b1 = R.say({ clone: w.builder, who: 'builder', text: '\nWelcome.\nGO check\n\n', files: [file], now: new Date('2026-12-02T20:34:00Z') })
    expect([b1.n, b1.pushed, b1.tries, b1.error]).toEqual([1, true, 1, null])
    expect(b1.head).toBe(g(w.origin, 'rev-parse', `refs/heads/${BRANCH}`))
    expect(read(logOf(w.builder, 'builder'))).toBe(`${R.HEADS.builder}\n\n## BUILDER 1, 1:34 PM Mountain, December 2\n\nWelcome.\nGO check\n\nEND OF ENTRY 1\n`)
    const p1 = R.say({ clone: w.pc, who: 'pc', text: 'The doctor says PASS.' })
    expect([p1.n, p1.pushed, p1.tries, p1.error]).toEqual([1, true, 1, null])
    // The PC's pull was a fast forward: no merge commit, and the file is there under its own name with its own bytes.
    expect(read(path.join(w.pc, 'relay', 'files', 'report one.txt'))).toBe('a report\r\nof two lines\r\n')
    expect(history(w.origin).map((c) => c.slice(0, 3))).toEqual([[PC, PC, 'pc entry 1'], [BUILDER, BUILDER, 'builder entry 1'], [BUILDER, BUILDER, `channel ${BRANCH}: the two texts, the two logs, vercel.json`]])
    expect(message(w.origin, String(b1.head))).toBe(`builder entry 1\n\n${TRAILER}`)
    expect(message(w.origin, String(p1.head))).toBe('pc entry 1')
    const forPc = R.readAfter({ clone: w.pc, who: 'builder', after: 0 })
    expect([forPc.pulled, forPc.error, forPc.open, forPc.faults, forPc.entries.map((e) => [e.n, e.body, e.controls])]).toEqual([true, null, null, [], [[1, 'Welcome.\nGO check', [{ kind: 'go', step: 'check' }]]]])
    const forBuilder = R.readAfter({ clone: w.builder, who: 'pc', after: 0 })
    expect([forBuilder.pulled, forBuilder.entries.map((e) => [e.n, e.body])]).toEqual([true, [[1, 'The doctor says PASS.']]])
    expect(R.readAfter({ clone: w.builder, who: 'pc', after: 1 }).entries).toEqual([])
    expect([g(w.builder, 'status', '--porcelain'), g(w.pc, 'status', '--porcelain')]).toEqual(['', ''])
  })

  it('refuses a file over the limit, a file that is not there, a name taken by other bytes, and a body that cannot be one', () => {
    const w = world()
    const big = path.join(w.dir, 'big.bin')
    fs.writeFileSync(big, Buffer.alloc(R.MAX_FILE_BYTES + 1, 1))
    const edge = path.join(w.dir, 'edge.bin')
    fs.writeFileSync(edge, Buffer.alloc(R.MAX_FILE_BYTES, 2))
    const other = path.join(w.dir, 'other')
    fs.mkdirSync(other)
    fs.writeFileSync(path.join(other, 'edge.bin'), 'other bytes')
    expect(R.say({ clone: w.pc, who: 'pc', text: 'With a file of the limit exactly.', files: [edge] }).pushed).toBe(true)
    // say pulls before it refuses, so git's own notes of a fetch may change; the files, the commit and origin may not.
    const now = () => [state(w.pc, false), g(w.pc, 'rev-parse', 'HEAD'), g(w.pc, 'status', '--porcelain'), g(w.origin, 'rev-parse', `refs/heads/${BRANCH}`)]
    const was = now()
    const none = { n: null, head: null, pushed: false, tries: 0 }
    expect(R.say({ clone: w.pc, who: 'pc', text: 'Too big.', files: [big] })).toEqual({ ...none, error: `The file ${big} has 2000001 bytes, over the limit of 2000000.` })
    expect(R.say({ clone: w.pc, who: 'pc', text: 'Not there.', files: [path.join(w.dir, 'no such file.txt')] })).toEqual({ ...none, error: `The file ${path.join(w.dir, 'no such file.txt')} is not there.` })
    expect(R.say({ clone: w.pc, who: 'pc', text: 'Same name.', files: [path.join(other, 'edge.bin')] })).toEqual({ ...none, error: 'A file named edge.bin is in relay/files already with other bytes.' })
    expect(R.say({ clone: w.pc, who: 'pc', text: `Text.\n## PC 9, ${TIME}\n` }).error).toMatch(/^Line 2 of the text reads as the head or the end of an entry/)
    expect(R.say({ clone: w.pc, who: 'pc', text: 'Text.\nEND OF ENTRY 1' }).n).toBeNull()
    expect(R.say({ clone: w.pc, who: 'pc', text: ' \n' }).error).toBe('The text of the entry is empty.')
    expect(R.say({ clone: w.dir, who: 'pc', text: 'No clone.' }).n).toBeNull()
    // Nothing was added, committed or pushed by any of these.
    expect(now()).toEqual(was)
    // The same file again under its name is no refusal: the bytes are the same.
    expect(R.say({ clone: w.pc, who: 'pc', text: 'The same file again.', files: [edge] }).n).toBe(2)
  })
})

/** Runs `step` while the clone cannot reach origin: what it commits stays in the clone. */
function cutOff<T>(clone: string, origin: string, step: () => T): T {
  g(clone, 'remote', 'set-url', 'origin', path.join(origin, 'not there'))
  try {
    return step()
  } finally {
    g(clone, 'remote', 'set-url', 'origin', origin)
  }
}

describe('both sides at once', () => {
  it('keeps the commit when the push fails, sends it with the next one, and merges by the side that pulled', () => {
    // Git knows no name here (its settings are an empty file), and the environment names somebody else: the tool's word must hold.
    const other = { GIT_AUTHOR_NAME: 'Somebody Else', GIT_AUTHOR_EMAIL: 'else@example.invalid', GIT_COMMITTER_NAME: 'Somebody Else', GIT_COMMITTER_EMAIL: 'else@example.invalid' }
    Object.assign(process.env, other)
    try {
      const w = world()
      const b1 = cutOff(w.builder, w.origin, () => R.say({ clone: w.builder, who: 'builder', text: 'Builder one.', tries: 2 }))
      expect([b1.n, b1.pushed, b1.tries, b1.head]).toEqual([1, false, 2, g(w.builder, 'rev-parse', 'HEAD')])
      expect(b1.error).toMatch(/^[\x20-\x7e]+$/)
      const p1 = R.say({ clone: w.pc, who: 'pc', text: 'PC one.' })
      // The Builder's next entry: its pull is a merge now, and both of its entries go up with one push.
      const b2 = R.say({ clone: w.builder, who: 'builder', text: 'Builder two.' })
      expect([b2.n, b2.pushed, b2.tries]).toEqual([2, true, 1])
      // The same on the PC's side, where the pull of a reading makes the merge.
      const p2 = cutOff(w.pc, w.origin, () => R.say({ clone: w.pc, who: 'pc', text: 'PC two.', tries: 1 }))
      expect([p2.n, p2.pushed, p2.tries]).toEqual([2, false, 1])
      const b3 = R.say({ clone: w.builder, who: 'builder', text: 'Builder three.' })
      const seen = R.readAfter({ clone: w.pc, who: 'builder', after: 0 })
      expect([seen.pulled, seen.entries.map((e) => e.n)]).toEqual([true, [1, 2, 3]])
      const p3 = R.say({ clone: w.pc, who: 'pc', text: 'PC three.' })
      expect([p3.n, p3.pushed, p3.head]).toEqual([3, true, g(w.origin, 'rev-parse', `refs/heads/${BRANCH}`)])
      // Two merges, each by its side; the Builder's ends with the co-author line, the PC's holds none.
      const merges = history(w.origin).filter((c) => c[3].split(' ').length === 2)
      expect(merges.map((c) => c.slice(0, 3))).toEqual([[PC, PC, 'Merge the other side of the channel'], [BUILDER, BUILDER, 'Merge the other side of the channel']])
      const [pcMerge, builderMerge] = g(w.origin, 'log', '--merges', '--format=%H', BRANCH).split('\n')
      expect([message(w.origin, pcMerge), message(w.origin, builderMerge)]).toEqual(['Merge the other side of the channel', `Merge the other side of the channel\n\n${TRAILER}`])
      // No commit of this test's environment, no rewritten commit: every head either side ever had is in the history.
      expect(history(w.origin).every((c) => [BUILDER, PC].includes(c[0]) && c[1] === c[0])).toBe(true)
      for (const made of [b1, p1, b2, p2, b3, p3]) expect(isIn(w.origin, String(made.head), String(p3.head))).toBe(true)
      // Every entry of both sides is whole and in order, in both clones.
      R.readAfter({ clone: w.builder, who: 'pc', after: 0 })
      for (const clone of [w.builder, w.pc]) {
        expect(R.parseLog(read(logOf(clone, 'builder')), 'builder').entries.map((e) => [e.n, e.inOrder, e.body])).toEqual([[1, true, 'Builder one.'], [2, true, 'Builder two.'], [3, true, 'Builder three.']])
        expect(R.parseLog(read(logOf(clone, 'pc')), 'pc').entries.map((e) => [e.n, e.inOrder, e.body])).toEqual([[1, true, 'PC one.'], [2, true, 'PC two.'], [3, true, 'PC three.']])
      }
    } finally {
      for (const name of Object.keys(other)) delete process.env[name]
    }
  })

  // Not on Windows, by the platform: the other side's push is brought in by a pre-push hook, a shell script, at the one
  // moment between this side's pull and its push. The test above shows the same merge on every platform without a hook.
  it.skipIf(process.platform === 'win32')('pulls as a merge and pushes again when its push is refused, never a rebase, never a force', () => {
    for (const who of ['builder', 'pc'] as const) {
      const w = world()
      const [mine, theirs, them]: [string, string, Who] = who === 'builder' ? [w.builder, w.pc, 'pc'] : [w.pc, w.builder, 'builder']
      // The other side holds an entry that is committed and not yet pushed; the hook pushes it once, in the middle of this side's push.
      const first = cutOff(theirs, w.origin, () => R.say({ clone: theirs, who: them, text: 'From the other side, at the same moment.', tries: 1 }))
      const mark = path.join(w.dir, 'the hook ran')
      const hook = path.join(mine, '.git', 'hooks', 'pre-push')
      fs.writeFileSync(hook, ['#!/bin/sh', `[ -e '${mark}' ] && exit 0`, `: > '${mark}'`, 'unset $(git rev-parse --local-env-vars)', `exec git -C '${theirs}' push --quiet origin HEAD:${BRANCH}`, ''].join('\n'))
      fs.chmodSync(hook, 0o755)
      const said = R.say({ clone: mine, who, text: 'From this side.' })
      expect([said.n, said.pushed, said.tries, said.error, fs.existsSync(mark)]).toEqual([1, true, 2, null, true])
      // Origin holds a merge by this side: its first parent is this side's entry, its second the other side's commit as it was pushed.
      const [head, parents, by, subject] = g(w.origin, 'log', '-1', '--format=%H|%P|%an <%ae>|%s', BRANCH).split('|')
      expect([head, parents.split(' ')[1], by, subject]).toEqual([said.head, first.head, who === 'builder' ? BUILDER : PC, 'Merge the other side of the channel'])
      expect(g(w.origin, 'log', '-1', '--format=%s', parents.split(' ')[0])).toBe(`${who} entry 1`)
      expect(message(w.origin, head)).toBe(who === 'builder' ? `Merge the other side of the channel\n\n${TRAILER}` : 'Merge the other side of the channel')
      expect(g(w.origin, 'rev-list', '--count', BRANCH)).toBe('4')
      // Both entries are whole, in the clone and on origin.
      for (const [side, body] of [[who, 'From this side.'], [them, 'From the other side, at the same moment.']] as Array<[Who, string]>) {
        expect(R.parseLog(read(logOf(mine, side)), side).entries.map((e) => [e.n, e.inOrder, e.body])).toEqual([[1, true, body]])
        expect(R.parseLog(g(w.origin, 'show', `${BRANCH}:relay/from-${side}.md`), side).entries.map((e) => e.body)).toEqual([body])
      }
    }
  })
})

describe('wait', () => {
  /** A clock and a sleep that pass no real time. `then` holds what the other side does while the word sleeps, one step a sleep. */
  function fake(then: Array<() => void> = [], ahead = 0) {
    let t = Date.now() + ahead
    const slept: number[] = []
    const sleep = async (ms: number) => {
      slept.push(ms)
      t += ms
      then.shift()?.()
    }
    return { clock: { now: () => t, sleep }, slept }
  }
  const ALIVE = 'ALIVE: waiting for a Builder entry after BUILDER 0.'

  it('ends NEW at a new whole entry in order and WAITING when its seconds have passed', async () => {
    const w = world()
    R.say({ clone: w.builder, who: 'builder', text: 'One.' })
    const a = fake()
    const first = await R.waitForBuilder({ clone: w.pc, after: 0, aliveMinutes: 0, ...a.clock })
    expect([first.state, first.entries.map((e) => e.n), first.shown.map((e) => e.n), first.stops, first.open, first.faults, first.pull, a.slept]).toEqual(['NEW', [1], [1], [], null, [], null, []])
    // Nothing after 1: it reads every 60 seconds until 540 have passed, and no real time passes here.
    const b = fake()
    const second = await R.waitForBuilder({ clone: w.pc, after: 1, aliveMinutes: 0, ...b.clock })
    expect([second.state, second.entries, second.shown, b.slept]).toEqual(['WAITING', [], [], Array(9).fill(60000)])
    // The Builder writes while the word sleeps: the next reading ends it, with both entries and the STOP of the second.
    const c = fake([() => {}, () => [R.say({ clone: w.builder, who: 'builder', text: 'Two.' }), R.say({ clone: w.builder, who: 'builder', text: 'Three.\nSTOP' })]])
    const third = await R.waitForBuilder({ clone: w.pc, after: 1, aliveMinutes: 0, ...c.clock })
    expect([third.state, third.entries.map((e) => e.n), third.shown.map((e) => e.n), third.stops, c.slept]).toEqual(['NEW', [2, 3], [2, 3], [3], [60000, 60000]])
    // The seconds are kept to the end: 100 seconds read every 60 sleep 60 and then 40.
    const d = fake()
    expect((await R.waitForBuilder({ clone: w.pc, after: 3, seconds: 100, aliveMinutes: 0, ...d.clock })).state).toBe('WAITING')
    expect(d.slept).toEqual([60000, 40000])
    expect((await R.waitForBuilder({ clone: w.dir, after: 0, ...fake().clock })).state).toBe('FAIL')
  })

  it('does not act on a half written entry, and takes it at the next reading when it is whole', async () => {
    const w = world()
    byHand(w.builder, 'builder', `\n## BUILDER 1, ${TIME}\n\nHalf of it.\nSTOP\n`)
    const first = await R.waitForBuilder({ clone: w.pc, after: 0, seconds: 0, aliveMinutes: 0, ...fake().clock })
    expect([first.state, first.entries, first.shown, first.stops, first.open, first.faults]).toEqual(['WAITING', [], [], [], { n: 1, line: 3 }, []])
    const a = fake([() => byHand(w.builder, 'builder', 'The rest.\n\nEND OF ENTRY 1\n')])
    const second = await R.waitForBuilder({ clone: w.pc, after: 0, aliveMinutes: 0, ...a.clock })
    expect([second.state, second.entries.map((e) => [e.n, e.body]), second.stops, second.open, a.slept]).toEqual(['NEW', [[1, 'Half of it.\nSTOP\nThe rest.']], [1], null, [60000]])
  })

  it('obeys a STOP out of order at once when it comes while the word blocks, and names it at its end when it stood there before', async () => {
    const w = world()
    R.say({ clone: w.builder, who: 'builder', text: 'One.' })
    const a = fake([() => byHand(w.builder, 'builder', entry('builder', 5, 'Out of order.\nSTOP\nGO render'))])
    const first = await R.waitForBuilder({ clone: w.pc, after: 1, aliveMinutes: 0, ...a.clock })
    expect([first.state, first.entries, first.shown.map((e) => [e.n, e.inOrder]), first.stops, first.faults.map((f) => f.n), a.slept]).toEqual(['WAITING', [], [[5, false]], [5], [5], [60000]])
    // The same line again: the STOP stands there from the first reading, so the word waits its seconds and names it then.
    const b = fake()
    const second = await R.waitForBuilder({ clone: w.pc, after: 1, seconds: 120, aliveMinutes: 0, ...b.clock })
    expect([second.state, second.shown.map((e) => e.n), second.stops, b.slept]).toEqual(['WAITING', [5], [5], [60000, 60000]])
    // An entry in order after it ends the wait with both; after that entry the old STOP is named no more.
    R.say({ clone: w.builder, who: 'builder', text: 'Two.\nGO render' })
    const third = await R.waitForBuilder({ clone: w.pc, after: 1, aliveMinutes: 0, ...fake().clock })
    expect([third.state, third.entries.map((e) => e.n), third.shown.map((e) => e.n), third.stops]).toEqual(['NEW', [2], [5, 2], [5]])
    const fourth = await R.waitForBuilder({ clone: w.pc, after: 2, seconds: 0, aliveMinutes: 0, ...fake().clock })
    expect([fourth.state, fourth.shown, fourth.stops, fourth.faults]).toEqual(['WAITING', [], [], []])
    expect(R.stoppedFor(R.builderState(read(logOf(w.pc, 'builder'))), 'render')).toBeNull()
  })

  it('adds the alive entry when the last entry of the PC is old, once in each stretch, and a pull or a push that fails ends nothing', async () => {
    const w = world()
    // The PC's log was last changed a moment ago: in two minutes of waiting nothing is added.
    const first = await R.waitForBuilder({ clone: w.pc, after: 0, seconds: 120, ...fake().clock })
    expect([first.state, first.alive, read(logOf(w.pc, 'pc'))]).toEqual(['WAITING', null, `${R.HEADS.pc}\n`])
    // 31 minutes later by the clock that is handed in: one entry, although the word reads three times.
    const a = fake([], 31 * 60000)
    const second = await R.waitForBuilder({ clone: w.pc, after: 0, seconds: 120, ...a.clock })
    expect([second.state, second.alive?.n, second.alive?.pushed, a.slept]).toEqual(['WAITING', 1, true, [60000, 60000]])
    expect(R.readAfter({ clone: w.builder, who: 'pc', after: 0 }).entries.map((e) => [e.n, e.body])).toEqual([[1, ALIVE]])
    expect(g(w.origin, 'log', '-1', '--format=%an|%s', BRANCH)).toBe('render-pc|pc entry 1')
    // Switched off by 0, however old the entry is.
    const off = await R.waitForBuilder({ clone: w.pc, after: 0, seconds: 0, aliveMinutes: 0, ...fake([], 86400000).clock })
    expect(off.alive).toBeNull()
    // Origin cannot be reached: the pull is named once, the entry is committed and not pushed, and the wait goes to its end.
    g(w.pc, 'remote', 'set-url', 'origin', path.join(w.origin, 'not there'))
    const b = fake([], 2 * 3600000)
    const third = await R.waitForBuilder({ clone: w.pc, after: 0, seconds: 120, aliveMinutes: 45, ...b.clock })
    expect([third.state, third.alive?.n, third.alive?.pushed, b.slept]).toEqual(['WAITING', 2, false, [60000, 60000]])
    expect(third.pull).toMatch(/^[\x20-\x7e]+$/)
    // It goes up with the next push.
    g(w.pc, 'remote', 'set-url', 'origin', w.origin)
    expect(R.say({ clone: w.pc, who: 'pc', text: 'Back.' }).pushed).toBe(true)
    expect(R.readAfter({ clone: w.builder, who: 'pc', after: 1 }).entries.map((e) => e.body)).toEqual([ALIVE, 'Back.'])
  })
})

describe('line ends in a clone', () => {
  it('adds an entry that reads whole whatever core.autocrlf is, to a log with CR LF and to a log with no final line feed', () => {
    const w = world()
    R.say({ clone: w.builder, who: 'builder', text: 'One.' })
    // A clone as Git for Windows makes it when nothing is said: the logs stand in the folder with CR LF.
    const win = path.join(w.dir, 'windows clone')
    g(w.dir, 'clone', '--quiet', '-c', 'core.autocrlf=true', '--branch', BRANCH, w.origin, win)
    expect(read(logOf(win, 'pc'))).toBe(`${R.HEADS.pc}\r\n`)
    const p1 = R.say({ clone: win, who: 'pc', text: 'From a clone with CR LF.\r\nIts second line.' })
    expect([p1.n, p1.pushed]).toEqual([1, true])
    // In that folder every line of the log ends with CR LF, the added ones too; in the commit the log holds LF alone.
    expect(read(logOf(win, 'pc')).replace(/\r\n/g, '')).not.toMatch(/[\r\n]/)
    expect(g(win, 'status', '--porcelain')).toBe('')
    const seen = R.readAfter({ clone: w.builder, who: 'pc', after: 0 })
    expect(seen.entries.map((e) => [e.n, e.body])).toEqual([[1, 'From a clone with CR LF.\nIts second line.']])
    expect(read(logOf(w.builder, 'pc'))).not.toContain('\r')
    // The other way: an entry of the Builder reads whole in the clone with CR LF, with its control.
    R.say({ clone: w.builder, who: 'builder', text: 'Two.\nGO render' })
    expect(R.readAfter({ clone: win, who: 'builder', after: 1 }).entries.map((e) => [e.n, e.body, e.controls])).toEqual([[2, 'Two.\nGO render', [{ kind: 'go', step: 'render' }]]])
    // A log that holds CR LF in the commit itself and has no final line feed, as a hand may leave it: the next entry
    // begins on a line of its own, in the log's own line ends, and both entries read whole.
    R.readAfter({ clone: w.pc, who: 'pc', after: 0 })
    fs.writeFileSync(logOf(w.pc, 'pc'), read(logOf(w.pc, 'pc')).replace(/\n$/, '').replace(/\n/g, '\r\n'))
    byHand(w.pc, 'pc', '')
    const p2 = R.say({ clone: w.pc, who: 'pc', text: 'After a log with no final line feed.' })
    expect([p2.n, p2.pushed]).toEqual([2, true])
    const text = read(logOf(w.pc, 'pc'))
    expect(text).toContain('END OF ENTRY 1\r\n\r\n## PC 2, ')
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/)
    expect(R.parseLog(text, 'pc').entries.map((e) => [e.n, e.inOrder])).toEqual([[1, true], [2, true]])
    expect(R.parseLog(text, 'pc').faults).toEqual([])
  })
})

describe('the machine', () => {
  const LIB = path.join(REPO, 'tools', 'lib', 'relay.mjs')

  it('takes keepAwake from handoff-machine.mjs by import and carries no script of its own', () => {
    expect(R.keepAwake).toBe(machineAwake)
    expect(read(LIB)).toContain("import { keepAwake } from './handoff-machine.mjs'\nexport { keepAwake }\n")
    expect(read(LIB)).not.toMatch(/powershell|EncodedCommand|SetThreadExecutionState|caffeinate|base64/i)
    // The tool's own lines hold nothing outside ASCII and no colour code.
    expect(read(LIB)).toMatch(/^[\n\x20-\x7e]*$/)
  })

  it('starts no git line without the two variables that forbid a sign in', () => {
    // One place starts git, with the two variables in the environment it hands on, and nothing else is started there.
    const lib = read(LIB)
    expect(lib.match(/spawnSync\(/g)).toHaveLength(1)
    expect(lib).toContain("const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never', ...(as ? identEnv(as) : {}) }")
    expect(lib).toContain("spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout, env })")
    expect(lib.match(/.*child_process.*/g)).toEqual(["import { spawnSync } from 'node:child_process'"])
    expect(lib).not.toMatch(/shell\s*:\s*(true|['"`])/)
  })

  // Not on Windows, by the platform: git itself says what it was started with through hooks, which are shell scripts.
  it.skipIf(process.platform === 'win32')('hands the two variables to git on the lines of a word, as git itself hears them', () => {
    const w = world()
    const heard = path.join(w.dir, 'heard.txt')
    for (const name of ['reference-transaction', 'pre-commit', 'post-merge', 'pre-push']) {
      fs.writeFileSync(path.join(w.pc, '.git', 'hooks', name), `#!/bin/sh\necho "${name} $GIT_TERMINAL_PROMPT $GCM_INTERACTIVE" >> '${heard}'\n`)
      fs.chmodSync(path.join(w.pc, '.git', 'hooks', name), 0o755)
    }
    R.say({ clone: w.builder, who: 'builder', text: 'One.' })
    expect(R.say({ clone: w.pc, who: 'pc', text: 'One.' }).pushed).toBe(true)
    const lines = read(heard).trim().split('\n')
    expect(new Set(lines.map((l) => l.split(' ')[0]))).toEqual(new Set(['reference-transaction', 'pre-commit', 'post-merge', 'pre-push']))
    expect(lines.filter((l) => !l.endsWith(' 0 Never'))).toEqual([])
  })
})
