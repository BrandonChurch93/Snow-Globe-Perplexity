// @vitest-environment node
// Stage zero on the hosted Windows machine: the lines are taken out of the two texts as they stand, and the
// verdict of the job is PASS only when every wanted line ran as wanted and the flow reached its end.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { blocksOf, fillFrom, pick } from '../.github/handoff-proof/stage-zero-lines.mjs'

const rel = (...p: string[]) => path.resolve(...p)
const kickoff = fs.readFileSync(rel('tools', 'relay', 'KICKOFF.md'), 'utf8')
const readme = fs.readFileSync(rel('tools', 'relay', 'README.md'), 'utf8')
const yml = fs.readFileSync(rel('.github', 'workflows', 'handoff-proof.yml'), 'utf8')
const flow = fs.readFileSync(rel('.github', 'handoff-proof', 'stage-zero.ps1'), 'utf8')
const channelFlow = fs.readFileSync(rel('.github', 'handoff-proof', 'stage-zero-channel.ps1'), 'utf8')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stage zero '))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe('the lines of stage zero, out of the two texts', () => {
  const env = { STAGE_ZERO_REPO: 'https://example.invalid/film.git', STAGE_ZERO_RELAY_BRANCH: 'relay/x', STAGE_ZERO_TOOL_COMMIT: 'a'.repeat(40) }

  it('reads the one block of the kickoff as eight lines and fills what the channel fills', () => {
    const lines = pick(kickoff, '-', 1).map((l) => fillFrom(l, env))
    expect(lines).toEqual([
      'New-Item -ItemType Directory -Force C:\\render\\snow-globe-4k\\notes',
      'git clone -c core.autocrlf=false --branch relay/x --single-branch https://example.invalid/film.git C:\\render\\snow-globe-4k\\relay',
      'git init C:\\render\\snow-globe-4k\\tool',
      'git -C C:\\render\\snow-globe-4k\\tool config core.autocrlf false',
      'git -C C:\\render\\snow-globe-4k\\tool remote add origin https://example.invalid/film.git',
      'git -C C:\\render\\snow-globe-4k\\tool sparse-checkout set tools',
      `git -C C:\\render\\snow-globe-4k\\tool fetch --depth 1 --filter=blob:none origin ${'a'.repeat(40)}`,
      `git -C C:\\render\\snow-globe-4k\\tool checkout --detach ${'a'.repeat(40)}`,
    ])
    expect(blocksOf(kickoff).filter((b) => b.lang === 'powershell')).toHaveLength(1)
    expect(() => fillFrom('{{REPO}}', {})).toThrow('{{REPO}} has no value')
    expect(() => pick(kickoff, '-', 2)).toThrow('no powershell block 2')
    expect(() => blocksOf('# a\n```powershell\nnode x\n')).toThrow('is not closed')
  })

  it('finds under their headings the lines the flow runs, and the flow names those headings', () => {
    const doctor = pick(readme, 'What you do on the kickoff alone', 1)
    expect(doctor).toEqual(['node C:\\render\\snow-globe-4k\\tool\\tools\\relay-doctor.mjs --folder C:\\render\\snow-globe-4k'])
    const node = pick(readme, 'If Node is missing or too old', 1)
    expect(node).toHaveLength(5)
    expect(node[1]).toBe('curl.exe -fsSL --retry 3 -o C:\\render\\snow-globe-4k\\programs\\node.zip https://nodejs.org/dist/v22.23.5/node-v22.23.5-win-x64.zip')
    expect(node[2]).toContain("-eq '4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3')")
    expect(node[4]).toBe('C:\\render\\snow-globe-4k\\programs\\node-v22.23.5-win-x64\\node.exe --version')
    for (const heading of ['What you do on the kickoff alone', 'If Node is missing or too old']) expect(flow, heading).toContain(`'${heading}'`)
    // the words that put the Node of the folder on the path of a line with npm.cmd, which the flow reads out of the page
    expect(readme).toMatch(/`\$env:Path = 'C:\\render\\snow-globe-4k\\programs\\node-v22\.23\.5-win-x64;' \+ \$env:Path;`/)
    expect(flow).toContain("Line 'npm-by-the-node-of-the-folder' '0'")
    // the Mac's lines name the same version, and its sum stands in the page
    const mac = pick(readme, 'On the Mac, the fallback', 1, 'bash')
    expect(mac[1]).toContain('https://nodejs.org/dist/v22.23.5/node-v22.23.5-darwin-arm64.tar.gz')
    expect(readme).toContain('e7131995759b61a0170b646010d2ad35a5d37b4cb0d471f3e8317eac6f742f3d')
    // every line the page gives Claude Code keeps to the folder
    for (const b of blocksOf(readme).filter((x) => x.lang === 'powershell')) {
      for (const l of b.lines.filter((x) => x.trim())) expect(l, l).toContain('C:\\render\\snow-globe-4k\\')
    }
  })

  it('finds the programs of the render as nine lines and four, with the commit of the kickoff whole in the first', () => {
    const fill = (l: string) => fillFrom(l, env)
    const film = pick(readme, 'What you do on the kickoff alone', 3).map(fill)
    expect(film).toEqual([
      'git init C:\\render\\snow-globe-4k\\film',
      'git -C C:\\render\\snow-globe-4k\\film config core.autocrlf false',
      'git -C C:\\render\\snow-globe-4k\\film remote add origin https://example.invalid/film.git',
      `git -C C:\\render\\snow-globe-4k\\film fetch --depth 1 origin ${'a'.repeat(40)}`,
      `git -C C:\\render\\snow-globe-4k\\film checkout --detach ${'a'.repeat(40)}`,
      'Set-Location C:\\render\\snow-globe-4k\\film; npm.cmd ci --no-audit --no-fund --cache C:\\render\\snow-globe-4k\\programs\\npm-cache',
      'Set-Location C:\\render\\snow-globe-4k\\film; npm.cmd run build --cache C:\\render\\snow-globe-4k\\programs\\npm-cache',
      'Get-Content C:\\render\\snow-globe-4k\\film\\dist\\build.json',
      'git -C C:\\render\\snow-globe-4k\\film status --porcelain',
    ])
    expect(pick(readme, 'What you do on the kickoff alone', 4).map(fill)).toEqual([
      'git init C:\\render\\snow-globe-4k\\send',
      'git -C C:\\render\\snow-globe-4k\\send config core.autocrlf false',
      'git -C C:\\render\\snow-globe-4k\\send remote add origin https://example.invalid/film.git',
      'git -C C:\\render\\snow-globe-4k\\send sparse-checkout set tools',
    ])
    // the mark the eighth line must print is the engine mark of the kickoff, and the flow wants the same
    expect(kickoff).toContain('engine mark 62116dac6f36b935')
    expect(readme).toContain('The eighth line must print `{"engineHash":"62116dac6f36b935"}`')
    expect(flow).toContain('\\{"engineHash":"62116dac6f36b935"\\}')
    const asked = [...flow.matchAll(/Lines-Of '([^']+)' (\d+) (\d+)/g)].map((m) => ({ heading: m[1], block: Number(m[2]), count: Number(m[3]) }))
    expect(asked.map((a) => `${a.heading} ${a.block}`)).toEqual(['What you do on the kickoff alone 1', 'What you do on the kickoff alone 3', 'What you do on the kickoff alone 4', 'If Node is missing or too old 1', 'What you do on the kickoff alone 1'])
    for (const a of asked) expect(pick(readme, a.heading, a.block), a.heading).toHaveLength(a.count)
  })

  it('prints the lines as a command, and ends with 1 when a name has no value', () => {
    const tool = rel('.github', 'handoff-proof', 'stage-zero-lines.mjs')
    const good = spawnSync(process.execPath, [tool, rel('tools', 'relay', 'KICKOFF.md'), '-', '1'], { encoding: 'utf8', env: { ...process.env, ...env } })
    expect(good.status).toBe(0)
    expect(good.stdout.trim().split('\n')).toHaveLength(8)
    const bare = { ...process.env }
    for (const k of Object.keys(bare)) if (k.startsWith('STAGE_ZERO_')) delete bare[k]
    const bad = spawnSync(process.execPath, [tool, rel('tools', 'relay', 'KICKOFF.md'), '-', '1'], { encoding: 'utf8', env: bare })
    expect(bad.status).toBe(1)
    expect(bad.stderr).toContain('has no value')
  })
})

