// The channel's tool, held to tools/relay/SPEC.md: the rules without files, then git against bare repositories in a
// temporary folder. No network, and no real waiting: the clock and the sleep of the waiting word are handed in.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import { afterAll, describe, expect, it, vi } from 'vitest'
import * as R from '../tools/lib/relay.mjs'

type Who = 'builder' | 'pc'
const TIME = '1:34 PM Mountain, December 2'
const SHA = '0123456789abcdef0123456789abcdef01234567'
const entry = (who: Who, n: number, body: string) => R.formatEntry({ who, n, time: TIME, body })
const logOf = (who: Who, ...parts: string[]) => `${R.HEADS[who]}\n${parts.join('')}`
const numbers = (list: { n: number }[]) => list.map((e) => e.n)

describe('the grammar of an entry', () => {
  it('reads whole entries with every name the page gives them', () => {
    const text = logOf('builder', entry('builder', 1, 'first\nsecond line'), entry('builder', 2, 'GO short-test'))
    const { entries, open, faults } = R.parseLog(text, 'builder')
    expect(open).toBeNull()
    expect(faults).toEqual([])
    expect(entries).toEqual([
      { who: 'builder', n: 1, time: TIME, head: `## BUILDER 1, ${TIME}`, body: 'first\nsecond line', line: 3, index: 0, inOrder: true, controls: [] },
      { who: 'builder', n: 2, time: TIME, head: `## BUILDER 2, ${TIME}`, body: 'GO short-test', line: 10, index: 1, inOrder: true, controls: [{ kind: 'go', step: 'short-test' }] },
    ])
    expect(R.parseLog(logOf('pc', entry('pc', 1, 'STOP')), 'pc').entries[0].controls).toEqual([])
  })

  it('does not act on a half written entry, and reads it whole at the next reading', () => {
    const half = logOf('builder', entry('builder', 1, 'first'), `\n## BUILDER 2, ${TIME}\n\nSTOP\nGO render\n`)
    const read = R.parseLog(half, 'builder')
    expect(numbers(read.entries)).toEqual([1])
    expect(read.open).toEqual({ n: 2, line: 9 })
    expect(read.faults).toEqual([])
    const state = R.builderState(half)
    expect([state.last, state.stop, state.go, state.open]).toEqual([1, null, {}, { n: 2, line: 9 }])
    expect(R.stoppedFor(state, 'render')).toBeNull()
    expect(R.nextNumber(half, 'builder')).toBe(2)

    const whole = R.builderState(`${half}\nEND OF ENTRY 2\n`)
    expect([whole.last, whole.open, whole.stop]).toEqual([2, null, { n: 2, index: 1 }])
    expect(R.stoppedFor(whole, 'render')).toEqual({ n: 2 })
  })

  it('names what is broken and never acts on it', () => {
    const twoHeads = logOf('builder', entry('builder', 1, 'first'), `\n## BUILDER 2, ${TIME}\n\nSTOP\n`, entry('builder', 2, 'again'))
    const a = R.parseLog(twoHeads, 'builder')
    expect(a.entries.map((e) => [e.n, e.inOrder, e.body])).toEqual([[1, true, 'first'], [2, true, 'again']])
    expect(a.open).toBeNull()
    expect(a.faults).toEqual([{ line: 9, n: 2, why: 'BUILDER 2 at line 9 is broken: the head at line 13 follows before its end line.' }])
    expect(R.builderState(twoHeads).stop).toBeNull()

    const b = R.parseLog(logOf('builder', 'END OF ENTRY 4\n', `## BUILDER 1, ${TIME}\nbody\nEND OF ENTRY 2\n`), 'builder')
    expect(b.entries).toEqual([])
    expect(b.open).toEqual({ n: 1, line: 3 })
    expect(b.faults.map((f) => [f.line, f.n])).toEqual([[2, 4], [5, 2]])
    expect(b.faults[0].why).toBe('The end line at line 2 is broken: END OF ENTRY 4 has no head.')
    expect(b.faults[1].why).toBe('The end line at line 5 is broken: END OF ENTRY 2 stands under the head of entry 1.')

    const other = R.parseLog(logOf('builder', entry('pc', 1, 'STOP'), entry('builder', 1, 'mine')), 'builder')
    expect(numbers(other.entries)).toEqual([1])
    expect(other.entries[0].body).toBe('mine')
    expect(other.faults).toEqual([{ line: 3, n: 1, why: 'The head at line 3 is broken: a PC head does not belong in this log.' }])
    expect(R.builderState(logOf('builder', entry('pc', 1, 'STOP'))).stop).toBeNull()
  })

  it('keeps the count through numbers out of order: a gap, a number twice, a lower number', () => {
    const gap = R.parseLog(logOf('pc', entry('pc', 1, 'a'), entry('pc', 3, 'b'), entry('pc', 2, 'c')), 'pc')
    expect(gap.entries.map((e) => [e.n, e.inOrder, e.index])).toEqual([[1, true, 0], [3, false, 1], [2, true, 2]])
    expect(gap.faults).toEqual([{ line: 9, n: 3, why: 'PC 3 at line 9 is out of order: the number after 1 is 2.' }])

    const twice = logOf('builder', entry('builder', 1, 'a'), entry('builder', 1, 'GO render'), entry('builder', 2, 'c'))
    const lower = logOf('builder', entry('builder', 1, 'a'), entry('builder', 2, 'b'), entry('builder', 1, 'TOOL COMMIT ' + SHA))
    for (const text of [twice, lower]) {
      const state = R.builderState(text)
      expect(numbers(state.entries)).toEqual([1, 2])
      expect([state.last, state.go, state.commits.tool]).toEqual([2, {}, null])
      expect(state.faults).toHaveLength(1)
      expect(state.faults[0].why).toContain('is out of order')
      expect(R.nextNumber(text, 'builder')).toBe(3)
    }
  })
})

