// @vitest-environment node
// The channel's tool held against its page, tools/relay/SPEC.md, by the page's own words: the grammar and the
// exported names first, then every command line between two clones of one bare origin on which git knows no name.
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import * as Relay from '../tools/lib/relay.mjs'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const R: any = Relay
const TOOL = path.resolve('tools', 'relay.mjs')
const BRANCH = 'relay/test'
const A = 'a'.repeat(40)
const B = 'b'.repeat(40)
const C = 'c'.repeat(40)
const WHEN = '1:34 PM Mountain, December 2'
const BRANDON = 'Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>'
const TRAILER = 'Co-authored-by: Perplexity <noreply@perplexity.ai>'
const entry = (who: 'BUILDER' | 'PC', n: number, body: string, time = WHEN) => `\n## ${who} ${n}, ${time}\n\n${body}\n\nEND OF ENTRY ${n}\n`
const logOf = (...parts: string[]) => `${R.HEADS.builder}\n${parts.join('')}`
const SENTENCE = /^[A-Z][\x20-\x7e]+\.$/
const numbers = (text: string, who = 'builder') => R.parseLog(text, who).entries.map((e: { n: number, inOrder: boolean }) => [e.n, e.inOrder])

describe('the channel held against its page: the grammar and the names', () => {
  it('names what the page names', () => {
    expect(R.HEADS).toEqual({ builder: '# From the Builder to Claude Code on the render PC', pc: '# From Claude Code on the render PC to the Builder' })
    expect(R.VERCEL_JSON).toBe('{"git":{"deploymentEnabled":false}}\n')
    expect(R.MAX_FILE_BYTES).toBe(2000000)
    expect(R.PLACEHOLDERS).toEqual(['REPO', 'RELAY_BRANCH', 'RENDER_BRANCH', 'PARTS_BRANCH', 'TOOL_COMMIT'])
    for (const name of ['parseLog', 'controlsOf', 'builderState', 'stoppedFor', 'answered', 'mountainTime', 'formatEntry', 'nextNumber', 'bodyProblem', 'fill', 'git', 'branchOf', 'pull', 'say', 'readAfter', 'lastEntry', 'waitForBuilder', 'keepAwake', 'makeChannel']) expect(typeof R[name], name).toBe('function')
  })

  it('reads whole entries and leaves a half written one alone', () => {
    const text = logOf(entry('BUILDER', 1, 'first'), entry('BUILDER', 2, 'second\nSTOP'), '\n## BUILDER 3, 2:00 PM Mountain, December 2\n\nSTOP\nTHE JOB IS DONE\n')
    const p = R.parseLog(text, 'builder')
    expect(numbers(text)).toEqual([[1, true], [2, true]])
    expect(p.entries[0]).toMatchObject({ who: 'builder', n: 1, head: `## BUILDER 1, ${WHEN}`, line: 3, index: 0, inOrder: true })
    expect(p.entries[1]).toMatchObject({ n: 2, line: 9, index: 1 })
    expect(String(p.entries[0].time)).toContain(WHEN)
    expect(p.entries.map((e: { body: string, end: number, lines: string[] }) => [e.body, e.end, e.lines])).toEqual([['first', 7, [`## BUILDER 1, ${WHEN}`, '', 'first', '', 'END OF ENTRY 1']], ['second\nSTOP', 14, [`## BUILDER 2, ${WHEN}`, '', 'second', 'STOP', '', 'END OF ENTRY 2']]])
    expect(R.parseLog(logOf(`\n## BUILDER 1\n\n\n  kept as it is  \n\n  and this\n\n\nEND OF ENTRY 1\n`), 'builder').entries[0]).toMatchObject({ body: '  kept as it is\n\n  and this', time: '', head: '## BUILDER 1' })
    expect(p.entries[0].controls).toEqual([])
    expect(p.entries[1].controls).toMatchObject([{ kind: 'stop' }])
    expect(p.open).toMatchObject({ n: 3, line: 16 })
    expect(p.faults).toEqual([])
    const s = R.builderState(text)
    expect(s.last).toBe(2)
    expect(s.done).toBeNull()
    expect(s.stop).toMatchObject({ n: 2, index: 1 })
    expect(s.open).toMatchObject({ n: 3 })
    expect(R.stoppedFor(s, 'render')).toMatchObject({ n: 2 })
    expect(R.nextNumber(text, 'builder')).toBe(3)
    expect(R.nextNumber(`${R.HEADS.pc}\n`, 'pc')).toBe(1)
    expect(R.parseLog(`${R.HEADS.pc}\n${entry('PC', 1, 'said')}`, 'pc').entries[0]).toMatchObject({ who: 'pc', n: 1, controls: [] })
  })

  it('does not act on numbers out of order, and the count goes on', () => {
    const gap = logOf(entry('BUILDER', 1, 'a'), entry('BUILDER', 3, `STOP\nRENDER PIN ${A}\nTHE JOB IS DONE`), entry('BUILDER', 2, `SEND TOOLS ${B}`))
    expect(numbers(gap)).toEqual([[1, true], [3, false], [2, true]])
    expect(R.parseLog(gap, 'builder').faults.map((f: { n: number }) => f.n)).toEqual([3])
    expect(R.parseLog(gap, 'builder').faults[0].why).toMatch(SENTENCE)
    expect(R.parseLog(gap, 'builder').faults[0].line).toBe(9)
    const s = R.builderState(gap)
    expect(s.last).toBe(2)
    expect(s.entries.map((e: { n: number }) => e.n)).toEqual([1, 2])
    expect(s.commits).toMatchObject({ tool: null, render: null, send: { sha: B, n: 2 } })
    expect(s.done).toBeNull()
    expect(s.stop).toMatchObject({ n: 3, index: 1 })
    expect(R.nextNumber(gap, 'builder')).toBe(3)
    expect(numbers(logOf(entry('BUILDER', 1, 'a'), entry('BUILDER', 1, 'b')))).toEqual([[1, true], [1, false]])
    expect(numbers(logOf(entry('BUILDER', 1, 'a'), entry('BUILDER', 2, 'b'), entry('BUILDER', 1, 'c'), entry('BUILDER', 3, 'd')))).toEqual([[1, true], [2, true], [1, false], [3, true]])
    expect(numbers(logOf(entry('BUILDER', 2, 'a')))).toEqual([[2, false]])
    expect(R.builderState(logOf(entry('BUILDER', 2, 'a'))).last).toBe(0)
    expect(R.nextNumber(logOf(entry('BUILDER', 2, 'a')), 'builder')).toBe(1)
  })

  it('names a broken entry and never acts on it', () => {
    const twoHeads = logOf(entry('BUILDER', 1, 'a'), `\n## BUILDER 2, ${WHEN}\n\nSTOP\n`, entry('BUILDER', 2, 'b'))
    expect(numbers(twoHeads)).toEqual([[1, true], [2, true]])
    expect(R.parseLog(twoHeads, 'builder').faults.map((f: { n: number, line: number }) => [f.n, f.line])).toEqual([[2, 9]])
    expect(R.parseLog(twoHeads, 'builder').open).toBeNull()
    expect(R.builderState(twoHeads).stop).toBeNull()
    const strayEnd = logOf(entry('BUILDER', 1, 'a'), '\nEND OF ENTRY 5\n')
    expect(numbers(strayEnd)).toEqual([[1, true]])
    expect(R.parseLog(strayEnd, 'builder').faults).toHaveLength(1)
    const otherEnd = logOf(`\n## BUILDER 1, ${WHEN}\n\nSTOP\n\nEND OF ENTRY 2\n`)
    expect(numbers(otherEnd)).toEqual([])
    expect(R.parseLog(otherEnd, 'builder').faults.length).toBeGreaterThan(0)
    expect(R.builderState(otherEnd).stop).toBeNull()
    const otherSide = logOf(entry('PC', 1, 'STOP'), entry('BUILDER', 1, 'a'))
    expect(numbers(otherSide)).toEqual([[1, true]])
    expect(R.parseLog(otherSide, 'builder').entries[0].body).toBe('a')
    for (const broken of [twoHeads, strayEnd, otherEnd, otherSide]) for (const f of R.parseLog(broken, 'builder').faults) expect(f.why, f.why).toMatch(SENTENCE)
    expect(R.parseLog(otherSide, 'builder').faults.length).toBeGreaterThan(0)
    expect(R.builderState(otherSide).stop).toBeNull()
  })

  it('knows every control line, and no line that is almost one', () => {
    const body = ['Words before.', 'STOP', '  GO render-2  ', `TOOL COMMIT ${A}`, `RENDER PIN ${B}`, `SEND TOOLS ${C}`, 'THE JOB IS DONE', 'Words after.'].join('\n')
    expect(R.controlsOf(body)).toMatchObject([{ kind: 'stop' }, { kind: 'go', step: 'render-2' }, { kind: 'commit', role: 'tool', sha: A }, { kind: 'commit', role: 'render', sha: B }, { kind: 'commit', role: 'send', sha: C }, { kind: 'done' }])
    const almost = ['STOP now', 'stop', 'Please STOP', 'GO', 'GO Render', 'GO 2fast', 'GO a b', `RENDER PIN ${A.slice(1)}`, `RENDER PIN ${A.toUpperCase()}`, `RENDER PIN ${A}0`, 'RENDER PIN abc', `TOOL  COMMIT ${A}`, `SEND TOOLS: ${A}`, 'THE JOB IS DONE.', '- STOP', '`STOP`']
    for (const line of almost) expect(R.controlsOf(line), line).toEqual([])
    const p = R.parseLog(logOf(entry('BUILDER', 1, `RENDER PIN abc\nRENDER PIN ${A}`)), 'builder')
    expect(numbers(logOf(entry('BUILDER', 1, `RENDER PIN abc\nRENDER PIN ${A}`)))).toEqual([[1, true]])
    expect(p.entries[0].controls).toMatchObject([{ kind: 'commit', role: 'render', sha: A }])
    expect(p.faults).toHaveLength(1)
    expect(p.faults[0].line).toBe(5)
    const s = R.builderState(logOf(entry('BUILDER', 1, `TOOL COMMIT ${A}`), entry('BUILDER', 2, `TOOL COMMIT ${B}\nRENDER PIN ${C}\nGO render\nGO send`), entry('BUILDER', 3, 'GO render\nTHE JOB IS DONE')))
    expect(s.commits).toMatchObject({ tool: { sha: B, n: 2 }, render: { sha: C, n: 2 }, send: null })
    expect(s.go).toMatchObject({ render: { n: 3, index: 2 }, send: { n: 2, index: 1 } })
    expect(s.done).toBe(3)
    expect(s.stop).toBeNull()
    expect(s.last).toBe(3)
  })

  it('obeys a STOP, in order and out of order, and lifts it by a later GO for its step alone', () => {
    const state = (...parts: string[]) => R.builderState(logOf(...parts))
    expect(R.stoppedFor(state(entry('BUILDER', 1, 'a')), 'render')).toBeNull()
    expect(R.stoppedFor(state(entry('BUILDER', 1, 'STOP')), 'render')).toMatchObject({ n: 1 })
    const lifted = state(entry('BUILDER', 1, 'STOP'), entry('BUILDER', 2, 'GO render'))
    expect(R.stoppedFor(lifted, 'render')).toBeNull()
    expect(R.stoppedFor(lifted, 'send')).toMatchObject({ n: 1 })
    expect(R.answered(lifted, 'render', 0)).toBe(2)
    expect(R.answered(lifted, 'render', 1)).toBe(2)
    expect(R.answered(lifted, 'render', 2)).toBeNull()
    expect(R.answered(lifted, 'send', 0)).toBeNull()
    const again = state(entry('BUILDER', 1, 'STOP'), entry('BUILDER', 2, 'GO render'), entry('BUILDER', 3, 'STOP'))
    expect(R.stoppedFor(again, 'render')).toMatchObject({ n: 3 })
    expect(R.answered(again, 'render', 0)).toBeNull()
    const sameEntry = state(entry('BUILDER', 1, 'STOP\nGO render'))
    expect(R.stoppedFor(sameEntry, 'render')).toMatchObject({ n: 1 })
    expect(R.answered(sameEntry, 'render', 0)).toBeNull()
    const outOfOrder = state(entry('BUILDER', 1, 'a'), entry('BUILDER', 5, 'STOP'))
    expect(R.stoppedFor(outOfOrder, 'render')).toMatchObject({ n: 5 })
    expect(R.stoppedFor(state(entry('BUILDER', 1, 'a'), entry('BUILDER', 5, 'STOP'), entry('BUILDER', 2, 'GO render')), 'render')).toBeNull()
    expect(R.stoppedFor(state(entry('BUILDER', 1, 'STOP'), entry('BUILDER', 7, 'GO render')), 'render')).toMatchObject({ n: 1 })
    expect(R.stoppedFor(state(entry('BUILDER', 1, 'a'), `\n## BUILDER 2, ${WHEN}\n\nSTOP\n`), 'render')).toBeNull()
  })

  it('writes an entry as the page has it, with the time of the mountains', () => {
    expect(R.formatEntry({ who: 'builder', n: 3, time: WHEN, body: '\n\nline one\n\nline two\n\n' })).toBe(`\n## BUILDER 3, ${WHEN}\n\nline one\n\nline two\n\nEND OF ENTRY 3\n`)
    expect(R.formatEntry({ who: 'pc', n: 1, time: WHEN, body: 'said' })).toBe(`\n## PC 1, ${WHEN}\n\nsaid\n\nEND OF ENTRY 1\n`)
    const round = R.parseLog(`${R.HEADS.pc}\n${R.formatEntry({ who: 'pc', n: 1, time: WHEN, body: 'said\n\nand more' })}`, 'pc')
    expect(round.entries).toHaveLength(1)
    expect(round.entries[0].body).toBe('said\n\nand more')
    expect(round.faults).toEqual([])
    expect(R.mountainTime(new Date('2026-12-02T20:34:00Z'))).toBe('1:34 PM Mountain, December 2')
    expect(R.mountainTime(new Date('2026-07-04T18:05:00Z'))).toBe('12:05 PM Mountain, July 4')
    expect(R.mountainTime(new Date('2026-12-03T07:00:00Z'))).toBe('12:00 AM Mountain, December 3')
    expect(R.mountainTime()).toMatch(/^\d{1,2}:\d\d [AP]M Mountain, [A-Z][a-z]+ \d{1,2}$/)
    for (const bad of ['', ' \n\t\n', `a\n## BUILDER 9, ${WHEN}`, 'a\n## PC 2', 'END OF ENTRY 4', 'a\n  END OF ENTRY 4  \nb']) expect(R.bodyProblem(bad), JSON.stringify(bad)).toMatch(SENTENCE)
    for (const good of ['fine', 'fine\nSTOP', 'the END OF ENTRY 4 inside a line', '### a heading of its own']) expect(R.bodyProblem(good), good).toBeNull()
    const values = { REPO: 'https://example.invalid/r.git', RELAY_BRANCH: 'relay/4k', RENDER_BRANCH: 'render/4k', PARTS_BRANCH: 'film/4k-parts', TOOL_COMMIT: A }
    expect(R.fill('{{REPO}} {{RELAY_BRANCH}} {{RENDER_BRANCH}} {{PARTS_BRANCH}} {{TOOL_COMMIT}} {{REPO}}', values)).toBe(`https://example.invalid/r.git relay/4k render/4k film/4k-parts ${A} https://example.invalid/r.git`)
    expect(() => R.fill('{{REPO}} {{OTHER}}', values)).toThrow()
    expect(() => R.fill('{{REPO}}', { ...values, TOOL_COMMIT: undefined })).toThrow()
  })

  it('reads a log with CRLF as the same log with LF', () => {
    const lf = logOf(entry('BUILDER', 1, 'a\nSTOP  '), entry('BUILDER', 2, `GO render\n\nTOOL COMMIT ${A}`), `\n## BUILDER 3, ${WHEN}\n\nhalf`)
    const a = R.parseLog(lf, 'builder')
    const b = R.parseLog(lf.replace(/\n/g, '\r\n'), 'builder')
    expect(b.entries.map((e: { n: number, line: number, inOrder: boolean, head: string, body: string }) => [e.n, e.line, e.inOrder, e.head, e.body])).toEqual(a.entries.map((e: { n: number, line: number, inOrder: boolean, head: string, body: string }) => [e.n, e.line, e.inOrder, e.head, e.body]))
    expect(b.entries.map((e: { controls: unknown }) => e.controls)).toEqual(a.entries.map((e: { controls: unknown }) => e.controls))
    expect(b.entries[0].controls).toMatchObject([{ kind: 'stop' }])
    expect(b.open).toEqual(a.open)
    expect(b.faults).toEqual([])
    expect(JSON.stringify(b)).not.toContain('\\r')
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// The command lines, between two clones of one bare origin. Git reads no settings of the machine here and no name out
// of the environment, unless a test gives one.

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-test-'))
const EMPTY = path.join(ROOT, 'empty.gitconfig')
fs.writeFileSync(EMPTY, '')
const BASE_ENV: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: EMPTY, GIT_CONFIG_SYSTEM: EMPTY, GIT_CONFIG_NOSYSTEM: '1' }
for (const name of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL', 'GIT_AUTHOR_DATE', 'GIT_COMMITTER_DATE']) delete BASE_ENV[name]
const ANOTHER = { GIT_AUTHOR_NAME: 'Somebody Else', GIT_AUTHOR_EMAIL: 'else@example.invalid', GIT_COMMITTER_NAME: 'Somebody Else', GIT_COMMITTER_EMAIL: 'else@example.invalid' }
const ADDRESS = '200545962+BrandonChurch93@users.noreply.github.com'
const MOUNTAIN = /^\d{1,2}:\d\d [AP]M Mountain, [A-Z][a-z]+ \d{1,2}$/

afterAll(() => fs.rmSync(ROOT, { recursive: true, force: true }))

type Ran = { code: number | null, out: string, lines: string[], last: string, ms: number }
const ranOf = (code: number | null, out: string, ms: number): Ran => {
  const lines = out.split(/\r?\n/).filter((l) => l.trim())
  return { code, out, lines, last: lines.at(-1) ?? '', ms }
}

let made = 0
function channel(more: NodeJS.ProcessEnv = {}) {
  const env = { ...BASE_ENV, ...more }
  const dir = path.join(ROOT, `c${++made}`)
  const at = (...p: string[]) => path.join(dir, ...p)
  const git = (cwd: string, args: string[]) => {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...BASE_ENV } })
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} in ${cwd}: ${r.stderr}`)
    return r.stdout.trim()
  }
  const tool = (args: string[], cwd = dir): Ran => {
    const from = Date.now()
    const r = spawnSync(process.execPath, [TOOL, ...args], { cwd, encoding: 'utf8', env })
    return ranOf(r.status, `${r.stdout}${r.stderr}`, Date.now() - from)
  }
  const later = (args: string[]) => {
    const from = Date.now()
    const child = spawn(process.execPath, [TOOL, ...args], { cwd: dir, env })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    return new Promise<Ran>((resolve) => child.on('close', (code) => resolve(ranOf(code, out, Date.now() - from))))
  }
  fs.mkdirSync(at('src', 'tools', 'relay'), { recursive: true })
  for (const name of ['README.md', 'KICKOFF.md']) fs.copyFileSync(path.resolve('tools', 'relay', name), at('src', 'tools', 'relay', name))
  git(at('src'), ['init', '--quiet'])
  git(at('src'), ['add', '--', 'tools'])
  git(at('src'), ['-c', 'user.name=A Test', '-c', 'user.email=test@example.invalid', 'commit', '--quiet', '-m', 'the two texts'])
  const sha = git(at('src'), ['rev-parse', 'HEAD'])
  fs.mkdirSync(at('origin.git'))
  git(at('origin.git'), ['init', '--quiet', '--bare'])
  const init = (branch: string, folder: string, push = true) => tool(['init', '--tool', sha, '--repo', at('origin.git'), '--branch', branch, '--render-branch', 'render/test', '--parts-branch', 'film/test-parts', '--dir', at(folder), ...(push ? ['--push'] : [])], at('src'))
  const first = init(BRANCH, 'builder')
  const clonePc = () => git(dir, ['clone', '--quiet', '-c', 'core.autocrlf=false', '--branch', BRANCH, '--single-branch', at('origin.git'), at('pc')])
  if (first.code === 0) clonePc()
  const text = (name: string, body: string) => {
    fs.writeFileSync(at(name), body)
    return at(name)
  }
  let texts = 0
  const sayAs = (who: 'builder' | 'pc', body: string, extra: string[] = []) => tool([`${who}-say`, '--clone', at(who), '--text', text(`text-${++texts}.txt`, body), ...extra])
  const byHand = (added: string) => {
    git(at('builder'), ['fetch', '--quiet', 'origin', BRANCH])
    git(at('builder'), ['-c', 'user.name=Brandon Church', '-c', `user.email=${ADDRESS}`, 'merge', '--quiet', '--no-edit', 'FETCH_HEAD'])
    fs.appendFileSync(at('builder', 'relay', 'from-builder.md'), added)
    git(at('builder'), ['add', '--', 'relay'])
    git(at('builder'), ['-c', 'user.name=Brandon Church', '-c', `user.email=${ADDRESS}`, 'commit', '--quiet', '-m', 'by hand'])
    git(at('builder'), ['push', '--quiet', 'origin', `HEAD:refs/heads/${BRANCH}`])
  }
  const who = (cwd: string, rev = 'HEAD') => git(cwd, ['log', '-1', '--format=%an <%ae>|%cn <%ce>', rev])
  const bodyOf = (cwd: string, rev = 'HEAD') => git(cwd, ['log', '-1', '--format=%B', rev]).trim()
  const originHead = () => git(at('origin.git'), ['rev-parse', `refs/heads/${BRANCH}`])
  const state = (cwd: string) => `${git(cwd, ['rev-parse', 'HEAD'])} ${git(cwd, ['status', '--porcelain'])}`
  return { dir, at, env, git, tool, later, sha, init, first, text, sayAs, byHand, who, bodyOf, originHead, state, clonePc }
}

const SAID = (kind: string, n: number) => new RegExp(`^SAID: ${kind} ${n} in ([0-9a-f]{40}), pushed$`)
const NOT_PUSHED = (kind: string, n: number) => new RegExp(`^SAID: ${kind} ${n} in ([0-9a-f]{40}), NOT PUSHED: \\S`)
const shaIn = (line: string) => /in ([0-9a-f]{40}),/.exec(line)?.[1] ?? ''
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe('the channel held against its page: init', () => {
  it('makes the orphan branch with its five files and pushes it once', () => {
    const c = channel()
    expect(c.first.code, c.first.out).toBe(0)
    expect(c.first.lines).toHaveLength(1)
    const m = new RegExp(`^MADE: ${BRANCH} at ([0-9a-f]{40}) in (.+), pushed$`).exec(c.first.last)
    expect(m, c.first.last).not.toBeNull()
    const head = c.git(c.at('builder'), ['rev-parse', 'HEAD'])
    expect(m?.[1]).toBe(head)
    expect(fs.realpathSync(m?.[2] ?? '')).toBe(fs.realpathSync(c.at('builder')))
    expect(c.originHead()).toBe(head)
    expect(c.git(c.at('builder'), ['symbolic-ref', '--short', 'HEAD'])).toBe(BRANCH)
    expect(c.git(c.at('builder'), ['rev-list', '--count', 'HEAD'])).toBe('1')
    expect(c.git(c.at('builder'), ['remote', 'get-url', 'origin'])).toBe(c.at('origin.git'))
    expect(c.git(c.at('builder'), ['ls-tree', '-r', '--name-only', 'HEAD']).split('\n')).toEqual(['relay/KICKOFF.md', 'relay/README.md', 'relay/from-builder.md', 'relay/from-pc.md', 'vercel.json'])
    expect(c.git(c.at('builder'), ['status', '--porcelain'])).toBe('')
    expect(fs.readFileSync(c.at('pc', 'vercel.json'), 'utf8')).toBe('{"git":{"deploymentEnabled":false}}\n')
    expect(fs.readFileSync(c.at('pc', 'relay', 'from-builder.md'), 'utf8')).toBe(`${R.HEADS.builder}\n`)
    expect(fs.readFileSync(c.at('pc', 'relay', 'from-pc.md'), 'utf8')).toBe(`${R.HEADS.pc}\n`)
    const kickoff = fs.readFileSync(c.at('pc', 'relay', 'KICKOFF.md'), 'utf8')
    const page = fs.readFileSync(c.at('pc', 'relay', 'README.md'), 'utf8')
    for (const t of [kickoff, page]) expect(t).not.toMatch(/\{\{|\}\}/)
    for (const value of [c.sha, c.at('origin.git'), `\`${BRANCH}\``, '`render/test`', '`film/test-parts`']) expect(kickoff).toContain(value)
    expect(kickoff).toBe(fs.readFileSync(path.resolve('tools', 'relay', 'KICKOFF.md'), 'utf8').replaceAll('{{REPO}}', c.at('origin.git')).replaceAll('{{RELAY_BRANCH}}', BRANCH).replaceAll('{{RENDER_BRANCH}}', 'render/test').replaceAll('{{PARTS_BRANCH}}', 'film/test-parts').replaceAll('{{TOOL_COMMIT}}', c.sha))
    expect(page).toContain(`remote add origin ${c.at('origin.git')}`)
    expect(c.who(c.at('builder'))).toBe(`${BRANDON}|${BRANDON}`)
    expect(c.bodyOf(c.at('builder')).split('\n').at(-1)).toBe(TRAILER)
    expect(c.bodyOf(c.at('builder')).split(TRAILER)).toHaveLength(2)
  })

  it('refuses a branch that is on origin, a folder that is full and a commit it does not hold', () => {
    const c = channel()
    const before = c.originHead()
    const again = c.init(BRANCH, 'second')
    expect(again.code, again.out).toBe(1)
    expect(again.last).toMatch(/^FAIL: \S/)
    expect(fs.existsSync(c.at('second', '.git'))).toBe(false)
    expect(c.originHead()).toBe(before)
    fs.mkdirSync(c.at('full'))
    fs.writeFileSync(c.at('full', 'kept.txt'), 'kept')
    const full = c.init('relay/full', 'full')
    expect(full.code, full.out).toBe(1)
    expect(full.last).toMatch(/^FAIL: \S/)
    expect(fs.readdirSync(c.at('full'))).toEqual(['kept.txt'])
    const missing = c.tool(['init', '--tool', 'd'.repeat(40), '--repo', c.at('origin.git'), '--branch', 'relay/none', '--render-branch', 'render/test', '--parts-branch', 'film/test-parts', '--dir', c.at('none'), '--push'], c.at('src'))
    expect(missing.code, missing.out).toBe(1)
    expect(missing.last).toMatch(/^FAIL: \S/)
    expect(fs.existsSync(c.at('none'))).toBe(false)
    const quiet = c.init('relay/kept-here', 'kept-here', false)
    expect(quiet.code, quiet.out).toBe(0)
    expect(quiet.last).toMatch(/^MADE: relay\/kept-here at [0-9a-f]{40} in .+, not pushed$/)
    expect(c.git(c.at('origin.git'), ['for-each-ref', '--format=%(refname)'])).toBe(`refs/heads/${BRANCH}`)
    fs.mkdirSync(c.at('empty'))
    const empty = c.init('relay/empty', 'empty', false)
    expect(empty.code, empty.out).toBe(0)
  })
})

