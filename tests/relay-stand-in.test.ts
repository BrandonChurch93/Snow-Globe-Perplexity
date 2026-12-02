// @vitest-environment node
// The stand in for the PC reads the lines it runs out of the two texts of the channel and acts on what the waiting
// line prints. Here: how it reads them. That it gets through a whole channel is proven by the rehearsal.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { controlsIn, linesUnder, parseArgs, readWait, TAKES, words } from '../tools/relay/stand-in.mjs'

const rel = (...p: string[]) => path.resolve(...p)
const kickoff = fs.readFileSync(rel('tools', 'relay', 'KICKOFF.md'), 'utf8')
const page = fs.readFileSync(rel('tools', 'relay', 'README.md'), 'utf8')
const sha = 'b'.repeat(40)

describe('the stand in for the PC: the lines of the two texts on this machine', () => {
  it('takes every line it runs out of the texts, under the headings the page has', () => {
    expect(linesUnder(kickoff, '-', 1)).toHaveLength(7)
    expect(linesUnder(page, 'What you do on the kickoff alone', 1)).toHaveLength(1)
    expect(linesUnder(page, 'What you do on the kickoff alone', 2)[0]).toMatch(/relay\.mjs pc-say --clone \S+ --text \S+doctor\.txt$/)
    expect(linesUnder(page, 'To write an entry', 1)[0]).toMatch(/relay\.mjs pc-say --clone \S+ --text \S+entry\.txt$/)
    expect(linesUnder(page, 'To wait', 1)[0]).toMatch(/relay\.mjs wait --clone \S+ --after N$/)
    const commit = linesUnder(page, 'When a Builder entry names a commit', 1)
    expect(commit).toHaveLength(5)
    expect(commit[3]).toMatch(/fetch --depth 1 origin <the 40 characters>$/)
    expect(commit[4]).toMatch(/checkout --detach <the 40 characters>$/)
    for (const l of commit) expect(l).toContain('C:\\render\\snow-globe-4k\\film')
    expect(() => linesUnder(page, 'No such heading', 1)).toThrow('has no block 1 under "No such heading"')
  })

  it('brings a line to this machine by the rule of the page: the folder for the Windows folder, / for \\', () => {
    expect(words('node C:\\render\\snow-globe-4k\\tool\\tools\\relay.mjs wait --clone C:\\render\\snow-globe-4k\\relay --after 3', '/tmp/pc')).toEqual(
      ['node', '/tmp/pc/tool/tools/relay.mjs', 'wait', '--clone', '/tmp/pc/relay', '--after', '3'])
    expect(words('git -C C:\\render\\snow-globe-4k\\film checkout --detach ' + sha, '/tmp/pc')).toEqual(['git', '-C', '/tmp/pc/film', 'checkout', '--detach', sha])
    expect(words('git -C C:\\render\\snow-globe-4k\\relay commit --quiet -m "pc entry"', '/x')).toEqual(['git', '-C', '/x/relay', 'commit', '--quiet', '-m', 'pc entry'])
  })

  it('knows its own switches and no others', () => {
    expect(TAKES).toEqual(['root', 'repo', 'branch', 'tool', 'doctor', 'wait', 'minutes'])
    expect(parseArgs(['--root', '/r', '--repo', 'x', '--branch', 'b', '--tool', sha]).got).toEqual({ root: '/r', repo: 'x', branch: 'b', tool: sha })
    expect(parseArgs(['--root', '/r', '--speed', '2']).error).toContain('it does not know --speed')
    expect(parseArgs(['--root', '/r', '--repo', 'x', '--branch', 'b']).error).toBe('the stand in needs --tool')
    expect(parseArgs(['--root', '/r', '--repo', 'x', '--branch', 'b', '--tool', 'abc']).error).toBe('--tool is a commit by its 40 characters')
    expect(parseArgs(['--root', '/a b', '--repo', 'x', '--branch', 'b', '--tool', sha]).error).toContain('a folder with no space in its path')
    const r = spawnSync(process.execPath, [rel('tools', 'relay', 'stand-in.mjs'), '--speed', '2'], { encoding: 'utf8' })
    expect(r.status).toBe(2)
    expect(r.stdout.trim().split('\n')).toHaveLength(1)
  })
})

describe('the stand in for the PC: what the waiting line printed', () => {
  const printed = [
    'AWAKE: nothing is asked of this system',
    '## BUILDER 2, 1:34 PM Mountain, December 2',
    '',
    'Take the new tool.',
    `TOOL COMMIT ${sha}`,
    '',
    'END OF ENTRY 2',
    '## BUILDER 3, 1:36 PM Mountain, December 2',
    '',
    'STOP',
    '',
    'END OF ENTRY 3',
    'STOP: in BUILDER 3',
    'NEW: BUILDER 2 to 3',
    '',
  ].join('\r\n')

  it('reads the last line, the whole entries above it and the STOP lines', () => {
    const r = readWait(printed)
    expect(r.last).toBe('NEW: BUILDER 2 to 3')
    expect([r.from, r.to, r.waiting]).toEqual([2, 3, false])
    expect(r.entries.map((e) => e.n)).toEqual([2, 3])
    expect(r.stops).toEqual([3])
    expect(controlsIn(r.entries[0].body)).toEqual([{ kind: 'TOOL COMMIT', sha }])
    expect(controlsIn(r.entries[1].body)).toEqual([{ kind: 'STOP' }])
  })

  it('reads a wait that ended with nothing new, and takes no entry that has no end line', () => {
    const waiting = readWait('AWAKE: x\nWAITING: no whole Builder entry after 3\n')
    expect([waiting.waiting, waiting.to, waiting.entries.length]).toEqual([true, 0, 0])
    const half = readWait(`## BUILDER 4, now\n\nRENDER PIN ${sha}\nNOT WHOLE: BUILDER 4 at line 30\nWAITING: no whole Builder entry after 3\n`)
    expect(half.entries).toEqual([])
    expect(half.waiting).toBe(true)
    const aside = readWait(`AWAKE: x\nALIVE: PC 4 in ${sha}, pushed\n## BUILDER 9, now\n\nSTOP\n\nEND OF ENTRY 9\n\nOUT OF ORDER: BUILDER 9 at line 30 does not follow BUILDER 3: it is out of order and not acted on.\nSTOP: in BUILDER 9\nWAITING: no whole Builder entry after 3\n`)
    expect([aside.waiting, aside.to, aside.stops, aside.entries.map((e) => e.n)]).toEqual([true, 0, [9], [9]])
  })

  it('takes a line as a control only when it is that line whole', () => {
    expect(controlsIn([`RENDER PIN ${sha}`, `  SEND TOOLS ${sha}  `, 'GO render', 'THE JOB IS DONE'])).toEqual([
      { kind: 'RENDER PIN', sha }, { kind: 'SEND TOOLS', sha }, { kind: 'GO', step: 'render' }, { kind: 'THE JOB IS DONE' }])
    expect(controlsIn(['RENDER PIN abc', `RENDER PIN ${sha.toUpperCase()}`, 'please STOP', 'THE JOB IS DONE.', 'GO Render', `the RENDER PIN ${sha}`])).toEqual([])
  })
})