describe('the control lines', () => {
  it('reads every control line, each whole on a line of its own after trimming', () => {
    const body = ['Do this.', 'STOP', '  GO short-test  ', `TOOL COMMIT ${SHA}`, `RENDER PIN ${SHA}`, `SEND TOOLS ${SHA}`, 'THE JOB IS DONE'].join('\n')
    expect(R.controlsOf(body)).toEqual([
      { kind: 'stop' },
      { kind: 'go', step: 'short-test' },
      { kind: 'commit', role: 'tool', sha: SHA },
      { kind: 'commit', role: 'render', sha: SHA },
      { kind: 'commit', role: 'send', sha: SHA },
      { kind: 'done' },
    ])
    expect(R.controlsOf(body.replace(/\n/g, '\r\n'))).toEqual(R.controlsOf(body))
    const state = R.builderState(logOf('builder', entry('builder', 1, body)))
    expect(state.commits).toEqual({ tool: { sha: SHA, n: 1 }, render: { sha: SHA, n: 1 }, send: { sha: SHA, n: 1 } })
    expect([state.done, state.stop, state.go]).toEqual([1, { n: 1, index: 0 }, { 'short-test': { n: 1, index: 0 } }])
    expect(state.faults).toEqual([])
  })

  it('takes no line that is almost a control, and names it', () => {
    const almost = ['RENDER PIN abc', `RENDER PIN ${SHA.toUpperCase()}`, `TOOL COMMIT ${SHA}0`, `SEND TOOLS  ${SHA}`, 'STOP now', 'STOP.', 'GO', 'GO Render', 'GO 4k', 'GO render now', 'THE JOB IS DONE.']
    const plain = ['stop', 'Stop', 'STOPPED the render', 'GOOD morning', 'Please STOP', `the RENDER PIN ${SHA}`, 'GOING on']
    expect(R.controlsOf([...almost, ...plain].join('\n'))).toEqual([])
    const read = R.parseLog(logOf('builder', entry('builder', 1, [...almost, ...plain].join('\n'))), 'builder')
    expect(read.entries[0].controls).toEqual([])
    expect(read.faults.map((f) => f.line)).toEqual(almost.map((_, i) => 5 + i))
    expect(read.faults[0]).toEqual({ line: 5, n: 1, why: 'Line 5 of BUILDER 1 is no control: "RENDER PIN abc" begins like one and is not one whole.' })
    const state = R.builderState(logOf('builder', entry('builder', 1, almost.join('\n'))))
    expect([state.stop, state.go, state.done, state.commits]).toEqual([null, {}, null, { tool: null, render: null, send: null }])
  })

  it('names the newest of each control, and only from entries in order', () => {
    const other = 'f'.repeat(40)
    const text = logOf('builder', entry('builder', 1, `RENDER PIN ${SHA}\nGO render`), entry('builder', 2, `RENDER PIN ${other}`), entry('builder', 5, `RENDER PIN ${SHA}\nGO send\nTHE JOB IS DONE`), entry('builder', 3, 'GO render'))
    const state = R.builderState(text)
    expect(state.commits.render).toEqual({ sha: other, n: 2 })
    expect(state.go).toEqual({ render: { n: 3, index: 3 } })
    expect([state.done, state.last]).toEqual([null, 3])
    expect(R.answered(state, 'constructor', 0)).toBeNull()
    expect(R.stoppedFor(state, 'constructor')).toBeNull()
  })
})

