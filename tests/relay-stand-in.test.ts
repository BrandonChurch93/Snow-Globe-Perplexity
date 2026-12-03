// @vitest-environment node
// The stand in for the PC reads the lines it runs out of the two texts of the channel and acts on what the waiting
// line prints. Here: how it reads them. That it gets through a whole channel is proven by the rehearsal.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { callsOf, clock, controlsIn, linesUnder, parseArgs, parts, readWait, TAKES, words } from '../tools/relay/stand-in.mjs'

const rel = (...p: string[]) => path.resolve(...p)
const kickoff = fs.readFileSync(rel('tools', 'relay', 'KICKOFF.md'), 'utf8')
const page = fs.readFileSync(rel('tools', 'relay', 'README.md'), 'utf8')
const sha = 'b'.repeat(40)

describe('the stand in for the PC: the lines of the two texts on this machine', () => {
  it('takes every line it runs out of the texts, under the headings the page has', () => {
    const first = linesUnder(kickoff, '-', 1)
    expect(first).toHaveLength(8)
    expect(first[0]).toBe('New-Item -ItemType Directory -Force C:\\render\\snow-globe-4k\\notes')
    expect(first[1]).toBe('git clone -c core.autocrlf=false --branch {{RELAY_BRANCH}} --single-branch {{REPO}} C:\\render\\snow-globe-4k\\relay')
    const alone = 'What you do on the kickoff alone'
    expect(linesUnder(page, alone, 1)).toEqual(['node C:\\render\\snow-globe-4k\\tool\\tools\\relay-doctor.mjs --folder C:\\render\\snow-globe-4k'])
    expect(linesUnder(page, alone, 2)[0]).toMatch(/relay\.mjs pc-say --clone \S+ --text \S+doctor\.txt$/)
    const film = linesUnder(page, alone, 3)
    expect(film).toHaveLength(9)
    expect(film[3]).toBe('git -C C:\\render\\snow-globe-4k\\film fetch --depth 1 origin {{TOOL_COMMIT}}')
    expect(film[5]).toMatch(/^Set-Location C:\\render\\snow-globe-4k\\film; npm\.cmd ci /)
    expect(film[6]).toBe('Set-Location C:\\render\\snow-globe-4k\\film; npm.cmd run build --cache C:\\render\\snow-globe-4k\\programs\\npm-cache')
    expect(film[7]).toBe('Get-Content C:\\render\\snow-globe-4k\\film\\dist\\build.json')
    expect(film[8]).toBe('git -C C:\\render\\snow-globe-4k\\film status --porcelain')
    const send = linesUnder(page, alone, 4)
    expect(send).toHaveLength(4)
    for (const l of send) expect(l).toContain('C:\\render\\snow-globe-4k\\send')
    expect(() => linesUnder(page, alone, 5)).toThrow('has no block 5 under')
    expect(linesUnder(page, 'To write an entry', 1)[0]).toMatch(/relay\.mjs pc-say --clone \S+ --text \S+entry\.txt$/)
    expect(linesUnder(page, 'To wait', 1)[0]).toMatch(/relay\.mjs wait --clone \S+ --after N$/)
    const named = 'When a Builder entry names a commit'
    for (const [n, folder, filter] of [[1, 'film', ''], [2, 'tool', ' --filter=blob:none'], [3, 'send', ' --filter=blob:none']] as const) {
      expect(linesUnder(page, named, n)).toEqual([
        `git -C C:\\render\\snow-globe-4k\\${folder} fetch --depth 1${filter} origin <the 40 characters>`,
        `git -C C:\\render\\snow-globe-4k\\${folder} checkout --detach <the 40 characters>`])
    }
    expect(() => linesUnder(page, named, 4)).toThrow('has no block 4 under')
    expect(linesUnder(page, 'If the tool itself fails', 1)[0]).toMatch(/^\$env:GIT_TERMINAL_PROMPT='0'; \$env:GCM_INTERACTIVE='Never'; git -C \S+ -c credential\.interactive=never fetch --quiet origin \{\{RELAY_BRANCH\}\}; git .* FETCH_HEAD$/)
    expect(linesUnder(page, 'After a restart of yourself', 1)[0]).toMatch(/^Get-CimInstance Win32_Process /)
    expect(page).toContain('`cd` for `Set-Location`, `npm` for `npm.cmd` and `cat` for `Get-Content`')
    expect(page).toContain('ps -ax -o pid=,command= | grep render/snow-globe-4k')
    expect(() => linesUnder(page, 'No such heading', 1)).toThrow('has no block 1 under "No such heading"')
  })

  it('brings a line to this machine by the rule of the page: the folder for the Windows folder, / for \\', () => {
    expect(words('node C:\\render\\snow-globe-4k\\tool\\tools\\relay.mjs wait --clone C:\\render\\snow-globe-4k\\relay --after 3', '/tmp/pc')).toEqual(
      ['node', '/tmp/pc/tool/tools/relay.mjs', 'wait', '--clone', '/tmp/pc/relay', '--after', '3'])
    expect(words('git -C C:\\render\\snow-globe-4k\\film checkout --detach ' + sha, '/tmp/pc')).toEqual(['git', '-C', '/tmp/pc/film', 'checkout', '--detach', sha])
    expect(words('git -C C:\\render\\snow-globe-4k\\relay commit --quiet -m "pc entry"', '/x')).toEqual(['git', '-C', '/x/relay', 'commit', '--quiet', '-m', 'pc entry'])
    expect(words('git -c "user.name=Brandon Church" log -1 --format="%H %s" -- relay/from-pc.md', '/x')).toEqual(['git', '-c', 'user.name=Brandon Church', 'log', '-1', '--format=%H %s', '--', 'relay/from-pc.md'])
    expect(words('', '/x')).toEqual([])
  })

  it('parts a line at each ; outside quotes and reads $env:, Set-Location, npm.cmd and Get-Content by the rule for the Mac', () => {
    expect(parts(`a 'b; c'; d "e; f" ;; g`)).toEqual([`a 'b; c'`, 'd "e; f"', 'g'])
    expect(callsOf('Set-Location C:\\render\\snow-globe-4k\\film; npm.cmd ci --no-audit --cache C:\\render\\snow-globe-4k\\programs\\npm-cache', '/pc')).toEqual(
      { env: {}, cwd: '/pc/film', calls: [['npm', 'ci', '--no-audit', '--cache', '/pc/programs/npm-cache']] })
    expect(callsOf('Get-Content C:\\render\\snow-globe-4k\\film\\dist\\build.json', '/pc')).toEqual({ env: {}, cwd: undefined, calls: [['cat', '/pc/film/dist/build.json']] })
    const reading = callsOf(linesUnder(page, 'If the tool itself fails', 1)[0], '/pc')
    expect(reading.env).toEqual({ GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' })
    expect(reading.cwd).toBeUndefined()
    expect(reading.calls).toHaveLength(2)
    expect(reading.calls[0]).toEqual(['git', '-C', '/pc/relay', '-c', 'credential.interactive=never', 'fetch', '--quiet', 'origin', '{{RELAY_BRANCH}}'])
    expect(reading.calls[1].slice(0, 5)).toEqual(['git', '-C', '/pc/relay', '-c', 'user.name=Brandon Church'])
    expect(reading.calls[1].slice(-5)).toEqual(['-m', 'Merge the other side of the channel', '-m', 'Co-authored-by: Perplexity <noreply@perplexity.ai>', 'FETCH_HEAD'])
    for (const l of [...linesUnder(page, 'What you do on the kickoff alone', 3), ...linesUnder(page, 'What you do on the kickoff alone', 4)]) {
      const { calls } = callsOf(l, '/pc')
      expect(calls).toHaveLength(1)
      expect(['git', 'npm', 'cat']).toContain(calls[0][0])
      expect(calls[0].join(' ')).not.toMatch(/C:|\\|Set-Location|npm\.cmd|Get-Content/)
    }
  })

  it('writes the time with its seconds, as the page asks for the first line of an entry', () => {
    expect(clock(new Date(2026, 11, 2, 17, 40, 12))).toBe('5:40:12 PM')
    expect(clock(new Date(2026, 11, 2, 0, 0, 5))).toBe('12:00:05 AM')
    expect(clock(new Date(2026, 11, 2, 12, 0, 0))).toBe('12:00:00 PM')
    expect(clock(new Date(2026, 11, 2, 9, 7, 3))).toBe('9:07:03 AM')
    expect(clock()).toMatch(/^([1-9]|1[0-2]):[0-5][0-9]:[0-5][0-9] (AM|PM)$/)
  })

  it('knows its own switches and no others', () => {
    expect(TAKES).toEqual(['root', 'repo', 'branch', 'tool', 'doctor', 'wait', 'programs', 'minutes'])
    expect(parseArgs(['--root', '/r', '--repo', 'x', '--branch', 'b', '--tool', sha]).got).toEqual({ root: '/r', repo: 'x', branch: 'b', tool: sha })
    expect(parseArgs(['--root', '/r', '--speed', '2']).error).toContain('it does not know --speed')
    expect(parseArgs(['--root', '/r', '--repo', 'x', '--branch', 'b']).error).toBe('the stand in needs --tool')
    expect(parseArgs(['--root', '/r', '--repo', 'x', '--branch', 'b', '--tool', 'abc']).error).toBe('--tool is a commit by its 40 characters')
    expect(parseArgs(['--root', '/a b', '--repo', 'x', '--branch', 'b', '--tool', sha]).error).toContain('a folder with no space in its path')
    expect(parseArgs(['--root', '/r', '--repo', 'x', '--branch', 'b', '--tool', sha, '--programs', 'leave-out']).got?.programs).toBe('leave-out')
    expect(parseArgs(['--root', '/r', '--repo', 'x', '--branch', 'b', '--tool', sha, '--programs', 'half']).error).toBe('--programs takes leave-out and nothing else')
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