describe('the verdict of the stage zero job', () => {
  const tool = rel('.github', 'handoff-proof', 'stage-zero-verdict.mjs')
  const row = (name: string, code: string, want: string, ok: string, last = '') => [name, `line of ${name}`, code, want, ok, '1', last, ''].join('\t')
  const run = (rows: string[], notes: string[], expected = 'kickoff-1,doctor') => {
    const out = fs.mkdtempSync(path.join(tmp, 'job '))
    if (rows.length) fs.writeFileSync(path.join(out, 'results.tsv'), rows.join('\n') + '\n')
    if (notes.length) fs.writeFileSync(path.join(out, 'notes.txt'), notes.join('\n') + '\n')
    const r = spawnSync(process.execPath, [tool, out, 'windows-stage-zero', expected], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: path.join(out, 'summary.md') } })
    return { status: r.status, verdict: fs.readFileSync(path.join(out, 'verdict.txt'), 'utf8'), summary: fs.readFileSync(path.join(out, 'summary.md'), 'utf8') }
  }
  const good = [row('kickoff-1', '0', '0', 'yes'), row('doctor', '1', '1', 'yes', 'FAIL: this machine draws in software')]
  const end = 'the flow ran to its end'

  it('is PASS when every wanted line ran as wanted and the flow reached its end, and says what a run left out', () => {
    const r = run(good, ['NOT RUN: line 2 of the kickoff', end])
    expect(r.status).toBe(0)
    expect(r.verdict).toContain('VERDICT: PASS, MEASURED 2 lines ran as wanted, 1 left out by this run (see NOT RUN in the notes)')
    expect(r.verdict.trim().split('\n').at(-1)).toBe('===== END OF VERDICT of windows-stage-zero =====')
    expect(r.summary.split('\n')[0]).toBe('### windows-stage-zero: PASS')
    expect(run(good, [end]).verdict).toContain('VERDICT: PASS, MEASURED 2 lines ran as wanted\n')
  })

  it('is FAIL for a wrong exit code, a line that never ran, a note of a problem, and a flow that did not end', () => {
    const wrong = run([good[0], row('doctor', '0', '1', 'no', 'PASS: all is there')], [end])
    expect(wrong.status).toBe(1)
    expect(wrong.verdict).toContain('  - doctor: MEASURED exit 0, STATED wanted 1 (PASS: all is there)')
    expect(wrong.summary.split('\n')[0]).toMatch(/^### windows-stage-zero: FAIL\. The first failing line: doctor: /)
    expect(run([good[0]], [end]).verdict).toContain('  - doctor: never ran (the job stopped before it)')
    expect(run(good, ['PROBLEM: the doctor left its profile', end]).verdict).toContain('  - the doctor left its profile')
    const cut = run(good, [])
    expect(cut.status).toBe(1)
    expect(cut.verdict).toContain('  - the flow did not run to its end')
    const none = run([], [])
    expect(none.verdict).toContain('  - no command results were recorded')
    expect(none.verdict).toContain('VERDICT: FAIL, MEASURED 4 problems:')
  })
})