describe('a STOP is obeyed', () => {
  const b = (n: number, body: string) => entry('builder', n, body)

  it('in order, and it is lifted by a GO in a later entry in order, for that step alone', () => {
    const stopped = R.builderState(logOf('builder', b(1, 'GO render'), b(2, 'Wait.\nSTOP')))
    expect(stopped.stop).toEqual({ n: 2, index: 1 })
    expect([R.stoppedFor(stopped, 'render'), R.stoppedFor(stopped, 'send')]).toEqual([{ n: 2 }, { n: 2 }])
    expect(R.answered(stopped, 'render', 0)).toBeNull()

    const lifted = R.builderState(logOf('builder', b(1, 'GO render'), b(2, 'STOP'), b(3, 'GO render')))
    expect([R.stoppedFor(lifted, 'render'), R.stoppedFor(lifted, 'send')]).toEqual([null, { n: 2 }])
    expect([R.answered(lifted, 'render', 2), R.answered(lifted, 'render', 3), R.answered(lifted, 'send', 0)]).toEqual([3, null, null])

    const again = R.builderState(logOf('builder', b(1, 'STOP'), b(2, 'GO render'), b(3, 'STOP')))
    expect(R.stoppedFor(again, 'render')).toEqual({ n: 3 })
    expect(R.answered(again, 'render', 0)).toBeNull()
  })

  it('a GO in the entry that holds the STOP does not lift it and does not answer', () => {
    const same = R.builderState(logOf('builder', b(1, 'STOP\nGO render')))
    expect(R.stoppedFor(same, 'render')).toEqual({ n: 1 })
    expect(R.answered(same, 'render', 0)).toBeNull()
  })

  it('out of order too, and a GO out of order lifts nothing', () => {
    const state = R.builderState(logOf('builder', b(1, 'GO render'), b(7, 'STOP\nGO render'), b(9, 'GO render')))
    expect([state.last, state.stop]).toEqual([1, { n: 7, index: 1 }])
    expect(R.stoppedFor(state, 'render')).toEqual({ n: 7 })
    expect(state.faults).toHaveLength(2)
    const lifted = R.builderState(logOf('builder', b(1, 'a'), b(7, 'STOP'), b(2, 'GO render')))
    expect([R.stoppedFor(lifted, 'render'), R.answered(lifted, 'render', 1)]).toEqual([null, 2])
  })

  it('not in a half written entry and not in a broken one', () => {
    const half = R.builderState(logOf('builder', b(1, 'a'), `\n## BUILDER 2, ${TIME}\n\nSTOP\n`))
    expect([half.stop, R.stoppedFor(half, 'render')]).toEqual([null, null])
    const broken = R.builderState(logOf('builder', b(1, 'a'), `\n## BUILDER 2, ${TIME}\n\nSTOP\n`, b(2, 'b')))
    expect([broken.stop, broken.last]).toEqual([null, 2])
  })
})