describe.each([['git knows no name on this machine', {}], ['the environment names somebody else', ANOTHER]])('the channel held against its page: both sides, when %s', (_title, more) => {
  it('says and reads on both sides, each commit by the one author and with the one trailer', () => {
    const c = channel(more)
    const b1 = c.sayAs('builder', `\n\nTake this commit of the tool.\nTOOL COMMIT ${A}\nGO render\n\n`)
    expect(b1.code, b1.out).toBe(0)
    expect(b1.last).toMatch(SAID('BUILDER', 1))
    expect(shaIn(b1.last)).toBe(c.git(c.at('builder'), ['rev-parse', 'HEAD']))
    expect(c.originHead()).toBe(shaIn(b1.last))
    expect(c.who(c.at('builder'))).toBe(`${BRANDON}|${BRANDON}`)
    expect(c.bodyOf(c.at('builder')).split('\n').at(-1)).toBe(TRAILER)
    expect(c.bodyOf(c.at('builder')).split(TRAILER)).toHaveLength(2)

    const read = c.tool(['builder-read', '--clone', c.at('pc'), '--after', '0'])
    expect(read.code, read.out).toBe(0)
    expect(read.last).toBe('READ: BUILDER 1 to 1')
    const head = read.lines.findIndex((l) => /^## BUILDER 1, /.test(l))
    expect(head).toBeGreaterThanOrEqual(0)
    expect(read.lines[head].replace('## BUILDER 1, ', '')).toMatch(MOUNTAIN)
    expect(read.lines.slice(head, head + 5)).toEqual([read.lines[head], 'Take this commit of the tool.', `TOOL COMMIT ${A}`, 'GO render', 'END OF ENTRY 1'])
    expect(read.lines.filter((l) => l.startsWith('CONTROL: '))).toEqual([`CONTROL: TOOL COMMIT ${A}`, 'CONTROL: GO render'])
    expect(fs.readFileSync(c.at('pc', 'relay', 'from-builder.md'), 'utf8')).toBe(`${R.HEADS.builder}\n\n${read.lines[head]}\n\nTake this commit of the tool.\nTOOL COMMIT ${A}\nGO render\n\nEND OF ENTRY 1\n`)

    const p1 = c.sayAs('pc', 'The doctor ran.\nPASS: all is there.')
    expect(p1.code, p1.out).toBe(0)
    expect(p1.last).toMatch(SAID('PC', 1))
    expect(c.originHead()).toBe(shaIn(p1.last))
    expect(c.who(c.at('pc'))).toBe(`${BRANDON}|${BRANDON}`)
    expect(c.bodyOf(c.at('pc')).split('\n')).toEqual(['PC entry 1', '', TRAILER])
    const back = c.tool(['pc-read', '--clone', c.at('builder'), '--after', '0'])
    expect(back.code, back.out).toBe(0)
    expect(back.last).toBe('READ: PC 1 to 1')
    expect(back.lines).toContain('PASS: all is there.')
    expect(back.lines.filter((l) => l.startsWith('CONTROL: '))).toEqual([])
    const none = c.tool(['pc-read', '--clone', c.at('builder'), '--after', '1'])
    expect([none.code, none.lines]).toEqual([0, ['AGE: PC 1, the last entry of the PC, was committed 0 minutes ago', 'READ: no PC entry after 1']])
    expect(c.tool(['builder-read', '--clone', c.at('pc'), '--after', '1']).lines).toEqual(['READ: no BUILDER entry after 1'])
    expect(c.git(c.at('builder'), ['status', '--porcelain'])).toBe('')
    expect(c.git(c.at('pc'), ['status', '--porcelain'])).toBe('')
  })

  it('keeps an entry when origin cannot be reached and sends it with the next, by a merge and never a rewritten commit', () => {
    const c = channel(more)
    fs.renameSync(c.at('origin.git'), c.at('away.git'))
    const kept = c.sayAs('pc', 'Said while origin was away.')
    expect(kept.code, kept.out).toBe(1)
    expect(kept.last).toMatch(NOT_PUSHED('PC', 1))
    expect(kept.last.split('\n')).toHaveLength(1)
    const keptB = c.sayAs('builder', 'The Builder, while origin was away.')
    expect(keptB.code, keptB.out).toBe(1)
    expect(keptB.last).toMatch(NOT_PUSHED('BUILDER', 1))
    const failed = c.tool(['pc-read', '--clone', c.at('builder'), '--after', '0'])
    expect(failed.code, failed.out).toBe(1)
    expect(failed.last).toMatch(/^FAIL: \S/)
    fs.renameSync(c.at('away.git'), c.at('origin.git'))

    const p2 = c.sayAs('pc', 'Said when origin was back.')
    expect(p2.code, p2.out).toBe(0)
    expect(p2.last).toMatch(SAID('PC', 2))
    const b2 = c.sayAs('builder', 'The Builder, when origin was back.\nSTOP')
    expect(b2.code, b2.out).toBe(0)
    expect(b2.last).toMatch(SAID('BUILDER', 2))
    const p3 = c.sayAs('pc', 'After the merge of the Builder.')
    expect(p3.code, p3.out).toBe(0)
    expect(p3.last).toMatch(SAID('PC', 3))

    const top = c.originHead()
    for (const sha of [kept, keptB, p2, b2, p3].map((r) => shaIn(r.last))) expect(spawnSync('git', ['merge-base', '--is-ancestor', sha, top], { cwd: c.at('origin.git') }).status, sha).toBe(0)
    const merges = c.git(c.at('origin.git'), ['log', '--merges', '--format=%H|%an <%ae>|%cn <%ce>|%s', top]).split('\n').filter(Boolean)
    expect(merges.length).toBeGreaterThanOrEqual(1)
    for (const m of merges) expect(m.split('|')[3]).toBe('Merge the other side of the channel')
    for (const m of merges) {
      expect(m.split('|').slice(1, 3)).toEqual([BRANDON, BRANDON])
      expect(c.bodyOf(c.at('origin.git'), m.split('|')[0]).split('\n')).toEqual(['Merge the other side of the channel', '', TRAILER])
    }
    const all = c.git(c.at('origin.git'), ['log', '--format=%an <%ae>|%cn <%ce>', top]).split('\n')
    expect([...new Set(all)]).toEqual([`${BRANDON}|${BRANDON}`])
    for (const sha of c.git(c.at('origin.git'), ['rev-list', top]).split('\n')) expect(c.bodyOf(c.at('origin.git'), sha).split(TRAILER), sha).toHaveLength(2)
    expect(c.tool(['pc-read', '--clone', c.at('builder'), '--after', '0']).last).toBe('READ: PC 1 to 3')
    const wait = c.tool(['wait', '--clone', c.at('pc'), '--after', '0', '--seconds', '5', '--every', '1', '--alive-minutes', '0'])
    expect(wait.code, wait.out).toBe(0)
    expect(wait.last).toBe('NEW: BUILDER 1 to 2')
    expect(wait.lines.at(-2)).toBe('STOP: in BUILDER 2')
    for (const side of ['builder', 'pc']) {
      const text = c.git(c.at('origin.git'), ['show', `${top}:relay/from-${side}.md`])
      const p = R.parseLog(text, side)
      expect(p.faults).toEqual([])
      expect(p.entries.map((e: { n: number }) => e.n)).toEqual(side === 'pc' ? [1, 2, 3] : [1, 2])
    }
    expect(c.git(c.at('origin.git'), ['log', '--format=%s', top, '--', 'relay/from-pc.md']).split('\n').slice(0, -1)).toEqual(['PC entry 3', 'PC entry 2', 'PC entry 1'])
    expect(c.git(c.at('origin.git'), ['log', '--format=%s', top, '--', 'relay/from-builder.md']).split('\n').slice(0, -1)).toEqual(['Builder entry 2', 'Builder entry 1'])
  })

  it.skipIf(process.platform === 'win32')('pulls and pushes again when origin moves between its pull and its push', () => {
    const c = channel(more)
    const racer = c.text('racer.txt', 'The Builder, in the very moment the PC pushes.')
    const hook = c.at('origin.git', 'hooks', 'pre-receive')
    const ran = c.at('raced')
    const lines = ['#!/bin/sh', 'cat > /dev/null', `if [ ! -e '${ran}' ]; then`, `  : > '${ran}'`, '  unset $(git rev-parse --local-env-vars) GIT_QUARANTINE_PATH', `  '${process.execPath}' '${TOOL}' builder-say --clone '${c.at('builder')}' --text '${racer}' > '${c.at('race.out')}' 2>&1`, 'fi', 'exit 0', '']
    fs.writeFileSync(hook, lines.join('\n'), { mode: 0o755 })
    const p1 = c.sayAs('pc', 'The PC, while the Builder pushes too.')
    expect(fs.readFileSync(c.at('race.out'), 'utf8').trim().split('\n').at(-1)).toMatch(SAID('BUILDER', 1))
    expect(p1.code, p1.out).toBe(0)
    expect(p1.last).toMatch(SAID('PC', 1))
    const top = c.originHead()
    expect(c.git(c.at('pc'), ['rev-parse', 'HEAD'])).toBe(top)
    expect(shaIn(p1.last)).toBe(top)
    const merges = c.git(c.at('origin.git'), ['log', '--merges', '--format=%an <%ae>|%s', top]).split('\n').filter(Boolean)
    expect(merges).toEqual([`${BRANDON}|Merge the other side of the channel`])
    expect(c.bodyOf(c.at('origin.git'), top).split('\n')).toEqual(['Merge the other side of the channel', '', TRAILER])
    expect(c.git(c.at('origin.git'), ['log', '-1', '--format=%s', `${top}^1`])).toBe('PC entry 1')
    expect(c.git(c.at('origin.git'), ['log', '-1', '--format=%s', `${top}^2`])).toBe('Builder entry 1')
    expect(c.git(c.at('origin.git'), ['show', `${top}:relay/from-builder.md`])).toContain('in the very moment the PC pushes')
    expect(c.git(c.at('origin.git'), ['show', `${top}:relay/from-pc.md`])).toContain('while the Builder pushes too')
  })
})

describe('the channel held against its page: what a line may not do', () => {
  it.skipIf(process.platform === 'win32')('starts no git line without the variables that forbid a sign in and end a line that stalls', () => {
    const real = (process.env.PATH ?? '').split(path.delimiter).map((d) => path.join(d, 'git')).find((f) => fs.existsSync(f)) ?? ''
    expect(real).not.toBe('')
    const bin = path.join(ROOT, 'bin')
    const log = path.join(ROOT, 'git-lines.txt')
    fs.mkdirSync(bin, { recursive: true })
    fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nprintf '%s|%s|%s|%s|%s\\n' "\${GIT_TERMINAL_PROMPT-unset}" "\${GCM_INTERACTIVE-unset}" "\${GIT_HTTP_LOW_SPEED_LIMIT-unset}" "\${GIT_HTTP_LOW_SPEED_TIME-unset}" "$*" >> '${log}'\nexec '${real}' "$@"\n`, { mode: 0o755 })
    const c = channel({ PATH: `${bin}${path.delimiter}${process.env.PATH}` })
    expect(c.first.code, c.first.out).toBe(0)
    expect(c.sayAs('builder', 'One.').code).toBe(0)
    expect(c.sayAs('pc', 'Two.', ['--files', c.text('sent.txt', 'sent')]).code).toBe(0)
    expect(c.tool(['pc-read', '--clone', c.at('builder'), '--after', '0']).code).toBe(0)
    expect(c.tool(['builder-read', '--clone', c.at('pc'), '--after', '0']).code).toBe(0)
    expect(c.tool(['wait', '--clone', c.at('pc'), '--after', '1', '--seconds', '0.6', '--every', '0.3', '--alive-minutes', '0.001']).code).toBe(3)
    expect(c.tool(['wait', '--clone', c.at('pc'), '--after', '0', '--seconds', '0.6', '--every', '0.3', '--alive-minutes', '0']).code).toBe(0)
    const started = fs.readFileSync(log, 'utf8').trim().split('\n')
    expect(started.length).toBeGreaterThan(30)
    expect(started.filter((l) => !l.startsWith('0|Never|1000|30|'))).toEqual([])
    for (const word of ['init', 'fetch', 'merge', 'commit', 'push', 'add']) expect(started.some((l) => l.split('|')[4].split(' ').includes(word)), word).toBe(true)
    expect(started.some((l) => /(^|\s)pull(\s|$)/.test(l.split('|')[4]) || /rebase|--force|(^|\s)-f(\s|$)|--amend/.test(l.split('|')[4]))).toBe(false)
  })

  it('sends files with an entry, each under 2,000,000 bytes, and refuses what would break the log', () => {
    const c = channel()
    const sheet = c.at('sheet one.jpg')
    fs.writeFileSync(sheet, Buffer.alloc(2000000, 7))
    const report = c.text('report.txt', 'the report\n')
    const sent = c.sayAs('pc', 'With two files.', ['--files', `${report},${sheet}`])
    expect(sent.code, sent.out).toBe(0)
    expect(sent.last).toMatch(SAID('PC', 1))
    expect(sent.lines.filter((l) => l.startsWith('FILE: '))).toEqual(['FILE: relay/files/PC-1-report.txt', 'FILE: relay/files/PC-1-sheet-one.jpg'])
    expect(c.tool(['pc-read', '--clone', c.at('builder'), '--after', '0']).last).toBe('READ: PC 1 to 1')
    expect(fs.readdirSync(c.at('builder', 'relay', 'files')).sort()).toEqual(['PC-1-report.txt', 'PC-1-sheet-one.jpg'])
    expect(fs.readFileSync(c.at('builder', 'relay', 'files', 'PC-1-sheet-one.jpg')).equals(fs.readFileSync(sheet))).toBe(true)
    expect(fs.readFileSync(c.at('builder', 'relay', 'files', 'PC-1-report.txt'), 'utf8')).toBe('the report\n')
    const same = c.sayAs('builder', 'The Builder sends a file of the same name.', ['--files', c.text('report.txt', 'another report\n')])
    expect(same.code, same.out).toBe(0)
    expect(same.lines.filter((l) => l.startsWith('FILE: '))).toEqual(['FILE: relay/files/BUILDER-1-report.txt'])

    const before = [c.state(c.at('pc')), fs.readFileSync(c.at('pc', 'relay', 'from-pc.md'), 'utf8'), fs.readdirSync(c.at('pc', 'relay', 'files')).join()]
    const big = c.at('big.jpg')
    fs.writeFileSync(big, Buffer.alloc(2000001, 7))
    fs.mkdirSync(c.at('twin'))
    fs.writeFileSync(c.at('twin', 'report.txt'), 'a twin')
    const refused = [
      c.sayAs('pc', 'Too big.', ['--files', big]),
      c.sayAs('pc', 'Not there.', ['--files', c.at('no-such-file.txt')]),
      c.sayAs('pc', 'Twice the name.', ['--files', `${report},${c.at('twin', 'report.txt')}`]),
      c.sayAs('pc', `A body with a head.\n## BUILDER 9, ${WHEN}\nSTOP`),
      c.sayAs('pc', 'A body with an end.\nEND OF ENTRY 1'),
      c.sayAs('pc', ' \n\n'),
      c.tool(['pc-say', '--clone', c.at('pc'), '--text', c.at('no-such-text.txt')]),
      c.tool(['pc-say', '--clone', c.at('src'), '--text', report]),
    ]
    for (const r of refused) {
      expect(r.code, r.out).toBe(1)
      expect(r.lines).toHaveLength(1)
      expect(r.last).toMatch(/^FAIL: \S/)
    }
    expect([c.state(c.at('pc')), fs.readFileSync(c.at('pc', 'relay', 'from-pc.md'), 'utf8'), fs.readdirSync(c.at('pc', 'relay', 'files')).join()]).toEqual(before)

    const redirected = c.at('redirected.txt')
    fs.writeFileSync(redirected, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('As a redirection of Windows PowerShell writes it.\r\nSecond line.\r\n', 'utf16le')]))
    const wide = c.tool(['pc-say', '--clone', c.at('pc'), '--text', redirected])
    expect(wide.code, wide.out).toBe(0)
    const withBom = c.sayAs('pc', '\uFEFFWith a mark of byte order.')
    expect(withBom.code, withBom.out).toBe(0)
    const log = fs.readFileSync(c.at('pc', 'relay', 'from-pc.md'), 'utf8')
    expect(log).toContain('\n\nAs a redirection of Windows PowerShell writes it.\nSecond line.\n\nEND OF ENTRY 2\n')
    expect(log).toContain('\n\nWith a mark of byte order.\n\nEND OF ENTRY 3\n')
    expect(log).not.toMatch(/[\0\r\uFEFF]/)
    expect(R.parseLog(log, 'pc').entries.map((e: { n: number }) => e.n)).toEqual([1, 2, 3])
  })

  it('ends with 2 and one line for what it does not know, and writes nothing', () => {
    const c = channel()
    const t = c.text('t.txt', 'A text.')
    const before = [c.state(c.at('pc')), c.state(c.at('builder')), c.originHead()]
    const lines: string[][] = [
      [],
      ['frobnicate'],
      ['--clone', c.at('pc')],
      ['pc-say', '--clone', c.at('pc'), '--text', t, '--speed', '2'],
      ['pc-say', '--clone', c.at('pc'), '--text', t, 'stray'],
      ['pc-say', '--clone', c.at('pc')],
      ['pc-say', '--clone', c.at('pc'), '--text'],
      ['pc-say', '--clone', '--text', t],
      ['pc-say', '--clone', c.at('pc'), '--text', t, '--text', t],
      ['pc-say', '--clone', c.at('pc'), '--text', t, '--after', '0'],
      ['builder-say', '--clone', c.at('builder'), '--text', t, '--push'],
      ['wait', '--clone', c.at('pc'), '--after', 'x'],
      ['wait', '--clone', c.at('pc'), '--after', '-1'],
      ['wait', '--clone', c.at('pc'), '--after', '1.5'],
      ['wait', '--clone', c.at('pc'), '--after', '0', '--seconds', 'soon'],
      ['wait', '--clone', c.at('pc'), '--after', '0', '--every', '0'],
      ['wait', '--clone', c.at('pc'), '--after', '0', '--alive-minutes'],
      ['wait', '--clone', c.at('pc'), '--after', '0', '--text', t],
      ['wait', '--clone', c.at('pc')],
      ['pc-read', '--clone', c.at('builder'), '--after', '0', '--seconds', '5'],
      ['builder-read', '--clone', c.at('pc')],
      ['init', '--tool', c.sha, '--repo', c.at('origin.git'), '--branch', 'relay/x', '--render-branch', 'r', '--parts-branch', 'p', '--dir', c.at('x'), '--force'],
      ['init', '--tool', c.sha, '--repo', c.at('origin.git'), '--branch', 'relay/x', '--render-branch', 'r', '--dir', c.at('x'), '--push'],
    ]
    for (const args of lines) {
      const r = c.tool(args, c.at('src'))
      expect(r.code, `${args.join(' ')}: ${r.out}`).toBe(2)
      expect(r.lines, args.join(' ')).toHaveLength(1)
    }
    expect([c.state(c.at('pc')), c.state(c.at('builder')), c.originHead()]).toEqual(before)
    expect(fs.existsSync(c.at('x'))).toBe(false)
  })
})