describe('the stage zero job in the workflow', () => {
  const code = yml.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')
  const jobNames = [...code.matchAll(/\n  ([a-z-]+):\n    name: /g)].map((m) => m[1])
  const jobOf = (name: string) => {
    const next = jobNames[jobNames.indexOf(name) + 1]
    return code.slice(code.indexOf(`\n  ${name}:\n`), next ? code.indexOf(`\n  ${next}:\n`) : undefined)
  }
  const job = jobOf('stage-zero')

  it('runs only when it is asked for by name, and then no other job of the proof runs', () => {
    expect(jobNames).toContain('stage-zero')
    expect(jobNames.at(-1)).toBe('verdicts')
    // the cases of the sending run beside the job that sends, at its word; every other job has a word of its own
    for (const name of jobNames.slice(0, -1)) expect(jobOf(name), name).toContain(`\n    if: \${{ inputs.only == '${name === 'send-cases' ? 'send' : name}' }}\n`)
    expect(code.slice(0, code.indexOf('\njobs:\n'))).not.toMatch(/\n  (push|schedule|pull_request)/)
  })

  it('is given no token and no leave to write, and wants every line the flow runs', () => {
    expect(job).not.toMatch(/token|TOKEN|permissions|contents: write|secrets/)
    const wanted = (/\n      PROOF_EXPECT: (.*)/.exec(job)?.[1] ?? '').split(',')
    const ran = [...flow.matchAll(/\bLine ['"]([a-z0-9$-]+)['"]/g)].map((m) => m[1])
    expect(ran).toContain('kickoff-$i')
    expect(new Set(ran).size).toBe(ran.length)
    const names = [...ran.filter((n) => n !== 'kickoff-$i'), ...[1, 3, 4, 5, 6, 7, 8].map((n) => `kickoff-${n}`)].sort()
    expect([...wanted].sort()).toEqual(names)
    expect(flow.trimEnd().split('\n').slice(-2)).toEqual(["Note 'the flow ran to its end'", 'exit 0'])
  })

  it('runs the channel only when the run names a channel branch, and then wants its lines too', () => {
    expect(flow).toContain("if ($env:PROOF_RELAY) { . (Join-Path $Help 'stage-zero-channel.ps1') } else { Step-Doctor; Step-Programs }")
    expect(job).toContain('"$PROOF_EXPECT${PROOF_RELAY:+,$PROOF_EXPECT_RELAY}"')
    const wanted = (/\n      PROOF_EXPECT_RELAY: (.*)/.exec(job)?.[1] ?? '').split(',')
    const ran = [...channelFlow.matchAll(/\bLine ['"]([a-z0-9-]+)['"]/g)].map((m) => m[1])
    expect(new Set(ran).size).toBe(ran.length)
    expect([...wanted].sort()).toEqual(['kickoff-2', ...ran].sort())
    expect(channelFlow).not.toMatch(/\\\\/)
  })

  it('takes every line of Claude Code out of the page, under headings the page has, with the count the flow expects', () => {
    const asked = [...channelFlow.matchAll(/Page-Line '([^']+)' (\d+) (\S+) (\d+)/g)].map((m) => ({ heading: m[1], block: Number(m[2]), count: Number(m[4]) }))
    expect(asked.map((a) => `${a.heading} ${a.block}`)).toEqual([
      'To write an entry 1',
      'To wait 1',
      'What you do on the kickoff alone 2',
      'After a restart of yourself 1',
      'When a Builder entry names a commit 1',
      'When a Builder entry names a commit 2',
      'When a Builder entry names a commit 3',
      'If the tool itself fails 1',
      'If the tool itself fails 2',
    ])
    for (const a of asked) expect(pick(readme, a.heading, a.block), a.heading).toHaveLength(a.count)
    expect(pick(readme, 'To wait', 1)[0]).toMatch(/ --after N$/)
    expect(pick(readme, 'What you do on the kickoff alone', 2)[0]).toMatch(/ pc-say --clone C:\\render\\snow-globe-4k\\relay --text C:\\render\\snow-globe-4k\\notes\\doctor\.txt$/)
    expect(pick(readme, 'After a restart of yourself', 1)[0]).toContain("-like '*C:\\render\\snow-globe-4k\\*'")
    const pairs = [1, 2, 3].map((n) => pick(readme, 'When a Builder entry names a commit', n))
    expect(pairs).toEqual([
      ['git -C C:\\render\\snow-globe-4k\\film fetch --depth 1 origin <the 40 characters>', 'git -C C:\\render\\snow-globe-4k\\film checkout --detach <the 40 characters>'],
      ['git -C C:\\render\\snow-globe-4k\\tool fetch --depth 1 --filter=blob:none origin <the 40 characters>', 'git -C C:\\render\\snow-globe-4k\\tool checkout --detach <the 40 characters>'],
      ['git -C C:\\render\\snow-globe-4k\\send fetch --depth 1 --filter=blob:none origin <the 40 characters>', 'git -C C:\\render\\snow-globe-4k\\send checkout --detach <the 40 characters>'],
    ])
    // the line the owner runs at the gate stands in the page, and the flow runs that very line
    expect(readme).toContain('`git -C C:\\render\\snow-globe-4k\\relay push`')
    expect(channelFlow).toContain('$OwnerPush = "git -C $Root\\relay push"')
    expect(channelFlow).toContain("Line 'owner-push' '0' $OwnerPush")
    // the lines the flow writes itself are the Builder's, and they use switches the page of rules names
    const own = [...channelFlow.matchAll(/--[a-z][a-z-]*/g)].map((m) => m[0])
    const spec = fs.readFileSync(rel('tools', 'relay', 'SPEC.md'), 'utf8')
    for (const sw of new Set(own)) if (!['--quiet', '--bare', '--branch', '--porcelain', '--format'].includes(sw)) expect(spec, sw).toContain(sw)
  })

  it('goes through the steps in the order of the page: the gate, the doctor, its entry, the programs, their entry, the wait', () => {
    const at = (what: string) => {
      const i = channelFlow.indexOf(what)
      expect(i, what).toBeGreaterThan(-1)
      return i
    }
    const order = ["Line 'gate-without-access'", "Line 'gate-again-without-access'", "Line 'owner-push'", "Line 'gate-pushed'", '\nStep-Doctor\n', "Line 'say-doctor'", '\nStep-Programs\n', "Line 'say-programs'", "Line 'leave-restart-line'", "Line 'leave-plain-read'", '$AtLeave = Since', "Line 'wait-nothing-new'", "Line 'restart-line'", "Line 'builder-say-1'", "Line 'wait-new'", "Line 'pin-fetch'", "Line 'tool-commit-fetch'", "Line 'send-tools-fetch'", "Line 'wait-blocks'"].map(at)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    const steps = [...readme.matchAll(/^(\d)\. (Node|The gate|The first doctor|Your second entry|The programs of the render|Your third entry|Your word to the owner|Wait)/gm)].map((m) => `${m[1]} ${m[2]}`)
    expect(steps).toEqual(['1 Node', '2 The gate', '3 The first doctor', '4 Your second entry', '5 The programs of the render', '6 Your third entry', '7 Your word to the owner', '8 Wait'])
    // the seconds of the notes are counted from the first line of the kickoff, with the other browser started before it
    expect(flow.indexOf('$script:Other = Start-Process')).toBeLessThan(flow.indexOf('$script:T0 = Get-Date'))
    expect(flow.indexOf('$script:T0 = Get-Date')).toBeLessThan(flow.indexOf('Line "kickoff-$i"'))
    for (const what of ['to PC 1 pushed and read back', 'to PC 3 pushed and read back']) expect(channelFlow).toContain(what)
  })
})