describe('the text of an entry', () => {
  it('formatEntry: an empty line, the head, an empty line, the body, an empty line, the end line, a line feed', () => {
    expect(R.formatEntry({ who: 'builder', n: 3, time: TIME, body: '\n\n  \nfirst\r\n\r\nlast\n\n' })).toBe(`\n## BUILDER 3, ${TIME}\n\nfirst\n\nlast\n\nEND OF ENTRY 3\n`)
    expect(R.formatEntry({ who: 'pc', n: 12, time: TIME, body: 'one' })).toBe(`\n## PC 12, ${TIME}\n\none\n\nEND OF ENTRY 12\n`)
    const back = R.parseLog(logOf('pc', entry('pc', 1, '  kept as it is\n\n  and this')), 'pc').entries[0]
    expect([back.body, back.time]).toEqual(['  kept as it is\n\n  and this', TIME])
  })

  it('nextNumber is one more than the last whole entry in order', () => {
    expect(R.nextNumber(logOf('pc'), 'pc')).toBe(1)
    expect(R.nextNumber('', 'builder')).toBe(1)
    expect(R.nextNumber(logOf('pc', entry('pc', 1, 'a'), entry('pc', 2, 'b'), entry('pc', 9, 'c')), 'pc')).toBe(3)
  })

  it('refuses a body that is empty or holds a head or an end line', () => {
    expect(R.bodyProblem('')).toBe('The body is empty.')
    expect(R.bodyProblem(' \n\t\r\n')).toBe('The body is empty.')
    expect(R.bodyProblem('a\n## PC 4, now\nb')).toBe('Line 2 of the body reads as a head or an end of an entry: "## PC 4, now".')
    expect(R.bodyProblem('a\r\n## BUILDER 1  \r\n')).toContain('Line 2 of the body')
    expect(R.bodyProblem('a\nEND OF ENTRY 7')).toContain('Line 2 of the body')
    for (const fine of ['STOP', '### BUILDER 1', ' ## PC 1', '## PC 0', '## PC one', 'END OF ENTRY', 'the END OF ENTRY 2', '## BUILDER 1x']) expect(R.bodyProblem(fine)).toBeNull()
  })

  it('writes the time of a head in Mountain Time, in winter and in summer', () => {
    expect(R.mountainTime(new Date('2026-12-02T20:34:00Z'))).toBe('1:34 PM Mountain, December 2')
    expect(R.mountainTime(new Date('2026-07-04T18:05:00Z'))).toBe('12:05 PM Mountain, July 4')
    expect(R.mountainTime(new Date('2026-12-03T07:00:59Z'))).toBe('12:00 AM Mountain, December 3')
    expect(R.mountainTime()).toMatch(/^([1-9]|1[0-2]):[0-5][0-9] (AM|PM) Mountain, [A-Z][a-z]+ ([1-9]|[12][0-9]|3[01])$/)
  })

  it('fill puts every value, and throws when a placeholder is left or a value is missing', () => {
    const values = { REPO: 'https://example.invalid/r.git', RELAY_BRANCH: 'relay/4k', RENDER_BRANCH: 'render/4k', PARTS_BRANCH: 'parts/4k', TOOL_COMMIT: SHA }
    expect(R.PLACEHOLDERS).toEqual(['REPO', 'RELAY_BRANCH', 'RENDER_BRANCH', 'PARTS_BRANCH', 'TOOL_COMMIT'])
    expect(R.fill('a {{REPO}} b {{TOOL_COMMIT}} {{REPO}} { c }', values)).toBe(`a https://example.invalid/r.git b ${SHA} https://example.invalid/r.git { c }`)
    expect(() => R.fill('a {{OTHER}}', values)).toThrow('{{OTHER}} is left in the text')
    expect(() => R.fill('a {{ REPO }}', values)).toThrow('is left in the text')
    expect(() => R.fill('a', { ...values, PARTS_BRANCH: undefined })).toThrow('the value of PARTS_BRANCH is missing')
  })

  it('reads a CRLF log as the LF log, and a log whose last line has no line feed', () => {
    const text = logOf('builder', entry('builder', 1, `STOP\nRENDER PIN ${SHA}`), entry('builder', 3, 'x'), `\n## BUILDER 2, ${TIME}\n\nhalf`)
    expect(R.parseLog(text.replace(/\n/g, '\r\n'), 'builder')).toEqual(R.parseLog(text, 'builder'))
    expect(R.builderState(text.replace(/\n/g, '\r\n'))).toEqual(R.builderState(text))
    const cut = logOf('pc', entry('pc', 1, 'a')).replace(/\n$/, '')
    expect(numbers(R.parseLog(cut, 'pc').entries)).toEqual([1])
    expect(numbers(R.parseLog(cut.replace(/\n/g, '\r\n'), 'pc').entries)).toEqual([1])
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// With files and git: bare repositories in a temporary folder whose name holds a space.

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'relay test '))
const ENV0 = { ...process.env }
const BRANCH = 'relay/test'
const BUILDER = 'Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>'
const PC = 'render-pc <200545962+BrandonChurch93@users.noreply.github.com>'
const CO = 'Co-authored-by: Perplexity <noreply@perplexity.ai>'
afterAll(() => fs.rmSync(ROOT, { recursive: true, force: true }))
vi.setConfig({ testTimeout: 60000 })

/** A git line of the test itself, with the environment the test began with. */
const sh = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args], { cwd, encoding: 'utf8', env: ENV0 })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${r.stderr}`)
  return r.stdout.replace(/\r?\n$/, '')
}
const read = (...parts: string[]) => fs.readFileSync(path.join(...parts), 'utf8')

/** A small repository whose one commit holds the two texts as they stand in this checkout: the commit of the tool. */
const SOURCE = (() => {
  const dir = path.join(ROOT, 'source')
  fs.mkdirSync(path.join(dir, 'tools', 'relay'), { recursive: true })
  for (const name of ['README.md', 'KICKOFF.md']) fs.copyFileSync(path.join(REPO, 'tools', 'relay', name), path.join(dir, 'tools', 'relay', name))
  sh(dir, 'init', '--quiet')
  sh(dir, '-c', 'core.autocrlf=false', 'add', '--', 'tools')
  sh(dir, 'commit', '--quiet', '-m', 'the texts')
  return { dir, sha: sh(dir, 'rev-parse', 'HEAD') }
})()

let made = 0
/** A bare origin, the Builder's clone made by init with its push, and the PC's clone as the kickoff makes it. */
function channel(pcClone: string[] = ['-c', 'core.autocrlf=false']) {
  const base = path.join(ROOT, `channel ${++made}`)
  const origin = path.join(base, 'origin.git')
  fs.mkdirSync(base)
  sh(base, 'init', '--quiet', '--bare', origin)
  const init = R.makeChannel({ repoDir: SOURCE.dir, tool: SOURCE.sha, repo: origin, branch: BRANCH, renderBranch: 'render/4k', partsBranch: 'parts/4k', dir: path.join(base, 'builder'), push: true })
  if (!init.ok) throw new Error(String(init.error))
  const pc = path.join(base, 'pc')
  sh(base, 'clone', '--quiet', ...pcClone, '--branch', BRANCH, '--single-branch', origin, pc)
  return { base, origin, builder: path.join(base, 'builder'), pc, init }
}
const textFile = (base: string, name: string, text: string | Buffer) => {
  const file = path.join(base, name)
  fs.writeFileSync(file, text)
  return file
}

describe('init', () => {
  it('makes one commit on the orphan branch: the five files and no other', () => {
    const c = channel()
    expect(c.init).toEqual({ ok: true, branch: BRANCH, sha: sh(c.builder, 'rev-parse', 'HEAD'), dir: c.builder, pushed: true, error: null })
    expect(sh(c.builder, 'ls-tree', '-r', '--name-only', 'HEAD').split('\n')).toEqual(['relay/KICKOFF.md', 'relay/README.md', 'relay/from-builder.md', 'relay/from-pc.md', 'vercel.json'])
    expect(sh(c.builder, 'rev-list', '--count', 'HEAD')).toBe('1')
    expect(sh(c.builder, 'rev-list', '--max-parents=0', 'HEAD')).toBe(c.init.sha)
    expect(R.branchOf(c.builder)).toBe(BRANCH)
    expect(sh(c.builder, 'remote', 'get-url', 'origin')).toBe(c.origin)
    expect(sh(c.origin, 'rev-parse', `refs/heads/${BRANCH}`)).toBe(c.init.sha)
    expect(sh(c.builder, 'status', '--porcelain')).toBe('')
    const show = (file: string) => spawnSync('git', ['show', `HEAD:${file}`], { cwd: c.builder, env: ENV0 }).stdout
    expect(show('vercel.json').equals(Buffer.from('{"git":{"deploymentEnabled":false}}\n'))).toBe(true)
    expect(show('relay/from-builder.md').toString()).toBe('# From the Builder to Claude Code on the render PC\n')
    expect(show('relay/from-pc.md').toString()).toBe('# From Claude Code on the render PC to the Builder\n')
    expect(sh(c.builder, 'log', '-1', '--format=%an <%ae>|%cn <%ce>')).toBe(`${BUILDER}|${BUILDER}`)
    expect(sh(c.builder, 'log', '-1', '--format=%B').trimEnd().split('\n').at(-1)).toBe(CO)
  })

  it('fills the two texts from the commit of the tool and leaves no placeholder', () => {
    const c = channel()
    const values = { REPO: c.origin, RELAY_BRANCH: BRANCH, RENDER_BRANCH: 'render/4k', PARTS_BRANCH: 'parts/4k', TOOL_COMMIT: SOURCE.sha }
    for (const name of ['README.md', 'KICKOFF.md']) {
      const laid = read(c.builder, 'relay', name)
      expect(laid).toBe(R.fill(read(REPO, 'tools', 'relay', name), values))
      expect(laid).not.toMatch(/\{\{|\}\}/)
      expect(laid).not.toContain('\r')
    }
    const kickoff = read(c.builder, 'relay', 'KICKOFF.md')
    expect(kickoff).toContain(`THE REPOSITORY: ${c.origin}\n`)
    expect(kickoff).toContain('THE BRANCHES: the channel `relay/test`, the render `render/4k`, the parts of the finished films `parts/4k`.')
    expect(kickoff).toContain(`THE COMMIT OF THE CHANNEL'S TOOL: ${SOURCE.sha}\n`)
    expect(read(c.pc, 'relay', 'KICKOFF.md')).toBe(kickoff)
  })

  it('refuses a branch that is on origin already, a folder that is not empty, and a commit it cannot read', () => {
    const c = channel()
    const ask = (more: object) => R.makeChannel({ repoDir: SOURCE.dir, tool: SOURCE.sha, repo: c.origin, branch: BRANCH, renderBranch: 'render/4k', partsBranch: 'parts/4k', dir: path.join(c.base, 'second'), push: true, ...more })
    const taken = ask({})
    expect([taken.ok, taken.pushed, taken.error]).toEqual([false, false, 'The branch relay/test is on origin already.'])
    expect(fs.existsSync(path.join(c.base, 'second'))).toBe(false)

    const full = path.join(c.base, 'full')
    fs.mkdirSync(full)
    fs.writeFileSync(path.join(full, 'note.txt'), 'mine')
    const refused = ask({ dir: full, branch: 'relay/other' })
    expect([refused.ok, refused.error]).toEqual([false, `The folder ${full} is there already and is not empty.`])
    expect(fs.readdirSync(full)).toEqual(['note.txt'])

    const unknown = ask({ tool: 'f'.repeat(40), branch: 'relay/other' })
    expect(unknown.ok).toBe(false)
    expect(unknown.error).toContain(`tools/relay/README.md cannot be read from the commit ${'f'.repeat(40)}`)
    expect(ask({ tool: 'abc', branch: 'relay/other' }).error).toBe('The tool commit is not named by its 40 characters.')
    expect(ask({ branch: 'no..good' }).error).toBe('no..good cannot be the name of a branch.')
    expect(fs.existsSync(path.join(c.base, 'second'))).toBe(false)
    expect(sh(c.origin, 'for-each-ref', '--format=%(refname)')).toBe(`refs/heads/${BRANCH}`)
  })

  it('takes an empty folder, and without --push leaves origin as it is', () => {
    const c = channel()
    const dir = path.join(c.base, 'empty one')
    fs.mkdirSync(dir)
    const quiet = R.makeChannel({ repoDir: SOURCE.dir, tool: SOURCE.sha, repo: c.origin, branch: 'relay/quiet', renderBranch: 'r', partsBranch: 'p', dir })
    expect([quiet.ok, quiet.pushed, quiet.error]).toEqual([true, false, null])
    expect(sh(dir, 'rev-parse', 'HEAD')).toBe(quiet.sha)
    expect(sh(c.origin, 'for-each-ref', '--format=%(refname)')).toBe(`refs/heads/${BRANCH}`)
  })

  it('says FAIL when its push fails', () => {
    const base = path.join(ROOT, `channel ${++made}`)
    fs.mkdirSync(base)
    sh(base, 'init', '--quiet', '--bare', path.join(base, 'origin.git'))
    fs.writeFileSync(path.join(base, 'origin.git', 'hooks', 'pre-receive'), '#!/bin/sh\necho "no push here" >&2\nexit 1\n', { mode: 0o755 })
    const failed = R.makeChannel({ repoDir: SOURCE.dir, tool: SOURCE.sha, repo: path.join(base, 'origin.git'), branch: BRANCH, renderBranch: 'r', partsBranch: 'p', dir: path.join(base, 'builder'), push: true })
    expect([failed.ok, failed.pushed]).toEqual([false, false])
    expect(failed.error).toContain('The push of relay/test failed:')
    expect(failed.sha).toMatch(/^[0-9a-f]{40}$/)
  })
})