describe('the channel held against its page: the wait', () => {
  it('ends with WAITING after its seconds, with one line on what keeps the machine awake', () => {
    const c = channel()
    const r = c.tool(['wait', '--clone', c.at('pc'), '--after', '0', '--seconds', '1.2', '--every', '0.4', '--alive-minutes', '0'])
    expect(r.code, r.out).toBe(3)
    expect(r.lines[0]).toMatch(/^AWAKE: \S/)
    expect(r.lines.filter((l) => l.startsWith('AWAKE: '))).toHaveLength(1)
    expect(r.lines.slice(1)).toEqual(['WAITING: no whole Builder entry after 0'])
    expect(r.ms).toBeGreaterThanOrEqual(1200)
    expect(r.ms).toBeLessThan(15000)
    const fresh = c.tool(['wait', '--clone', c.at('pc'), '--after', '0', '--seconds', '0.5', '--every', '0.2'])
    expect(fresh.code, fresh.out).toBe(3)
    expect(c.tool(['pc-read', '--clone', c.at('builder'), '--after', '0']).last).toBe('READ: no PC entry after 0')
    const none = c.tool(['wait', '--clone', c.at('src'), '--after', '0', '--seconds', '1'])
    expect([none.code, none.lines.length]).toEqual([1, 1])
    expect(none.last).toMatch(/^FAIL: \S/)
    fs.renameSync(c.at('origin.git'), c.at('away.git'))
    const cut = c.tool(['wait', '--clone', c.at('pc'), '--after', '0', '--seconds', '1.2', '--every', '0.3', '--alive-minutes', '0'])
    expect(cut.code, cut.out).toBe(3)
    expect(cut.lines.filter((l) => l.startsWith('PULL: '))).toHaveLength(1)
    expect(cut.last).toBe('WAITING: no whole Builder entry after 0')
  })

  it('does not act on a half written entry, and prints it with its STOP once it is whole', () => {
    const c = channel()
    c.byHand(`\n## BUILDER 1, ${WHEN}\n\nSTOP\nRENDER PIN ${A}\n`)
    const half = c.tool(['wait', '--clone', c.at('pc'), '--after', '0', '--seconds', '0.8', '--every', '0.3', '--alive-minutes', '0'])
    expect(half.code, half.out).toBe(3)
    expect(half.lines.slice(1)).toEqual(['NOT WHOLE: BUILDER 1 at line 3', 'WAITING: no whole Builder entry after 0'])
    const read = c.tool(['builder-read', '--clone', c.at('pc'), '--after', '0'])
    expect([read.code, read.lines]).toEqual([0, ['NOT WHOLE: BUILDER 1 at line 3', 'READ: no BUILDER entry after 0']])
    c.byHand('\nEND OF ENTRY 1\n')
    const whole = c.tool(['wait', '--clone', c.at('pc'), '--after', '0', '--seconds', '5', '--every', '0.3', '--alive-minutes', '0'])
    expect(whole.code, whole.out).toBe(0)
    expect(whole.lines.slice(1)).toEqual([`## BUILDER 1, ${WHEN}`, 'STOP', `RENDER PIN ${A}`, 'END OF ENTRY 1', 'STOP: in BUILDER 1', 'NEW: BUILDER 1 to 1'])
    expect(whole.ms).toBeLessThan(4000)
    const again = c.tool(['builder-read', '--clone', c.at('pc'), '--after', '0'])
    expect(again.lines).toEqual([`## BUILDER 1, ${WHEN}`, 'STOP', `RENDER PIN ${A}`, 'END OF ENTRY 1', 'CONTROL: STOP', `CONTROL: RENDER PIN ${A}`, 'READ: BUILDER 1 to 1'])
  })

  it('blocks until a whole entry comes, and names what is out of order', async () => {
    const c = channel()
    expect(c.sayAs('builder', 'The first.').code).toBe(0)
    const blocked = c.later(['wait', '--clone', c.at('pc'), '--after', '1', '--seconds', '40', '--every', '0.5', '--alive-minutes', '0'])
    await pause(1500)
    c.byHand(entry('BUILDER', 2, `The second, while the PC waits.\nRENDER PIN abc\nSEND TOOLS ${B}`))
    const got = await blocked
    expect(got.code, got.out).toBe(0)
    expect(got.last).toBe('NEW: BUILDER 2 to 2')
    expect(got.lines).toContain('The second, while the PC waits.')
    expect(got.lines).not.toContain('The first.')
    expect(got.lines.filter((l) => l.startsWith('OUT OF ORDER: '))).toHaveLength(1)
    expect(got.lines.find((l) => l.startsWith('OUT OF ORDER: '))).toContain('RENDER PIN abc')
    expect(got.ms).toBeGreaterThanOrEqual(1500)
    expect(got.ms).toBeLessThan(20000)
    const read = c.tool(['builder-read', '--clone', c.at('pc'), '--after', '1'])
    expect(read.lines.filter((l) => l.startsWith('CONTROL: '))).toEqual([`CONTROL: SEND TOOLS ${B}`])
    expect(c.tool(['builder-read', '--clone', c.at('pc'), '--after', '2']).lines).toEqual(['READ: no BUILDER entry after 2'])
  })

  it('obeys a STOP in an entry out of order: at once when it comes while the line blocks, at its own end when it was there', async () => {
    const c = channel()
    expect(c.sayAs('builder', 'The first.').code).toBe(0)
    const blocked = c.later(['wait', '--clone', c.at('pc'), '--after', '1', '--seconds', '40', '--every', '0.5', '--alive-minutes', '0'])
    await pause(1500)
    c.byHand(`\n## BUILDER 7, ${WHEN}\n\nSTOP\nTHE JOB IS DONE\n\nEND OF ENTRY 7\n`)
    const got = await blocked
    expect(got.code, got.out).toBe(3)
    expect(got.ms).toBeLessThan(20000)
    expect(got.lines.slice(1, 5)).toEqual([`## BUILDER 7, ${WHEN}`, 'STOP', 'THE JOB IS DONE', 'END OF ENTRY 7'])
    expect(got.lines.filter((l) => l.startsWith('OUT OF ORDER: '))).toHaveLength(1)
    expect(got.lines.slice(-2)).toEqual(['STOP: in BUILDER 7', 'WAITING: no whole Builder entry after 1'])
    const there = c.tool(['wait', '--clone', c.at('pc'), '--after', '1', '--seconds', '1.2', '--every', '0.3', '--alive-minutes', '0'])
    expect(there.code, there.out).toBe(3)
    expect(there.ms).toBeGreaterThanOrEqual(1200)
    expect(there.lines.slice(-2)).toEqual(['STOP: in BUILDER 7', 'WAITING: no whole Builder entry after 1'])
    expect(c.sayAs('builder', 'The second, in order.\nGO render').code).toBe(0)
    const next = c.tool(['wait', '--clone', c.at('pc'), '--after', '1', '--seconds', '5', '--every', '0.3', '--alive-minutes', '0'])
    expect(next.code, next.out).toBe(0)
    expect(next.last).toBe('NEW: BUILDER 2 to 2')
    expect(next.lines).toContain('STOP: in BUILDER 7')
    const beyond = c.tool(['wait', '--clone', c.at('pc'), '--after', '2', '--seconds', '0.6', '--every', '0.3', '--alive-minutes', '0'])
    expect(beyond.lines.slice(1)).toEqual(['WAITING: no whole Builder entry after 2'])
    const state = R.builderState(fs.readFileSync(c.at('pc', 'relay', 'from-builder.md'), 'utf8'))
    expect([state.last, state.done, R.stoppedFor(state, 'render'), R.stoppedFor(state, 'send')]).toEqual([2, null, null, { n: 7 }])
  })

  it('adds an entry that says it is alive when the last entry of the PC is old', () => {
    const c = channel()
    expect(c.sayAs('pc', 'The first entry of the PC.').code).toBe(0)
    const quiet = c.tool(['wait', '--clone', c.at('pc'), '--after', '4', '--seconds', '0.5', '--every', '0.2'])
    expect(quiet.code, quiet.out).toBe(3)
    expect(c.tool(['pc-read', '--clone', c.at('builder'), '--after', '0']).last).toBe('READ: PC 1 to 1')
    const r = c.tool(['wait', '--clone', c.at('pc'), '--after', '4', '--seconds', '2.5', '--every', '0.5', '--alive-minutes', '0.02'])
    expect(r.code, r.out).toBe(3)
    expect(r.last).toBe('WAITING: no whole Builder entry after 4')
    const told = r.lines.slice(1, -1)
    expect(told.length).toBeGreaterThanOrEqual(1)
    expect(told.length).toBeLessThanOrEqual(3)
    told.forEach((l, i) => expect(l).toMatch(new RegExp(`^ALIVE: PC ${2 + i} in [0-9a-f]{40}, pushed$`)))
    const read = c.tool(['pc-read', '--clone', c.at('builder'), '--after', '1'])
    const alive = read.lines.filter((l) => l === 'ALIVE: waiting for a Builder entry after BUILDER 4.')
    expect(alive).toHaveLength(told.length)
    expect(read.last).toBe(`READ: PC 2 to ${1 + alive.length}`)
    expect(c.who(c.at('builder'))).toBe(`${BRANDON}|${BRANDON}`)
    expect(c.bodyOf(c.at('builder')).split('\n').at(-1)).toBe(TRAILER)
    expect(c.git(c.at('pc'), ['status', '--porcelain'])).toBe('')
  })
})

