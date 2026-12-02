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

  it('reads the one block of the kickoff as seven lines and fills what the channel fills', () => {
    const lines = pick(kickoff, '-', 1).map((l) => fillFrom(l, env))
    expect(lines).toEqual([
      'New-Item -ItemType Directory -Force C:\\render\\snow-globe-4k\\notes',
      'git clone -c core.autocrlf=false --branch relay/x --single-branch https://example.invalid/film.git C:\\render\\snow-globe-4k\\relay',
      'git init C:\\render\\snow-globe-4k\\tool',
      'git -C C:\\render\\snow-globe-4k\\tool config core.autocrlf false',
      'git -C C:\\render\\snow-globe-4k\\tool remote add origin https://example.invalid/film.git',
      `git -C C:\\render\\snow-globe-4k\\tool fetch --depth 1 origin ${'a'.repeat(40)}`,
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
    const node = pick(readme, 'If Node is missing or older than version 20', 1)
    expect(node).toHaveLength(5)
    expect(node[1]).toBe('curl.exe -fsSL --retry 3 -o C:\\render\\snow-globe-4k\\programs\\node.zip https://nodejs.org/dist/v22.23.5/node-v22.23.5-win-x64.zip')
    expect(node[2]).toContain("-eq '4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3')")
    expect(node[4]).toBe('C:\\render\\snow-globe-4k\\programs\\node-v22.23.5-win-x64\\node.exe --version')
    for (const heading of ['What you do on the kickoff alone', 'If Node is missing or older than version 20']) expect(flow, heading).toContain(`'${heading}'`)
    // the Mac's lines name the same version, and its sum stands in the page
    const mac = pick(readme, 'On the Mac, the fallback', 1, 'bash')
    expect(mac[1]).toContain('https://nodejs.org/dist/v22.23.5/node-v22.23.5-darwin-arm64.tar.gz')
    expect(readme).toContain('e7131995759b61a0170b646010d2ad35a5d37b4cb0d471f3e8317eac6f742f3d')
    // every line the page gives Claude Code keeps to the folder
    for (const b of blocksOf(readme).filter((x) => x.lang === 'powershell')) {
      for (const l of b.lines.filter((x) => x.trim())) expect(l, l).toContain('C:\\render\\snow-globe-4k\\')
    }
  })

  it('prints the lines as a command, and ends with 1 when a name has no value', () => {
    const tool = rel('.github', 'handoff-proof', 'stage-zero-lines.mjs')
    const good = spawnSync(process.execPath, [tool, rel('tools', 'relay', 'KICKOFF.md'), '-', '1'], { encoding: 'utf8', env: { ...process.env, ...env } })
    expect(good.status).toBe(0)
    expect(good.stdout.trim().split('\n')).toHaveLength(7)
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
  const job = code.slice(code.indexOf('\n  stage-zero:\n'), code.indexOf('\n  verdicts:\n'))

  it('runs only when it is asked for by name, and then no other job of the proof runs', () => {
    expect(job).toMatch(/\n    if: \$\{\{ inputs\.only == 'stage-zero' \}\}\n/)
    expect(code.slice(code.indexOf('\n  proof:\n'), code.indexOf('\n  upload-test:\n'))).toMatch(/\n    if: \$\{\{ !inputs\.only \}\}\n/)
    expect(code.slice(code.indexOf('\n  upload-test:\n'), code.indexOf('\n  stage-zero:\n'))).toMatch(/\n    if: \$\{\{ !inputs\.only && /)
  })

  it('is given no token and no leave to write, and wants every line the flow runs', () => {
    expect(job).not.toMatch(/token|TOKEN|permissions|contents: write|secrets/)
    const wanted = (/\n      PROOF_EXPECT: (.*)/.exec(job)?.[1] ?? '').split(',')
    const ran = [...flow.matchAll(/\bLine ['"]([a-z0-9$-]+)['"]/g)].map((m) => m[1])
    expect(ran).toContain('kickoff-$i')
    const names = [...ran.filter((n) => n !== 'kickoff-$i'), ...[1, 3, 4, 5, 6, 7].map((n) => `kickoff-${n}`)].sort()
    expect([...wanted].sort()).toEqual(names)
    expect(flow.trimEnd().split('\n').slice(-2)).toEqual(["Note 'the flow ran to its end'", 'exit 0'])
  })

  it('runs the channel only when the run names a channel branch, and then wants its lines too', () => {
    expect(flow).toContain("if ($env:PROOF_RELAY) { . (Join-Path $Help 'stage-zero-channel.ps1') }")
    expect(job).toContain('"$PROOF_EXPECT${PROOF_RELAY:+,$PROOF_EXPECT_RELAY}"')
    const wanted = (/\n      PROOF_EXPECT_RELAY: (.*)/.exec(job)?.[1] ?? '').split(',')
    const ran = [...channelFlow.matchAll(/\bLine ['"]([a-z0-9-]+)['"]/g)].map((m) => m[1])
    expect(new Set(ran).size).toBe(ran.length)
    expect([...wanted].sort()).toEqual(['kickoff-2', ...ran].sort())
    expect(channelFlow).not.toMatch(/\\\\/)
  })

  it('takes every line of Claude Code out of the page, under headings the page has, with the count the flow expects', () => {
    const asked = [...channelFlow.matchAll(/Page-Line '([^']+)' (\d+) (\S+) (\d+)/g)].map((m) => ({ heading: m[1], block: Number(m[2]), count: Number(m[4]) }))
    expect(asked.map((a) => a.heading)).toEqual(['What you do on the kickoff alone', 'To write an entry', 'To wait', 'When a Builder entry names a commit', 'If the tool itself fails', 'If the tool itself fails'])
    for (const a of asked) expect(pick(readme, a.heading, a.block), a.heading).toHaveLength(a.count)
    expect(pick(readme, 'To wait', 1)[0]).toMatch(/ --after N$/)
    const commit = pick(readme, 'When a Builder entry names a commit', 1)
    expect(commit[3]).toContain('C:\\render\\snow-globe-4k\\film fetch --depth 1 origin <the 40 characters>')
    expect(commit[4]).toContain('C:\\render\\snow-globe-4k\\film checkout --detach <the 40 characters>')
    // the lines the flow writes itself are the Builder's, and they use switches the page of rules names
    const own = [...channelFlow.matchAll(/--[a-z][a-z-]*/g)].map((m) => m[0])
    const spec = fs.readFileSync(rel('tools', 'relay', 'SPEC.md'), 'utf8')
    for (const sw of new Set(own)) if (!['--quiet', '--bare', '--branch', '--porcelain', '--format'].includes(sw)) expect(spec, sw).toContain(sw)
  })
})