describe('say and read between two clones of one bare origin', () => {
  it('carries an entry with a file from the Builder to the PC and an answer back', () => {
    const c = channel()
    const report = textFile(c.base, 'report one.txt', 'the report\n')
    const said = R.say({ clone: c.builder, who: 'builder', text: `Read this.\nRENDER PIN ${SHA}\n`, files: [report], now: new Date('2026-12-02T20:34:00Z') })
    expect(said).toEqual({ n: 1, head: sh(c.builder, 'rev-parse', 'HEAD'), pushed: true, tries: 1, error: null })
    expect(sh(c.origin, 'rev-parse', `refs/heads/${BRANCH}`)).toBe(said.head)
    expect(read(c.builder, 'relay', 'from-builder.md')).toBe(`${R.HEADS.builder}\n\n## BUILDER 1, 1:34 PM Mountain, December 2\n\nRead this.\nRENDER PIN ${SHA}\n\nEND OF ENTRY 1\n`)
    expect(sh(c.builder, 'log', '-1', '--format=%an <%ae>|%cn <%ce>|%s')).toBe(`${BUILDER}|${BUILDER}|BUILDER entry 1`)
    expect(sh(c.builder, 'log', '-1', '--format=%B').trimEnd().split('\n').at(-1)).toBe(CO)

    const got = R.readAfter({ clone: c.pc, who: 'builder', after: 0 })
    expect([got.pulled, got.error, got.open, got.faults]).toEqual([true, null, null, []])
    expect(got.entries.map((e) => [e.n, e.body, e.controls])).toEqual([[1, `Read this.\nRENDER PIN ${SHA}`, [{ kind: 'commit', role: 'render', sha: SHA }]]])
    expect(read(c.pc, 'relay', 'files', 'report one.txt')).toBe('the report\n')
    expect(R.readAfter({ clone: c.pc, who: 'builder', after: 1 }).entries).toEqual([])

    const answer = R.say({ clone: c.pc, who: 'pc', text: 'PASS: the pin is checked.' })
    expect([answer.n, answer.pushed, answer.tries, answer.error]).toEqual([1, true, 1, null])
    expect(sh(c.pc, 'log', '-1', '--format=%an <%ae>|%cn <%ce>|%B').trimEnd()).toBe(`${PC}|${PC}|PC entry 1`)
    const back = R.readAfter({ clone: c.builder, who: 'pc', after: 0 })
    expect(back.entries.map((e) => [e.who, e.n, e.body])).toEqual([['pc', 1, 'PASS: the pin is checked.']])
    expect(sh(c.builder, 'rev-list', '--merges', '--count', 'HEAD')).toBe('0')
    expect(sh(c.builder, 'ls-tree', '-r', '--name-only', 'HEAD').split('\n')).toContain('relay/files/report one.txt')
  })

  it('numbers the entries of each side by its own log', () => {
    const c = channel()
    for (const n of [1, 2, 3]) expect(R.say({ clone: c.pc, who: 'pc', text: `entry ${n}` }).n).toBe(n)
    expect(R.say({ clone: c.builder, who: 'builder', text: 'first' }).n).toBe(1)
    expect(numbers(R.readAfter({ clone: c.builder, who: 'pc', after: 1 }).entries)).toEqual([2, 3])
    expect(numbers(R.readAfter({ clone: c.pc, who: 'builder', after: 0 }).entries)).toEqual([1])
  })
})