describe('the channel held against its page: what keeps it from being blocked', () => {
  it('refuses on the side of the Builder a line that is meant as a control and is none, and names the controls it sends', () => {
    const c = channel()
    const before = [c.state(c.at('builder')), fs.readFileSync(c.at('builder', 'relay', 'from-builder.md'), 'utf8'), c.originHead()]
    const meant = ['STOP now', 'RENDER PIN abc', `RENDER PIN ${A.slice(1)}`, `SEND TOOLS: ${A}`, 'GO', 'GO Render', 'THE JOB IS DONE.', '- STOP', '`STOP`', '**STOP**', 'stop', 'Stop.', 'Go render', `\`RENDER PIN ${A}\``, `> TOOL COMMIT ${A}`, 'The job is done']
    for (const line of meant) {
      const r = c.sayAs('builder', `Words before.\n${line}\nWords after.`)
      expect(r.code, line).toBe(1)
      expect(r.lines, line).toHaveLength(1)
      expect(r.last, line).toMatch(/^FAIL: \S/)
      expect(r.last, line).toContain(`"${line}"`)
    }
    expect([c.state(c.at('builder')), fs.readFileSync(c.at('builder', 'relay', 'from-builder.md'), 'utf8'), c.originHead()]).toEqual(before)

    const prose = c.sayAs('builder', 'A STOP ends the render at its next chunk.\nThe word GO lifts it.\nPlease STOP reading here.\nSTOPPED is no control, GOAL is none.\nGOAL: none.')
    expect(prose.code, prose.out).toBe(0)
    expect(prose.lines).toHaveLength(1)
    const whole = c.sayAs('builder', `  STOP  \nGO render\nTOOL COMMIT ${A}\nRENDER PIN ${B}\nSEND TOOLS ${C}\nTHE JOB IS DONE`)
    expect(whole.code, whole.out).toBe(0)
    expect(whole.lines.slice(0, -1)).toEqual(['CONTROL: STOP', 'CONTROL: GO render', `CONTROL: TOOL COMMIT ${A}`, `CONTROL: RENDER PIN ${B}`, `CONTROL: SEND TOOLS ${C}`, 'CONTROL: THE JOB IS DONE'])
    expect(whole.last).toMatch(SAID('BUILDER', 2))
    const pc = c.sayAs('pc', 'STOP now\n- STOP\nstop')
    expect(pc.code, pc.out).toBe(0)
    expect(pc.lines).toHaveLength(1)
  })

  it('commits its own log and the files of its entry and nothing else that lies in the clone', () => {
    const c = channel()
    fs.mkdirSync(c.at('pc', 'relay', 'files'), { recursive: true })
    fs.writeFileSync(c.at('pc', 'relay', 'files', 'stray.bin'), Buffer.alloc(3000000, 1))
    fs.writeFileSync(c.at('pc', 'relay', 'notes.txt'), 'a note that is no part of the channel')
    fs.writeFileSync(c.at('pc', 'staged.txt'), 'staged by somebody')
    c.git(c.at('pc'), ['add', '--', 'staged.txt'])
    const sent = c.sayAs('pc', 'With one file.', ['--files', c.text('report.txt', 'the report\n')])
    expect(sent.code, sent.out).toBe(0)
    expect(c.git(c.at('pc'), ['show', '--name-only', '--format=', 'HEAD']).split('\n').sort()).toEqual(['relay/files/PC-1-report.txt', 'relay/from-pc.md'])
    expect(c.git(c.at('pc'), ['status', '--porcelain']).split('\n').sort()).toEqual(['?? relay/files/stray.bin', '?? relay/notes.txt', 'A  staged.txt'].sort())
    const plain = c.sayAs('pc', 'With no file.')
    expect(plain.code, plain.out).toBe(0)
    expect(c.git(c.at('pc'), ['show', '--name-only', '--format=', 'HEAD'])).toBe('relay/from-pc.md')
    expect(c.git(c.at('origin.git'), ['ls-tree', '-r', '--name-only', BRANCH]).split('\n')).toEqual(['relay/KICKOFF.md', 'relay/README.md', 'relay/files/PC-1-report.txt', 'relay/from-builder.md', 'relay/from-pc.md', 'vercel.json'])
  })

  it('sends with every reading what the clone holds and origin has not', () => {
    const c = channel()
    fs.renameSync(c.at('origin.git'), c.at('away.git'))
    const kept = c.sayAs('builder', 'Said while origin was away.')
    expect(kept.code, kept.out).toBe(1)
    expect(kept.last).toMatch(NOT_PUSHED('BUILDER', 1))
    fs.renameSync(c.at('away.git'), c.at('origin.git'))
    const read = c.tool(['pc-read', '--clone', c.at('builder'), '--after', '0'])
    expect([read.code, read.lines]).toEqual([0, ['AGE: the PC has written no entry yet', 'READ: no PC entry after 0']])
    expect(c.originHead()).toBe(shaIn(kept.last))

    fs.renameSync(c.at('origin.git'), c.at('away.git'))
    const keptPc = c.sayAs('pc', 'The PC, while origin was away.')
    expect(keptPc.code, keptPc.out).toBe(1)
    fs.renameSync(c.at('away.git'), c.at('origin.git'))
    const waited = c.tool(['wait', '--clone', c.at('pc'), '--after', '1', '--seconds', '0.5', '--every', '0.2', '--alive-minutes', '0'])
    expect(waited.code, waited.out).toBe(3)
    expect(waited.lines.slice(1)).toEqual(['WAITING: no whole Builder entry after 1'])
    expect(c.originHead()).toBe(c.git(c.at('pc'), ['rev-parse', 'HEAD']))
    expect(c.tool(['pc-read', '--clone', c.at('builder'), '--after', '0']).last).toBe('READ: PC 1 to 1')
  })

  it.skipIf(process.platform === 'win32')('pushes again after a push that failed by itself, and names a push that origin refuses without ending anything', () => {
    const c = channel()
    const hook = c.at('origin.git', 'hooks', 'pre-receive')
    const count = c.at('pushes')
    fs.writeFileSync(hook, ['#!/bin/sh', 'cat > /dev/null', `echo x >> '${count}'`, `if [ "$(wc -l < '${count}')" -lt 2 ]; then echo 'busy just now' >&2; exit 1; fi`, 'exit 0', ''].join('\n'), { mode: 0o755 })
    const said = c.sayAs('pc', 'Pushed at the second try.')
    expect(said.code, said.out).toBe(0)
    expect(said.last).toMatch(SAID('PC', 1))
    expect(fs.readFileSync(count, 'utf8').trim().split('\n')).toHaveLength(2)
    expect(c.originHead()).toBe(shaIn(said.last))

    fs.writeFileSync(hook, ['#!/bin/sh', 'cat > /dev/null', "echo 'no push here' >&2", 'exit 1', ''].join('\n'), { mode: 0o755 })
    const refused = c.sayAs('builder', 'Origin refuses this one.')
    expect(refused.code, refused.out).toBe(1)
    expect(refused.last).toMatch(NOT_PUSHED('BUILDER', 1))
    expect(refused.last).toContain('no push here')
    const read = c.tool(['pc-read', '--clone', c.at('builder'), '--after', '0'])
    expect(read.code, read.out).toBe(0)
    expect(read.lines.filter((l) => l.startsWith('PUSH: '))).toHaveLength(1)
    expect(read.lines.find((l) => l.startsWith('PUSH: '))).toContain('no push here')
    expect(read.last).toBe('READ: PC 1 to 1')
    const waited = c.tool(['wait', '--clone', c.at('pc'), '--after', '0', '--seconds', '0.5', '--every', '0.2', '--alive-minutes', '0'])
    expect(waited.code, waited.out).toBe(3)
    expect(waited.lines.filter((l) => l.startsWith('PUSH: '))).toEqual([])
    fs.rmSync(hook)
    expect(c.tool(['pc-read', '--clone', c.at('builder'), '--after', '1']).lines).toEqual(['AGE: PC 1, the last entry of the PC, was committed 0 minutes ago', 'READ: no PC entry after 1'])
    expect(c.originHead()).toBe(c.git(c.at('builder'), ['rev-parse', 'HEAD']))
  })

  it('adds to a log with CR LF in that log\'s own line ends, and leaves an empty line after a log that ends without a line feed', () => {
    const c = channel()
    const log = c.at('pc', 'relay', 'from-pc.md')
    fs.writeFileSync(log, `${R.HEADS.pc}\r\n`)
    const one = c.sayAs('pc', 'To a log with CR LF.\nIts second line.')
    expect(one.code, one.out).toBe(0)
    const first = fs.readFileSync(log, 'utf8')
    expect(first.startsWith(`${R.HEADS.pc}\r\n\r\n## PC 1, `)).toBe(true)
    expect(first.endsWith('\r\n\r\nTo a log with CR LF.\r\nIts second line.\r\n\r\nEND OF ENTRY 1\r\n')).toBe(true)
    fs.writeFileSync(log, first.slice(0, -2))
    const two = c.sayAs('pc', 'After a log that ends without a line feed.')
    expect(two.code, two.out).toBe(0)
    expect(two.last).toMatch(SAID('PC', 2))
    const text = fs.readFileSync(log, 'utf8')
    expect(text).toContain('END OF ENTRY 1\r\n\r\n## PC 2, ')
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/)
    expect(R.parseLog(text, 'pc').entries.map((e: { n: number, inOrder: boolean, body: string }) => [e.n, e.inOrder, e.body])).toEqual([[1, true, 'To a log with CR LF.\nIts second line.'], [2, true, 'After a log that ends without a line feed.']])
    expect(c.git(c.at('pc'), ['status', '--porcelain'])).toBe('')
    expect(c.tool(['pc-read', '--clone', c.at('builder'), '--after', '0']).last).toBe('READ: PC 1 to 2')

    const mine = c.at('builder', 'relay', 'from-builder.md')
    fs.writeFileSync(mine, R.HEADS.builder)
    const said = c.sayAs('builder', 'After a head with no line feed.')
    expect(said.code, said.out).toBe(0)
    const plain = fs.readFileSync(mine, 'utf8')
    expect(plain.startsWith(`${R.HEADS.builder}\n\n## BUILDER 1, `)).toBe(true)
    expect(plain).not.toContain('\r')
    expect(c.tool(['builder-read', '--clone', c.at('pc'), '--after', '0']).last).toBe('READ: BUILDER 1 to 1')
  })

  it.skipIf(process.platform === 'win32')('leaves the log, the files and the index as they were when git refuses the commit, and the same entry goes through with its number afterwards', () => {
    const c = channel()
    const hook = c.at('pc', '.git', 'hooks', 'pre-commit')
    fs.mkdirSync(path.dirname(hook), { recursive: true })
    fs.writeFileSync(hook, ['#!/bin/sh', "echo 'no commit here' >&2", 'exit 1', ''].join('\n'), { mode: 0o755 })
    const sheet = c.text('sheet.jpg', 'a sheet')
    const before = c.state(c.at('pc'))
    const no = c.sayAs('pc', 'An entry that git refuses.', ['--files', sheet])
    expect(no.code, no.out).toBe(1)
    expect(no.lines).toHaveLength(1)
    expect(no.last).toMatch(/^FAIL: The entry could not be committed, and the log is as it was: .*no commit here/)
    expect(c.state(c.at('pc'))).toBe(before)
    expect(fs.readFileSync(c.at('pc', 'relay', 'from-pc.md'), 'utf8')).toBe(`${R.HEADS.pc}\n`)
    expect(fs.existsSync(c.at('pc', 'relay', 'files', 'PC-1-sheet.jpg'))).toBe(false)
    expect(c.git(c.at('pc'), ['diff', '--cached', '--name-only'])).toBe('')
    fs.rmSync(hook)
    const yes = c.sayAs('pc', 'An entry that git refuses.', ['--files', sheet])
    expect(yes.code, yes.out).toBe(0)
    expect(yes.lines).toEqual(['FILE: relay/files/PC-1-sheet.jpg', expect.stringMatching(SAID('PC', 1))])
    expect(c.git(c.at('pc'), ['status', '--porcelain'])).toBe('')
    expect(c.originHead()).toBe(shaIn(yes.last))
  })

  it('removes a lock that a stopped git left in the clone once it is a minute old, and never a fresh one', () => {
    const c = channel()
    const lock = c.at('pc', '.git', 'index.lock')
    fs.writeFileSync(lock, '')
    const fresh = c.sayAs('pc', 'While a fresh lock stands.')
    expect(fresh.code, fresh.out).toBe(1)
    expect(fresh.lines).toHaveLength(1)
    expect(fresh.last).toMatch(/^FAIL: .*index\.lock/)
    expect(fs.existsSync(lock)).toBe(true)
    expect(fs.readFileSync(c.at('pc', 'relay', 'from-pc.md'), 'utf8')).toBe(`${R.HEADS.pc}\n`)
    const old = new Date(Date.now() - 61000)
    fs.utimesSync(lock, old, old)
    const healed = c.sayAs('pc', 'After the lock had grown old.')
    expect(healed.code, healed.out).toBe(0)
    expect(healed.last).toMatch(SAID('PC', 1))
    expect(fs.existsSync(lock)).toBe(false)
    expect(c.git(c.at('pc'), ['status', '--porcelain'])).toBe('')
  })

  it('gives the shapes of the page to who calls the library, and one alive entry in each stretch by the clock that is handed in', async () => {
    const c = channel()
    expect(R.pull(c.at('pc'), 'pc')).toEqual({ ok: true, err: null })
    const refused = R.say({ clone: c.at('pc'), who: 'pc', text: ' \n' })
    expect(refused).toMatchObject({ n: null, head: null, pushed: false, readBack: false, tries: 0, files: [], same: false })
    expect(refused.error).toMatch(SENTENCE)
    const said = R.say({ clone: c.at('builder'), who: 'builder', text: `One.\nRENDER PIN ${A}`, now: new Date('2026-12-02T20:34:00Z') })
    expect(said).toEqual({ n: 1, head: c.originHead(), pushed: true, readBack: true, tries: 1, error: null, files: [], same: false })
    const read = R.readAfter({ clone: c.at('pc'), who: 'builder', after: 0 })
    expect(read).toMatchObject({ open: null, faults: [], pulled: true, error: null, unsent: null })
    expect(read.entries).toEqual([{ who: 'builder', n: 1, time: WHEN, head: `## BUILDER 1, ${WHEN}`, body: `One.\nRENDER PIN ${A}`, line: 3, end: 8, lines: [`## BUILDER 1, ${WHEN}`, '', 'One.', `RENDER PIN ${A}`, '', 'END OF ENTRY 1'], index: 0, inOrder: true, controls: [{ kind: 'commit', role: 'render', sha: A }] }])
    expect(R.readAfter({ clone: c.at('builder'), who: 'pc', after: 0 })).toEqual({ entries: [], open: null, faults: [], pulled: true, error: null, unsent: null })
    expect(R.readAfter({ clone: c.at('src'), who: 'pc', after: 0 })).toMatchObject({ entries: [], pulled: false })
    expect(c.who(c.at('builder'))).toBe(`${BRANDON}|${BRANDON}`)

    let clock = Date.now()
    const at = clock
    const rounds: number[] = []
    const waited = await R.waitForBuilder({ clone: c.at('pc'), after: 1, seconds: 3540, every: 60, aliveMinutes: 30, now: () => clock, sleep: async (ms: number) => { rounds.push(ms); clock += ms } })
    expect(waited).toEqual({ code: 3, lines: [`ALIVE: PC 1 in ${c.originHead()}, pushed`, 'WAITING: no whole Builder entry after 1'], from: 0, to: 0, entries: [], stops: [] })
    expect(rounds).toHaveLength(59)
    expect(new Set(rounds)).toEqual(new Set([60000]))
    expect(clock - at).toBe(3540000)
    const log = fs.readFileSync(c.at('pc', 'relay', 'from-pc.md'), 'utf8')
    expect(R.parseLog(log, 'pc').entries.map((e: { n: number, body: string }) => [e.n, e.body])).toEqual([[1, 'ALIVE: waiting for a Builder entry after BUILDER 1.']])
    expect(c.originHead()).toBe(c.git(c.at('pc'), ['rev-parse', 'HEAD']))
    expect(c.who(c.at('pc'))).toBe(`${BRANDON}|${BRANDON}`)
    expect(c.bodyOf(c.at('pc')).split('\n')).toEqual(['PC entry 1', '', TRAILER])
    const got = await R.waitForBuilder({ clone: c.at('pc'), after: 0, seconds: 5, every: 1, aliveMinutes: 0, now: () => clock, sleep: async (ms: number) => { clock += ms } })
    expect(got).toMatchObject({ code: 0, from: 1, to: 1, stops: [] })
    expect(got.lines).toEqual([`## BUILDER 1, ${WHEN}`, '', 'One.', `RENDER PIN ${A}`, '', 'END OF ENTRY 1', '', 'NEW: BUILDER 1 to 1'])
    const none = await R.waitForBuilder({ clone: c.at('src'), after: 0 })
    expect(none.code).toBe(1)
    expect(none.lines).toHaveLength(1)
    expect(none.lines[0]).toMatch(/^FAIL: \S/)
    const failed = R.makeChannel({ repoDir: c.at('src'), tool: c.sha, repo: c.at('origin.git'), branch: BRANCH, renderBranch: 'render/test', partsBranch: 'film/test-parts', dir: c.at('again'), push: true })
    expect(failed).toMatchObject({ ok: false, head: null, pushed: false, branch: BRANCH, dir: c.at('again') })
    expect(failed.error).toMatch(/\S/)
    const made = R.makeChannel({ repoDir: c.at('src'), tool: c.sha, repo: c.at('origin.git'), branch: 'relay/second', renderBranch: 'render/test', partsBranch: 'film/test-parts', dir: c.at('second') })
    expect(made).toEqual({ ok: true, head: c.git(c.at('second'), ['rev-parse', 'HEAD']), pushed: false, branch: 'relay/second', dir: c.at('second'), error: null })
  })
})

describe('the channel held against its page: one line at a time, nothing twice, no name of the user', () => {
  it('lets lines that come at once in one clone each add its own entry, one commit for one entry', async () => {
    const c = channel()
    const bodies = ['The first of three at once.', 'The second of three at once.', 'The third of three at once.']
    const ran = await Promise.all(bodies.map((b, i) => c.later(['pc-say', '--clone', c.at('pc'), '--text', c.text(`at-once-${i}.txt`, b)])))
    for (const r of ran) expect(r.code, r.out).toBe(0)
    expect(ran.map((r) => Number(/^SAID: PC (\d+) in [0-9a-f]{40}, pushed$/.exec(r.last)?.[1])).sort()).toEqual([1, 2, 3])
    const both = await Promise.all(['The Builder, twice at once: one.', 'The Builder, twice at once: two.'].map((b, i) => c.later(['builder-say', '--clone', c.at('builder'), '--text', c.text(`builder-at-once-${i}.txt`, b)])))
    expect(both.map((r) => Number(/^SAID: BUILDER (\d+) in [0-9a-f]{40}, pushed$/.exec(r.last)?.[1])).sort()).toEqual([1, 2])
    const top = c.originHead()
    const show = (rev: string, side: string) => R.parseLog(c.git(c.at('origin.git'), ['show', `${rev}:relay/from-${side}.md`]), side)
    expect(show(top, 'pc').faults).toEqual([])
    expect(show(top, 'pc').entries.map((e: { n: number }) => e.n)).toEqual([1, 2, 3])
    expect(show(top, 'pc').entries.map((e: { body: string }) => e.body).sort()).toEqual([...bodies].sort())
    expect(show(top, 'builder').faults).toEqual([])
    expect(show(top, 'builder').entries.map((e: { n: number }) => e.n)).toEqual([1, 2])
    const commits = c.git(c.at('origin.git'), ['log', '--reverse', '--format=%H %s', top, '--', 'relay/from-pc.md']).split('\n').slice(1)
    expect(commits.map((l) => l.slice(41))).toEqual(['PC entry 1', 'PC entry 2', 'PC entry 3'])
    for (const [i, l] of commits.entries()) expect(show(l.slice(0, 40), 'pc').entries.map((e: { n: number }) => e.n)).toEqual([1, 2, 3].slice(0, i + 1))
    for (const side of ['pc', 'builder']) {
      expect(fs.existsSync(c.at(side, '.git', 'relay-say.lock'))).toBe(false)
      expect(c.git(c.at(side), ['status', '--porcelain'])).toBe('')
    }
  })

  it('adds nothing while a line that lives holds the turn, and takes a turn that was left behind', () => {
    const c = channel()
    const lock = c.at('pc', '.git', 'relay-say.lock')
    const sign = (pid: number | string) => fs.writeFileSync(path.join(lock, 'owner'), `${pid}\n`)
    fs.mkdirSync(lock)
    sign(process.pid)
    const before = c.state(c.at('pc'))
    const held = R.say({ clone: c.at('pc'), who: 'pc', text: 'Said while another line holds the turn.', patience: 600 })
    expect(held).toMatchObject({ n: null, head: null, pushed: false, readBack: false, files: [], same: false })
    expect(held.error).toMatch(new RegExp(`^Another line of the channel's tool is at work in this clone \\(process ${process.pid}\\) since \\d+ s, so nothing was added\\. Run the line again in a minute\\.$`))
    expect(c.state(c.at('pc'))).toBe(before)
    expect(fs.readFileSync(path.join(lock, 'owner'), 'utf8')).toBe(`${process.pid}\n`)

    sign(spawnSync(process.execPath, ['-e', 'console.log(process.pid)'], { encoding: 'utf8' }).stdout.trim())
    const afterDead = c.sayAs('pc', 'Said after a line that died with the turn in its hand.')
    expect(afterDead.code, afterDead.out).toBe(0)
    expect(afterDead.last).toMatch(SAID('PC', 1))
    expect(fs.existsSync(lock)).toBe(false)

    fs.mkdirSync(lock)
    sign(process.pid)
    const old = new Date(Date.now() - 16 * 60000)
    fs.utimesSync(lock, old, old)
    expect(c.sayAs('pc', 'Said after a turn that stood for 16 minutes.').last).toMatch(SAID('PC', 2))

    fs.mkdirSync(lock)
    const six = new Date(Date.now() - 6000)
    fs.utimesSync(lock, six, six)
    expect(c.sayAs('pc', 'Said after a turn that nobody signed.').last).toMatch(SAID('PC', 3))
    expect(fs.existsSync(lock)).toBe(false)
    expect(c.git(c.at('pc'), ['status', '--porcelain'])).toBe('')
  })

  it('does not add a text a second time while its entry is young, unsent or uncommitted, and adds it again after its time', () => {
    const c = channel()
    const SAME = (kind: string, n: number) => `SAME: this text is ${kind} ${n} already, and nothing was added a second time`
    const first = c.sayAs('pc', 'KICKOFF TAKEN. The tool is here.')
    expect(first.last).toMatch(SAID('PC', 1))
    const again = c.sayAs('pc', '\nKICKOFF TAKEN. The tool is here.\n\n')
    expect(again.code, again.out).toBe(0)
    expect(again.lines).toEqual([SAME('PC', 1), first.last])
    expect(c.originHead()).toBe(shaIn(first.last))

    fs.renameSync(c.at('origin.git'), c.at('away.git'))
    const kept = c.sayAs('pc', 'The second, said while origin was away.')
    expect(kept.code, kept.out).toBe(1)
    expect(kept.last).toMatch(NOT_PUSHED('PC', 2))
    const keptAgain = c.sayAs('pc', 'The second, said while origin was away.')
    expect(keptAgain.code, keptAgain.out).toBe(1)
    expect(keptAgain.lines.at(-2)).toBe(SAME('PC', 2))
    expect(keptAgain.last).toMatch(NOT_PUSHED('PC', 2))
    expect(shaIn(keptAgain.last)).toBe(shaIn(kept.last))
    fs.renameSync(c.at('away.git'), c.at('origin.git'))
    const sent = c.sayAs('pc', 'The second, said while origin was away.')
    expect(sent.code, sent.out).toBe(0)
    expect(sent.lines).toEqual([SAME('PC', 2), `SAID: PC 2 in ${shaIn(kept.last)}, pushed`])
    expect(c.originHead()).toBe(shaIn(kept.last))

    const logFile = c.at('pc', 'relay', 'from-pc.md')
    fs.appendFileSync(logFile, entry('PC', 3, 'The third, written and never committed.'))
    const loose = c.sayAs('pc', 'The third, written and never committed.')
    expect(loose.code, loose.out).toBe(0)
    expect(loose.lines.at(-2)).toBe(SAME('PC', 3))
    expect(loose.last).toMatch(SAID('PC', 3))
    expect(c.bodyOf(c.at('pc')).split('\n')).toEqual(['PC entry 3', '', TRAILER])
    expect(c.originHead()).toBe(shaIn(loose.last))

    const text = 'The third, written and never committed.'
    const afterItsTime = R.say({ clone: c.at('pc'), who: 'pc', text, now: new Date(Date.now() + 601000) })
    expect(afterItsTime).toMatchObject({ n: 4, pushed: true, readBack: true, error: null, same: false })
    const young = R.say({ clone: c.at('pc'), who: 'pc', text, now: new Date(Date.now() + 590000) })
    expect(young).toMatchObject({ n: 4, head: afterItsTime.head, pushed: true, readBack: true, error: null, same: true })
    expect(R.say({ clone: c.at('pc'), who: 'pc', text, sameWithin: 0 })).toMatchObject({ n: 5, same: false })
    expect(c.sayAs('pc', 'Another text is never the same.').last).toMatch(SAID('PC', 6))

    const go = c.sayAs('builder', 'GO render')
    expect(go.last).toMatch(SAID('BUILDER', 1))
    expect(c.sayAs('builder', 'GO render').lines).toEqual(['CONTROL: GO render', SAME('BUILDER', 1), go.last])
    const p = R.parseLog(c.git(c.at('origin.git'), ['show', `${c.originHead()}:relay/from-pc.md`]), 'pc')
    expect(p.faults).toEqual([])
    expect(p.entries.map((e: { n: number }) => e.n)).toEqual([1, 2, 3, 4, 5, 6])
    expect(c.git(c.at('pc'), ['status', '--porcelain'])).toBe('')
  })

  it('does not add a text a second time when another entry of its side came after it: every entry counts, not the last alone', () => {
    const c = channel()
    const SAME = (n: number) => `SAME: this text is PC ${n} already, and nothing was added a second time`
    const report = 'After BUILDER 2. The short test passed, and the render begins.'
    const sheet = c.text('sheet.txt', 'the sheet of the short test\n')
    fs.renameSync(c.at('origin.git'), c.at('away.git'))
    const cut = c.sayAs('pc', report, ['--files', sheet])
    expect(cut.code, cut.out).toBe(1)
    expect(cut.last).toMatch(NOT_PUSHED('PC', 1))
    fs.renameSync(c.at('away.git'), c.at('origin.git'))
    const between = c.sayAs('pc', 'ALIVE: waiting for a Builder entry after BUILDER 2.')
    expect(between.code, between.out).toBe(0)
    expect(between.last).toMatch(SAID('PC', 2))
    const again = c.sayAs('pc', report, ['--files', sheet])
    expect(again.code, again.out).toBe(0)
    expect(again.lines).toEqual(['FILE: relay/files/PC-1-sheet.txt', SAME(1), `SAID: PC 1 in ${shaIn(between.last)}, pushed`])
    expect(c.originHead()).toBe(shaIn(between.last))
    expect(fs.readdirSync(c.at('pc', 'relay', 'files'))).toEqual(['PC-1-sheet.txt'])

    const away = 'Said while origin was away, and another entry follows it.'
    fs.renameSync(c.at('origin.git'), c.at('away.git'))
    expect(c.sayAs('pc', away).last).toMatch(NOT_PUSHED('PC', 3))
    expect(c.sayAs('pc', 'The entry that follows it.').last).toMatch(NOT_PUSHED('PC', 4))
    const late = new Date(Date.now() + 601000)
    expect(R.say({ clone: c.at('pc'), who: 'pc', text: away, now: late })).toMatchObject({ n: 3, pushed: false, same: true })
    fs.renameSync(c.at('away.git'), c.at('origin.git'))
    expect(R.say({ clone: c.at('pc'), who: 'pc', text: away, now: late })).toMatchObject({ n: 3, pushed: true, readBack: true, error: null, same: true })
    expect(R.say({ clone: c.at('pc'), who: 'pc', text: away, now: late })).toMatchObject({ n: 5, pushed: true, readBack: true, error: null, same: false })
    expect(R.say({ clone: c.at('pc'), who: 'pc', text: report, now: late })).toMatchObject({ n: 6, pushed: true, readBack: true, error: null, same: false })

    const p = R.parseLog(c.git(c.at('origin.git'), ['show', `${c.originHead()}:relay/from-pc.md`]), 'pc')
    expect(p.faults).toEqual([])
    expect(p.entries.map((e: { n: number, body: string }) => [e.n, e.body])).toEqual([[1, report], [2, 'ALIVE: waiting for a Builder entry after BUILDER 2.'], [3, away], [4, 'The entry that follows it.'], [5, away], [6, report]])
    expect(c.git(c.at('pc'), ['status', '--porcelain'])).toBe('')
  })

  it('makes a log whole again that was cut short in the clone, before it adds to it', () => {
    const c = channel()
    expect(c.sayAs('pc', 'The first.').last).toMatch(SAID('PC', 1))
    expect(c.sayAs('pc', 'The second.').last).toMatch(SAID('PC', 2))
    const logFile = c.at('pc', 'relay', 'from-pc.md')
    const whole = fs.readFileSync(logFile, 'utf8')
    fs.writeFileSync(logFile, whole.slice(0, whole.indexOf('## PC 2') + 9))
    const third = c.sayAs('pc', 'The third, after the log was cut short.')
    expect(third.code, third.out).toBe(0)
    expect(third.last).toMatch(SAID('PC', 3))
    const now = fs.readFileSync(logFile, 'utf8')
    expect(now.startsWith(whole)).toBe(true)
    const p = R.parseLog(c.git(c.at('origin.git'), ['show', `${c.originHead()}:relay/from-pc.md`]), 'pc')
    expect(p.faults).toEqual([])
    expect(p.entries.map((e: { n: number, body: string }) => [e.n, e.body])).toEqual([[1, 'The first.'], [2, 'The second.'], [3, 'The third, after the log was cut short.']])
  })

  it('adds a STOP again after a GO inside its time: an entry with a control line is the same by its time only as the newest of its side', () => {
    const c = channel()
    const SAME = (n: number) => `SAME: this text is BUILDER ${n} already, and nothing was added a second time`
    const stop = c.sayAs('builder', 'STOP')
    expect(stop.code, stop.out).toBe(0)
    expect(stop.lines).toEqual(['CONTROL: STOP', stop.last])
    expect(stop.last).toMatch(SAID('BUILDER', 1))
    const stopAgain = c.sayAs('builder', 'STOP')
    expect(stopAgain.code, stopAgain.out).toBe(0)
    expect(stopAgain.lines).toEqual(['CONTROL: STOP', SAME(1), stop.last])
    const go = c.sayAs('builder', 'GO render')
    expect(go.last).toMatch(SAID('BUILDER', 2))
    expect(c.tool(['wait', '--clone', c.at('pc'), '--after', '0', '--seconds', '5', '--every', '1', '--alive-minutes', '0']).lines.slice(-2)).toEqual(['STOP: in BUILDER 1', 'NEW: BUILDER 1 to 2'])

    const third = c.sayAs('builder', 'STOP')
    expect(third.code, third.out).toBe(0)
    expect(third.lines).toEqual(['CONTROL: STOP', third.last])
    expect(third.last).toMatch(SAID('BUILDER', 3))
    expect(c.originHead()).toBe(shaIn(third.last))
    const wait = c.tool(['wait', '--clone', c.at('pc'), '--after', '2', '--seconds', '5', '--every', '1', '--alive-minutes', '0'])
    expect(wait.code, wait.out).toBe(0)
    expect(wait.lines.slice(-2)).toEqual(['STOP: in BUILDER 3', 'NEW: BUILDER 3 to 3'])
    expect(R.stoppedFor(R.builderState(fs.readFileSync(c.at('pc', 'relay', 'from-builder.md'), 'utf8')), 'render')).toEqual({ n: 3 })
    const thirdAgain = c.sayAs('builder', 'STOP')
    expect(thirdAgain.code, thirdAgain.out).toBe(0)
    expect(thirdAgain.lines).toEqual(['CONTROL: STOP', SAME(3), third.last])

    const pin = `The render's commit is cut.\nRENDER PIN ${A}\nGO render`
    const pinned = c.sayAs('builder', pin)
    expect(pinned.last).toMatch(SAID('BUILDER', 4))
    expect(c.sayAs('builder', pin).lines.slice(-2)).toEqual([SAME(4), pinned.last])
    const note = c.sayAs('builder', 'A note that holds no control line.')
    expect(note.last).toMatch(SAID('BUILDER', 5))
    const pinnedAgain = c.sayAs('builder', pin)
    expect(pinnedAgain.code, pinnedAgain.out).toBe(0)
    expect(pinnedAgain.last).toMatch(SAID('BUILDER', 6))
    expect(pinnedAgain.lines.some((l) => l.startsWith('SAME: '))).toBe(false)
    const noteAgain = c.sayAs('builder', 'A note that holds no control line.')
    expect(noteAgain.code, noteAgain.out).toBe(0)
    expect(noteAgain.lines).toEqual([SAME(5), `SAID: BUILDER 5 in ${shaIn(pinnedAgain.last)}, pushed`])

    const log = c.git(c.at('origin.git'), ['show', `${c.originHead()}:relay/from-builder.md`])
    const p = R.parseLog(log, 'builder')
    expect(p.faults).toEqual([])
    expect(p.entries.map((e: { n: number, body: string }) => [e.n, e.body])).toEqual([[1, 'STOP'], [2, 'GO render'], [3, 'STOP'], [4, pin], [5, 'A note that holds no control line.'], [6, pin]])
    const s = R.builderState(log)
    expect(s.stop).toMatchObject({ n: 3 })
    expect(s.commits.render).toMatchObject({ sha: A, n: 6 })
    expect(c.git(c.at('builder'), ['status', '--porcelain'])).toBe('')
  })

  it.skipIf(process.platform === 'win32')('says NOT READ BACK when origin took the push and does not show it, and the same line again sends the same entry', () => {
    const c = channel()
    const once = c.at('undone-once')
    fs.writeFileSync(c.at('origin.git', 'hooks', 'post-receive'), ['#!/bin/sh', `if [ -e '${once}' ]; then cat > /dev/null; exit 0; fi`, `: > '${once}'`, 'while read old new ref; do git update-ref "$ref" "$old"; done', 'exit 0', ''].join('\n'), { mode: 0o755 })
    const start = c.originHead()
    const first = c.sayAs('pc', 'KICKOFF TAKEN.')
    expect(first.code, first.out).toBe(1)
    expect(first.last).toBe(`SAID: PC 1 in ${c.git(c.at('pc'), ['rev-parse', 'HEAD'])}, NOT READ BACK: origin took the push, and the branch fetched from it afterwards does not show this commit`)
    expect(c.originHead()).toBe(start)
    const again = c.sayAs('pc', 'KICKOFF TAKEN.')
    expect(again.code, again.out).toBe(0)
    expect(again.lines).toEqual(['SAME: this text is PC 1 already, and nothing was added a second time', `SAID: PC 1 in ${shaIn(first.last)}, pushed`])
    expect(c.originHead()).toBe(shaIn(first.last))
  })

  it.skipIf(process.platform === 'win32')('says NOT READ BACK with git\'s words when the branch cannot be fetched after the push', () => {
    const real = (process.env.PATH ?? '').split(path.delimiter).map((d) => path.join(d, 'git')).find((f) => fs.existsSync(f)) ?? ''
    expect(real).not.toBe('')
    const bin = path.join(ROOT, 'bin-no-read-back')
    const armed = path.join(ROOT, 'no-read-back-armed')
    const sent = path.join(ROOT, 'no-read-back-pushed')
    fs.mkdirSync(bin, { recursive: true })
    fs.writeFileSync(path.join(bin, 'git'), ['#!/bin/sh', 'case " $* " in', `  *" push "*) if [ -e '${armed}' ]; then : > '${sent}'; fi ;;`, `  *" fetch "*) if [ -e '${sent}' ]; then rm -f '${sent}' '${armed}'; echo 'fatal: unable to access the origin: no answer' >&2; exit 128; fi ;;`, 'esac', `exec '${real}' "$@"`, ''].join('\n'), { mode: 0o755 })
    const c = channel({ PATH: `${bin}${path.delimiter}${process.env.PATH}` })
    fs.writeFileSync(armed, '')
    const first = c.sayAs('pc', 'KICKOFF TAKEN.')
    expect(first.code, first.out).toBe(1)
    expect(first.last).toBe(`SAID: PC 1 in ${c.git(c.at('pc'), ['rev-parse', 'HEAD'])}, NOT READ BACK: origin took the push, and the branch could not be fetched from it afterwards: fatal: unable to access the origin: no answer`)
    expect(c.originHead()).toBe(shaIn(first.last))
    const again = c.sayAs('pc', 'KICKOFF TAKEN.')
    expect(again.code, again.out).toBe(0)
    expect(again.lines).toEqual(['SAME: this text is PC 1 already, and nothing was added a second time', `SAID: PC 1 in ${shaIn(first.last)}, pushed`])
  })

  it('lets no name of the user leave the PC: in an entry, in a text file and in the name of a file', () => {
    const c = channel()
    const home = 'C:\\Users\\Case Name'
    const body = ['The film lies in C:\\Users\\Case Name\\Videos\\out and in c:/users/case name/videos.', 'The machine and its user: DESKTOP-1\\Case Name.', 'The render folder is C:\\render\\snow-globe-4k.'].join('\n')
    const said = R.say({ clone: c.at('pc'), who: 'pc', text: body, home })
    expect(said).toMatchObject({ n: 1, pushed: true, readBack: true, error: null })
    const pcLog = () => c.git(c.at('origin.git'), ['show', `${c.originHead()}:relay/from-pc.md`])
    expect(R.parseLog(pcLog(), 'pc').entries[0].body).toBe(['The film lies in ~\\Videos\\out and in ~/videos.', 'The machine and its user: DESKTOP-1\\~.', 'The render folder is C:\\render\\snow-globe-4k.'].join('\n'))

    const report = c.text('report.txt', 'Chrome keeps its profile in C:\\Users\\Case Name\\AppData\\Local.\n')
    const sheet = c.text('Case Name sheet.txt', 'A sheet that names nobody.\n')
    const withFiles = R.say({ clone: c.at('pc'), who: 'pc', text: 'Two files.', files: [report, sheet], home })
    expect(withFiles).toMatchObject({ n: 2, pushed: true, files: ['relay/files/PC-2-report.txt', 'relay/files/PC-2-user-sheet.txt'] })
    expect(fs.readFileSync(c.at('pc', 'relay', 'files', 'PC-2-report.txt'), 'utf8')).toBe('Chrome keeps its profile in ~\\AppData\\Local.\n')
    expect(fs.readFileSync(c.at('pc', 'relay', 'files', 'PC-2-user-sheet.txt'), 'utf8')).toBe('A sheet that names nobody.\n')

    const state = c.state(c.at('pc'))
    for (const enc of ['utf8', 'utf16le'] as const) {
      const bin = c.at(`sheet-${enc}.bin`)
      fs.writeFileSync(bin, Buffer.concat([Buffer.from([0xff, 0xd8, 0x00, 0x80]), Buffer.from('c:\\users\\CASE NAME\\x.png', enc), Buffer.from([0x00, 0xff])]))
      const refused = R.say({ clone: c.at('pc'), who: 'pc', text: 'A file that names the folder.', files: [bin], home })
      expect(refused).toMatchObject({ n: null, pushed: false, files: [] })
      expect(refused.error).toBe(`The file ${bin} names the folder of the user and is no plain text in UTF-8, so the tool cannot write ~ in its place. Send a copy that does not name it.`)
    }
    expect(c.state(c.at('pc'))).toBe(state)
    const bytes = Buffer.from([0xff, 0xd8, 0x00, 0x80, 0x01])
    fs.writeFileSync(c.at('clean.bin'), bytes)
    expect(R.say({ clone: c.at('pc'), who: 'pc', text: 'A file that names nothing.', files: [c.at('clean.bin')], home })).toMatchObject({ n: 3, files: ['relay/files/PC-3-clean.bin'] })
    expect(fs.readFileSync(c.at('pc', 'relay', 'files', 'PC-3-clean.bin')).equals(bytes)).toBe(true)

    const asked = R.say({ clone: c.at('builder'), who: 'builder', text: 'Is the film in C:\\Users\\Case Name\\Videos?', home })
    expect(asked).toMatchObject({ n: 1, pushed: true })
    expect(c.git(c.at('origin.git'), ['show', `${c.originHead()}:relay/from-builder.md`])).toContain('Is the film in C:\\Users\\Case Name\\Videos?')
    expect(pcLog().toLowerCase()).not.toContain('case name')
    expect(c.git(c.at('origin.git'), ['ls-tree', '-r', '--name-only', c.originHead()]).toLowerCase()).not.toContain('case')
  })

  it('tells the Builder how old the last entry of the PC is', () => {
    const c = channel()
    expect(c.tool(['pc-read', '--clone', c.at('builder'), '--after', '0']).lines).toEqual(['AGE: the PC has written no entry yet', 'READ: no PC entry after 0'])
    expect(R.lastEntry(c.at('builder'), 'pc')).toEqual({ n: 0, minutes: null })
    expect(c.sayAs('pc', 'The first.').last).toMatch(SAID('PC', 1))
    const read = c.tool(['pc-read', '--clone', c.at('builder'), '--after', '0'])
    expect(read.lines.slice(-2)).toEqual(['AGE: PC 1, the last entry of the PC, was committed 0 minutes ago', 'READ: PC 1 to 1'])
    const at = Number(c.git(c.at('builder'), ['log', '-1', '--format=%ct', '--', 'relay/from-pc.md'])) * 1000
    expect(R.lastEntry(c.at('builder'), 'pc', at + 61000)).toEqual({ n: 1, minutes: 1 })
    expect(R.lastEntry(c.at('builder'), 'pc', at + 47 * 60000 + 59000)).toEqual({ n: 1, minutes: 47 })
    expect(R.lastEntry(c.at('builder'), 'pc', at - 5000)).toEqual({ n: 1, minutes: 0 })
    expect(c.tool(['builder-read', '--clone', c.at('pc'), '--after', '0']).lines).toEqual(['READ: no BUILDER entry after 0'])
  })
})