// Two sides at the same moment. A hook of the test stands in for the other side: it blocks a push, or lets the
// other clone push its waiting commit just before this clone's push is sent, so that origin refuses it.
const slash = (p: string) => p.replace(/\\/g, '/')
const hookOf = (clone: string) => path.join(clone, '.git', 'hooks', 'pre-push')
const blockPush = (clone: string) => fs.writeFileSync(hookOf(clone), '#!/bin/sh\necho "the test blocks this push" >&2\nexit 1\n', { mode: 0o755 })
const freePush = (clone: string) => fs.rmSync(hookOf(clone), { force: true })
const raceOnce = (clone: string, other: string) => {
  const mark = slash(path.join(clone, '.git', 'raced'))
  const lines = ['#!/bin/sh', 'unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_PREFIX', `if [ ! -f "${mark}" ]; then`, `  : > "${mark}"`, `  git -C "${slash(other)}" push --quiet origin HEAD:${BRANCH} || exit 1`, 'fi', 'exit 0', '']
  fs.writeFileSync(hookOf(clone), lines.join('\n'), { mode: 0o755 })
}

/** Runs a piece of a test with other variables in the environment, and puts the old ones back. */
function withEnv<T>(change: Record<string, string | undefined>, run: () => T): T {
  const old: Record<string, string | undefined> = {}
  for (const [name, value] of Object.entries(change)) {
    old[name] = process.env[name]
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  try {
    return run()
  } finally {
    for (const [name, value] of Object.entries(old)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

/** The side `late` says its entry while the other side pushes one at the same moment. */
function sameMoment(late: Who) {
  const early: Who = late === 'pc' ? 'builder' : 'pc'
  const c = channel()
  blockPush(c[early])
  const waiting = R.say({ clone: c[early], who: early, text: `the entry of the ${early} side`, tries: 1 })
  freePush(c[early])
  raceOnce(c[late], c[early])
  const said = R.say({ clone: c[late], who: late, text: `the entry of the ${late} side` })
  const parents = sh(c[late], 'rev-list', '--parents', '-1', 'HEAD').split(' ')
  const fresh = path.join(c.base, 'fresh')
  sh(c.base, 'clone', '--quiet', '--branch', BRANCH, c.origin, fresh)
  return { c, early, waiting, said, parents, fresh, merge: sh(c[late], 'log', '-1', '--format=%an <%ae>|%cn <%ce>|%B').trimEnd() }
}

describe('both sides push at the same moment', () => {
  const held = (late: Who) => {
    const r = sameMoment(late)
    // The early side's push was blocked: its commit is made all the same and stays as it is.
    expect([r.waiting.n, r.waiting.pushed, r.waiting.tries]).toEqual([1, false, 1])
    expect(r.waiting.error).toContain('the test blocks this push')
    // The late side's first push is refused, it pulls as a merge and pushes again.
    expect([r.said.n, r.said.pushed, r.said.tries, r.said.error]).toEqual([1, true, 2, null])
    expect(sh(r.c.origin, 'rev-parse', `refs/heads/${BRANCH}`)).toBe(r.said.head)
    expect(r.parents).toHaveLength(3)
    expect(r.parents[0]).toBe(r.said.head)
    expect(r.parents[2]).toBe(r.waiting.head)
    expect(sh(r.fresh, 'log', '-1', '--format=%s', r.parents[1])).toBe(`${late === 'pc' ? 'PC' : 'BUILDER'} entry 1`)
    // No rewritten commit: the four commits are the channel's first, one of each side, and the merge.
    expect(sh(r.fresh, 'rev-list', '--count', 'HEAD')).toBe('4')
    expect(sh(r.fresh, 'rev-list', '--merges', '--count', 'HEAD')).toBe('1')
    // Both entries are whole afterwards.
    for (const who of ['builder', 'pc'] as Who[]) {
      const log = R.parseLog(read(r.fresh, 'relay', who === 'builder' ? 'from-builder.md' : 'from-pc.md'), who)
      expect([log.entries.map((e) => [e.n, e.inOrder, e.body]), log.open, log.faults]).toEqual([[[1, true, `the entry of the ${who} side`]], null, []])
    }
    return r
  }
  const pcMerge = `${PC}|${PC}|Merge the other side of the channel`
  const builderMerge = `${BUILDER}|${BUILDER}|Merge the other side of the channel\n\n${CO}`

  it('the refused push of the PC is pulled as a merge by render-pc and pushed again', () => {
    expect(held('pc').merge).toBe(pcMerge)
  })

  it('the refused push of the Builder is pulled as a merge that ends with the co-author line', () => {
    expect(held('builder').merge).toBe(builderMerge)
  })

  it('the same on a machine whose git knows no name', () => {
    const empty = textFile(ROOT, 'empty gitconfig', '')
    const none = { GIT_CONFIG_GLOBAL: empty, GIT_CONFIG_SYSTEM: empty, GIT_AUTHOR_NAME: undefined, GIT_AUTHOR_EMAIL: undefined, GIT_COMMITTER_NAME: undefined, GIT_COMMITTER_EMAIL: undefined, EMAIL: undefined }
    expect(withEnv(none, () => held('pc')).merge).toBe(pcMerge)
    expect(withEnv(none, () => held('builder')).merge).toBe(builderMerge)
  })

  it('the same when the environment names somebody else as author and committer', () => {
    const other = { GIT_AUTHOR_NAME: 'Somebody Else', GIT_AUTHOR_EMAIL: 'else@example.invalid', GIT_COMMITTER_NAME: 'Somebody Else', GIT_COMMITTER_EMAIL: 'else@example.invalid' }
    const pc = withEnv(other, () => held('pc'))
    expect(pc.merge).toBe(pcMerge)
    expect(sh(pc.fresh, 'log', '--format=%an|%cn', 'HEAD').split('\n').sort()).toEqual(['Brandon Church|Brandon Church', 'Brandon Church|Brandon Church', 'render-pc|render-pc', 'render-pc|render-pc'])
    expect(withEnv(other, () => held('builder')).merge).toBe(builderMerge)
  })
})

describe('the files of an entry and what say refuses', () => {
  /** What a clone holds: its head, its state and both logs. Nothing was added when it is the same afterwards. */
  const stateOf = (clone: string) => [sh(clone, 'rev-parse', 'HEAD'), sh(clone, 'status', '--porcelain'), read(clone, 'relay', 'from-builder.md'), read(clone, 'relay', 'from-pc.md')]
  const refused = { n: 0, head: null, pushed: false, tries: 0 }

  it('takes a file of 2,000,000 bytes and refuses one byte more, a file that is not there, and a body it cannot take', () => {
    const c = channel()
    const before = stateOf(c.pc)
    const big = textFile(c.base, 'big.bin', Buffer.alloc(R.MAX_FILE_BYTES + 1, 7))
    expect(R.say({ clone: c.pc, who: 'pc', text: 'with a file', files: [big] })).toEqual({ ...refused, error: 'The file big.bin has 2000001 bytes, more than the 2000000 a file may have.' })
    const missing = path.join(c.base, 'not there.txt')
    expect(R.say({ clone: c.pc, who: 'pc', text: 'with a file', files: [missing] })).toEqual({ ...refused, error: `The file ${missing} is not there.` })
    expect(R.say({ clone: c.pc, who: 'pc', text: 'with a folder', files: [c.base] }).error).toBe(`The file ${c.base} is not there.`)
    expect(R.say({ clone: c.pc, who: 'pc', text: ' \n' })).toEqual({ ...refused, error: 'The body is empty.' })
    expect(R.say({ clone: c.pc, who: 'pc', text: 'a\nEND OF ENTRY 1\n' }).error).toContain('reads as a head or an end of an entry')
    expect(R.say({ clone: c.pc, who: 'pc', text: `a\n## PC 1, ${TIME}` }).n).toBe(0)
    expect(stateOf(c.pc)).toEqual(before)
    expect(fs.existsSync(path.join(c.pc, 'relay', 'files'))).toBe(false)

    const full = textFile(c.base, 'full.bin', Buffer.alloc(R.MAX_FILE_BYTES, 7))
    const said = R.say({ clone: c.pc, who: 'pc', text: 'with a file', files: [full] })
    expect([said.n, said.pushed, said.error]).toEqual([1, true, null])
    R.pull(c.builder, 'builder')
    expect(fs.statSync(path.join(c.builder, 'relay', 'files', 'full.bin')).size).toBe(2000000)
  })

  it('refuses a name that is there already with other bytes, and takes it with the same bytes', () => {
    const c = channel()
    const first = textFile(c.base, 'sheet.jpg', Buffer.from([0xff, 0xd8, 0x0d, 0x0a, 0x00, 0x0a]))
    expect(R.say({ clone: c.pc, who: 'pc', text: 'a sheet', files: [first] }).pushed).toBe(true)
    fs.mkdirSync(path.join(c.base, 'other'))
    const otherBytes = textFile(path.join(c.base, 'other'), 'sheet.jpg', Buffer.from([0xff, 0xd8, 0x01]))
    R.pull(c.builder, 'builder')
    const before = stateOf(c.builder)
    const no = R.say({ clone: c.builder, who: 'builder', text: 'my sheet', files: [otherBytes] })
    expect(no).toEqual({ ...refused, error: 'A file named sheet.jpg is in relay/files already with other bytes.' })
    expect(stateOf(c.builder)).toEqual(before)
    expect(R.say({ clone: c.pc, who: 'pc', text: 'two of one name', files: [first, otherBytes] }).error).toBe('A file named sheet.jpg is in relay/files already with other bytes.')
    const same = R.say({ clone: c.builder, who: 'builder', text: 'the same sheet', files: [first] })
    expect([same.n, same.pushed]).toEqual([1, true])
    expect(fs.readFileSync(path.join(c.builder, 'relay', 'files', 'sheet.jpg')).equals(fs.readFileSync(first))).toBe(true)
    expect(spawnSync('git', ['show', 'HEAD:relay/files/sheet.jpg'], { cwd: c.builder, env: ENV0 }).stdout.equals(fs.readFileSync(first))).toBe(true)
  })
})
