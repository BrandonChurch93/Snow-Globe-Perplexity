// @vitest-environment node
// The guide on the hosted Windows machine: the flow takes every line of Claude Code out of the text that gives it,
// the job wants every line the flow runs, and what the flow holds an output against is what the tool itself says.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { pick } from '../.github/handoff-proof/stage-zero-lines.mjs'
import * as L from '../tools/lib/handoff.mjs'
import * as F from '../tools/lib/handoff-film.mjs'

const read = (...p: string[]) => fs.readFileSync(path.resolve(...p), 'utf8')
const guide = read('RENDER-ON-YOUR-PC.md')
const page = read('tools', 'relay', 'README.md')
const texts: Record<string, string> = { Guide: guide, Page: page, Readme: page, Kickoff: read('tools', 'relay', 'KICKOFF.md') }
const yml = read('.github', 'workflows', 'handoff-proof.yml')
const flow = read('.github', 'handoff-proof', 'render.ps1')
const helper = read('.github', 'handoff-proof', 'proof.ps1')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'proof render '))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))
// a PowerShell to run the helper in, where this machine has one: PROOF_POWERSHELL names it, else pwsh or powershell
const shell = [process.env.PROOF_POWERSHELL, 'pwsh', 'powershell'].find((s) => s && spawnSync(s, ['-NoProfile', '-Command', "'here'"], { encoding: 'utf8' }).stdout?.includes('here'))
const marks = JSON.parse(read('render', 'film', 'MARKS.json'))
const at = (what: string) => {
  const i = flow.indexOf(what)
  expect(i, what).toBeGreaterThan(-1)
  return i
}

describe('the render job in the workflow', () => {
  const code = yml.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')
  const job = code.slice(code.indexOf('\n  render:\n'), code.indexOf('\n  verdicts:\n'))

  it('runs when it is asked for by name, with no token and no leave to write, and wants every line the flow runs', () => {
    expect(job).toContain("\n    if: ${{ inputs.only == 'render' }}\n")
    expect(job).not.toMatch(/token|TOKEN|permissions|contents: write|secrets/)
    expect(job).toContain('handoff-proof\\render.ps1"')
    expect(job).toContain('stage-zero-verdict.mjs" "$RUNNER_TEMP/proof-out" windows-render "$PROOF_EXPECT"')
    expect(code).toContain('\n    needs: [stage-zero, render]\n')
    expect(code).toContain('\n      PROOF_JOBS: windows-stage-zero,windows-render\n')
    const wanted = (/\n      PROOF_EXPECT: (.*)/.exec(job)?.[1] ?? '').split(',')
    const ran = [...new Set([...flow.matchAll(/\b(?:Line|Builder-Says|Pc-Says) ['"]([a-z0-9$-]+)['"]/g)].map((m) => m[1]))]
    expect(ran[0]).toBe('kickoff-$i')
    // one Builder entry is written only after a short test that failed, so the job cannot want it
    expect(ran).toContain('builder-go-after-the-test')
    expect(wanted).toEqual([...[1, 3, 4, 5, 6, 7, 8].map((n) => `kickoff-${n}`), ...ran.slice(1).filter((n) => n !== 'builder-go-after-the-test')])
    expect(flow.trimEnd().split('\n').at(-1)).toBe('Leave 0')
    expect(flow).toContain("if ($code -eq 0) { Note 'the flow ran to its end' }")
  })

  it('takes every line of Claude Code out of the text that gives it, under a heading the text has, with the count it expects', () => {
    const asked = [...flow.matchAll(/Lines-Of \$(Guide|Page|Readme|Kickoff) '([^']+)' (\d+) (\d+)/g)].map((m) => ({ text: m[1], heading: m[2], block: Number(m[3]), count: Number(m[4]) }))
    expect(asked.map((a) => `${a.text}: ${a.heading} ${a.block}`)).toEqual([
      'Kickoff: - 1',
      'Page: To write an entry 1',
      'Page: To wait 1',
      'Readme: What you do on the kickoff alone 3',
      'Page: When a Builder entry names a commit 1',
      'Guide: Step 7. The check of the pin 1',
      'Guide: Step 8. The packages, the build and the machine 1',
      'Guide: Step 8. The packages, the build and the machine 2',
      'Guide: Step 9. The short test 1',
      'Guide: Step 9. The short test 2',
      'Guide: Step 10. The yes for the render 1',
      'Guide: Step 11. The render 1',
      'Guide: Step 12. The check of the two files 1',
      'Guide: Step 13. The yes for the sending 1',
      'Guide: How every line of this page behaves 1',
      'Guide: If a program is missing 1',
    ])
    for (const a of asked) expect(pick(texts[a.text], a.heading, a.block), `${a.heading} ${a.block}`).toHaveLength(a.count)
    // the guide is read where Claude Code reads it, in the folder of the film, and the page in the clone of the channel
    expect(flow).toContain('$Guide = "$Film\\RENDER-ON-YOUR-PC.md"')
    expect(flow).toContain('$Page = "$Root\\relay\\relay\\README.md"')
  })

  it('runs each line under the name of what it is', () => {
    const tool = 'node C:\\render\\snow-globe-4k\\film\\tools\\handoff.mjs'
    const relay = '--relay C:\\render\\snow-globe-4k\\relay'
    expect(pick(guide, 'Step 7. The check of the pin', 1)).toEqual([`${tool} pin --expect <the 40 characters>`])
    expect(pick(guide, 'Step 8. The packages, the build and the machine', 1)).toEqual([`${tool} setup`, `${tool} doctor`])
    expect(pick(guide, 'Step 9. The short test', 1)).toEqual([`${tool} test ${relay}`])
    expect(pick(guide, 'Step 10. The yes for the render', 1)).toEqual([`${tool} approve render ${relay}`])
    expect(pick(guide, 'Step 11. The render', 1)).toEqual([`${tool} render ${relay}`])
    expect(pick(guide, 'Step 12. The check of the two files', 1)).toEqual([`${tool} check ${relay}`])
    expect(pick(guide, 'Step 13. The yes for the sending', 1)).toEqual([`${tool} approve send ${relay}`])
    expect(pick(guide, 'How every line of this page behaves', 1)).toEqual([`${tool} status`])
    expect(pick(guide, 'If a program is missing', 1).map((l) => l.split(' ')[0])).toEqual(['New-Item', 'curl.exe', 'if', 'Expand-Archive', 'C:\\render\\snow-globe-4k\\programs\\ffmpeg-8.0.1-essentials_build\\bin\\ffmpeg.exe'])
    for (const use of [
      "Line 'pin' '0' $PinLine",
      "Line 'setup' '0' $Machine[0]",
      "Line 'doctor-first' '1' $Machine[1]",
      "Line 'doctor-without-a-card' '1' $Machine[1]",
      "Line 'doctor' '0' $Machine[1]",
      "Line 'doctor-ended-at-its-limit' '1' $Machine[1]",
      "Line 'doctor-after-the-limit' '0' $Machine[1]",
      "Pc-Says 'say-machine' @(\"After BUILDER $($script:B). $(Clock), PIN, SETUP AND DOCTOR PASSED.\") $SayMachine",
      "Line 'test' '0' $TestLine",
      "Line 'approve-render' '0' $YesRender",
      "Line 'render-started' '3' $RenderLine",
      "Line 'render-stopped' '1' $RenderLine",
      "Line 'render-held' '1' $RenderLine",
      "Line 'render' '0' $RenderLine",
      "Line 'check' '0' $CheckLine",
      "Line 'approve-send-held' '1' $YesSend",
      "Line 'approve-send' '0' $YesSend",
      "Line 'status' '0' $StatusLine",
      "Line 'ffmpeg-sum' '0' $Ffmpeg[2] '(?m)^PASS: the file is the one named here'",
      "Line 'ffmpeg-version' '0' $Ffmpeg[4] '(?m)^ffmpeg version 8\\.0\\.1'",
    ]) expect(flow, use).toContain(use)
    // the entry of the short test without its sheets is the guide's own line, cut after the report
    const say = pick(guide, 'Step 9. The short test', 2)[0]
    expect(say.slice(0, say.indexOf('report-test.txt') + 15)).toMatch(/--files C:\\render\\snow-globe-4k\\film\\out\\work\\handoff\\report-test\.txt$/)
    expect(say.slice(say.indexOf('report-test.txt') + 15)).toBe([1, 2, 3].map((n) => `,C:\\render\\snow-globe-4k\\film\\out\\work\\handoff\\test\\${F.testSheetName(n)}`).join(''))
    expect(flow).toContain("$SayTest.Substring(0, $SayTest.IndexOf('report-test.txt') + 15)")
    // the entries of the guide's words carry their first lines as the guide writes them
    for (const head of ['THE SHORT TEST PASSED.', 'THE SHORT TEST FAILED.', 'THE RENDER IS WHOLE.', 'THE CHECK OF THE FILES PASSED.', 'PIN, SETUP AND DOCTOR PASSED.']) expect(guide, head).toContain(`After BUILDER N. <time>, ${head}`)
    for (const head of ['THE SHORT TEST $word.', 'THE RENDER IS WHOLE.', 'THE CHECK OF THE FILES PASSED.']) expect(flow, head).toContain(`After BUILDER $($script:B). $(Clock), ${head}`)
  })

  it("goes through the steps in the guide's order, with a stop in the middle of the render and the list of processes after each ended call", () => {
    const order = [
      "Line \"kickoff-$i\"",
      "Line 'channel-made'",
      "Line 'kickoff-2'",
      "Pc-Says 'gate'",
      "Line 'film-init'",
      "Builder-Says 'builder-pin'",
      "Line 'pin-checkout'",
      "Line 'pin'",
      "Line 'setup'",
      "Line 'doctor-first'",
      "Line 'ffmpeg-folder'",
      "Line 'doctor-without-a-card'",
      "Line 'doctor'",
      "Line 'doctor-ended-at-its-limit'",
      "Left-After 'doctor-ended-at-its-limit'",
      "Line 'doctor-after-the-limit'",
      "Pc-Says 'say-machine'",
      "Line 'test'",
      "Pc-Says 'say-test'",
      "Line 'approve-render'",
      "Line 'render-started'",
      "Builder-Says 'builder-stop'",
      "Line 'render-stopped'",
      "Left-After 'render-stopped'",
      "Line 'render-held'",
      "Builder-Says 'builder-go-render'",
      "Line 'render'",
      "Left-After 'render'",
      "Line 'check'",
      "Line 'approve-send-held'",
      "Builder-Says 'builder-go-send'",
      "Line 'approve-send'",
      "Line 'status'",
      'NOT RUN: step 14 of the guide',
    ].map(at)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    // the doctor misses a program before it opens the browser, so the doctor without a card comes after FFmpeg is there,
    // and the doctor that is ended at its limit after one that passed with a second process looking on
    expect(at("$watch = Start-Sampler 'doctor'")).toBeLessThan(at("Line 'doctor'"))
    expect(at("Line 'doctor'")).toBeLessThan(at("$Life = Stop-Sampler $watch 'doctor'"))
    expect(at("$Life = Stop-Sampler $watch 'doctor'")).toBeLessThan(at('$Limit = [Math]::Max(1, [int](($Opened + $Closed) / 2))'))
    expect(read('tools', 'lib', 'handoff-work.mjs')).toContain("if (rows.some((r) => r.pass === false) || !mode) return done('')")
    // a second process looks on from before the call that is ended until after it
    expect(at("$watch = Start-Sampler 'doctor-ended-at-its-limit'")).toBeLessThan(at("Line 'doctor-ended-at-its-limit'"))
    expect(at("$watch = Start-Sampler 'render-stopped'")).toBeLessThan(at("Line 'render-started'"))
    expect(at("Line 'render-stopped'")).toBeLessThan(at("(Stop-Sampler $watch 'render-stopped')"))
    // another Chrome is started before the first line of Claude Code
    expect(at('$script:Other = Start-Process')).toBeLessThan(at('$Kick = @(Lines-Of'))
  })

  it("sets the switches of the tool's tests to words the tool knows, and none where the PC's own lines are proven", () => {
    const sets = [...flow.matchAll(/\$env:HANDOFF_TEST = ['"]([^'"]+)['"]/g)].map((m) => m[1])
    expect(sets).toEqual(['small,software', 'small,software,short-limit=$Limit', 'small,software', 'small,software,stand-in-draw,fast-watch,entry-seconds=240'])
    expect(L.TEST_VARIABLE).toBe('HANDOFF_TEST')
    expect(L.testSwitches('small,software,short-limit=7')).toMatchObject({ stop: 7, small: true, software: true, standInDraw: false })
    expect(L.testSwitches(sets[0])).toMatchObject({ small: true, software: true, standInDraw: false, fastWatch: false, stop: 0 })
    expect(L.testSwitches(sets[3])).toMatchObject({ small: true, software: true, standInDraw: true, fastWatch: true, entry: 240 })
    expect(at('Remove-Item Env:HANDOFF_TEST')).toBeLessThan(at("Line 'pin'"))
    expect(at("Line 'doctor-without-a-card'")).toBeLessThan(at("$env:HANDOFF_TEST = 'small,software'"))
    expect(at('$env:HANDOFF_TEST = "small,software,short-limit=$Limit"')).toBeLessThan(at("Line 'doctor-after-the-limit'"))
    // the short test draws with the film's own draw tool: the stand in comes after it
    expect(at("Line 'test'")).toBeLessThan(at('stand-in-draw,fast-watch'))
    expect(at("Line 'approve-render'")).toBeLessThan(at('stand-in-draw,fast-watch'))
  })

  it('holds the output of a line against words the tool itself says', () => {
    const tool = ['tools/handoff.mjs', 'tools/lib/handoff.mjs', 'tools/lib/handoff-film.mjs', 'tools/lib/handoff-render.mjs', 'tools/lib/handoff-work.mjs', 'tools/lib/handoff-machine.mjs', 'tools/relay.mjs', 'tools/lib/relay.mjs'].map((f) => read(...f.split('/'))).join('\n')
    for (const [said, held] of [
      ['was ended here with all it started', 'was ended here with all it started'],
      ['not on a graphics card. A film drawn this way would take weeks and is refused', 'not on a graphics card\\. A film drawn this way would take weeks and is refused'],
      ['says STOP: the render ended here', 'says STOP: the render ended here'],
      ['says STOP for ${what}, and no later Builder entry says GO ${what}', 'says STOP for render, and no later Builder entry says GO render'],
      ['says STOP for ${what}, and no later Builder entry says GO ${what}', 'says STOP for send, and no later Builder entry says GO send'],
      ['the render is whole: ${total} pictures of the cut in ${spans.length} pieces and the opening in ${PIECES - spans.length}', `^PASS: the render is whole: ${marks.cut.pictures} pictures of the cut in 21 pieces and the opening in 2`],
      ['both films are whole and proven', '^PASS: both films are whole and proven'],
      ['the records stand at step ${plan.step}, ${plan.word}', 'the records stand at step 14, send'],
      ['(${tools.ffmpeg.from}), the picture encoder libx264 ${tools.ffmpeg.libx264 ? \'yes\' : \'NO\'}, the sound encoder aac ${tools.ffmpeg.aac ? \'yes\' : \'NO\'}', '\\(the folder programs of the render\\), the picture encoder libx264 yes, the sound encoder aac yes'],
      ["from: 'the folder programs of the render'", 'the folder programs of the render'],
      ['pin ${head} engine ${engine} plan ${planSha256}', `^PASS: pin $Sha engine ${marks.engine} plan ${marks.planSha256}$`],
      ['MADE: ${made.branch} at ${made.head} in ${made.dir}, ${made.pushed ? \'pushed\' : \'not pushed\'}', '^MADE: $Branch at [0-9a-f]{40} in .*, pushed$'],
      ["SAID: ${who === 'pc' ? 'PC' : 'BUILDER'} ${said.n} in ${said.head}, ${state}", '^SAID: PC \\d+ in [0-9a-f]{40}, pushed$'],
      ["SAID: ${who === 'pc' ? 'PC' : 'BUILDER'} ${said.n} in ${said.head}, ${state}", '^SAID: BUILDER $($script:B) in [0-9a-f]{40}, pushed$'],
      ['NEW: BUILDER ${from} to ${to}', '^NEW: BUILDER 1 to 1$'],
      ['RENDER GOES ON', "'RENDER GOES ON'"],
      ['`${state}: ${String(sentence)', "'(?m)^RUNNING: '"],
    ]) {
      expect(tool, said).toContain(said)
      expect(flow, held).toContain(held)
    }
    expect(L.missingProgram('ffmpeg')).toContain(`under "${L.PROGRAMS_SECTION}"`)
    expect(flow).toContain(`-match '${L.PROGRAMS_SECTION}'`)
    expect(F.SEND_SECTION).toBe('Step 14. The sending')
    expect(L.EXIT).toEqual({ PASS: 0, FAIL: 1, RUNNING: 3 })
    // the Builder's words are the controls of the channel, each on a line of its own
    for (const control of ['"RENDER PIN $Sha"', "'STOP'", "'GO render'", "'GO send'"]) expect(flow, control).toContain(control)
    // the awake child of the tool is known by the words it is started with
    expect(read('tools', 'lib', 'handoff-machine.mjs')).toContain("['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded]")
    expect(flow.match(/\*-NonInteractive -ExecutionPolicy Bypass -EncodedCommand\*/g)).toHaveLength(2)
    expect(flow.match(/\*\\render\\snow-globe-4k\\\*/g)).toHaveLength(2)
  })

  it("holds a line of the two tools against its last line, and a row above it by a word of its own", () => {
    expect(at('$script:LastLineDecides = $true')).toBeLessThan(at('$Kick = @(Lines-Of'))
    expect(helper).toContain("if ($Must -and $script:LastLineDecides -and $Cmd -match 'tools[\\\\/](handoff|relay)\\.mjs') {")
    expect(helper).toContain('$last = "(the last line does not say: $Must) $last"')
    expect(helper).toContain('$last = "(the output does not say: $Above) $last"')
    // the flows of stage zero hold a line against its whole output, as they ran
    for (const other of ['stage-zero.ps1', 'stage-zero-channel.ps1']) expect(read('.github', 'handoff-proof', other)).not.toMatch(/LastLineDecides|-Above/)
    // the row of FFmpeg stands in the doctor's report, above the line that decides
    expect(flow).toContain("Line 'doctor' '0' $Machine[1] '(?m)^PASS: ' -Above '\\(the folder programs of the render\\), the picture encoder libx264 yes, the sound encoder aac yes'")
    expect(flow.match(/ -Above '/g)).toHaveLength(1)
    // every line of the two tools says what it must: none is run for its exit code alone
    const calls = flow.split('\n').filter((l) => /^\s*(?:\$\w+ = Timed \{ )?Line '/.test(l) && /\$(?:Machine|PinLine|TestLine|YesRender|RenderLine|CheckLine|YesSend|StatusLine|Wait)\b|relay\.mjs/.test(l))
    expect(calls).toHaveLength(20)
    for (const call of calls) expect(call, call).toMatch(/ (?:'[^']+'|"[^"]+")(?: -Once| -Above '[^']+')?(?: \})?$/)
    expect(flow).toContain("Line $name '0' $line $Said")
    expect(flow).toContain('"(?m)^SAID: BUILDER $($script:B) in [0-9a-f]{40}, pushed$"')
  })

  it.runIf(shell)('runs the helper so: the last line decides where the flow says so, and the whole output where it does not', () => {
    const out = path.join(tmp, 'out')
    const tool = path.join(tmp, 'tools', 'handoff.mjs').replace(/\\/g, '/')
    fs.mkdirSync(path.dirname(tool), { recursive: true })
    fs.writeFileSync(tool, "for (const l of process.argv.slice(2, 4)) console.log(l)\nconsole.log('')\nprocess.exitCode = Number(process.argv[4])\n")
    const say = (above: string, last: string, code = 0) => `"node '${tool}' '${above}' '${last}' ${code}"`
    const script = [
      `$env:PROOF_OUT = '${out}'`,
      `. '${path.resolve('.github', 'handoff-proof', 'proof.ps1')}'`,
      `Line 'whole-output' '0' ${say('PASS: above', 'FAIL: last')} '(?m)^PASS: '`,
      '$script:LastLineDecides = $true',
      `Line 'above-alone' '0' ${say('PASS: above', 'FAIL: last')} '(?m)^PASS: '`,
      `Line 'last' '0' ${say('a row of the report', 'PASS: last')} '(?m)^PASS: ' -Above 'a row of the report'`,
      `Line 'no-row' '0' ${say('another row', 'PASS: last')} '(?m)^PASS: ' -Above 'a row of the report'`,
      `Line 'made-to-fail' '1' ${say('x', 'FAIL: BUILDER 2 says STOP: the render ended here', 1)} 'says STOP: the render ended here'`,
      `Line 'to-its-end' '0' ${say('x', `SAID: PC 1 in ${'a'.repeat(40)}, pushed`)} '(?m)^SAID: PC \\d+ in [0-9a-f]{40}, pushed$'`,
      "Line 'not-of-the-tools' '0' \"'HEAD is now at 1'; 'done'\" 'HEAD is now at '",
      'exit 0',
    ]
    const file = path.join(tmp, 'lines.ps1')
    fs.writeFileSync(file, script.join('\n') + '\n')
    const r = spawnSync(shell as string, ['-NoProfile', '-File', file], { encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: tmp } })
    expect(r.status, r.stderr).toBe(0)
    const rows = Object.fromEntries(fs.readFileSync(path.join(out, 'results.tsv'), 'utf8').trim().split('\n').map((l) => l.split('\t')).map((c) => [c[0], { ok: c[4], last: c[6] }]))
    expect(Object.keys(rows)).toEqual(['whole-output', 'above-alone', 'last', 'no-row', 'made-to-fail', 'to-its-end', 'not-of-the-tools'])
    expect(rows['whole-output']).toEqual({ ok: 'yes', last: 'FAIL: last' })
    expect(rows['above-alone']).toEqual({ ok: 'no', last: '(the last line does not say: (?m)^PASS: ) FAIL: last' })
    expect(rows.last).toEqual({ ok: 'yes', last: 'PASS: last' })
    expect(rows['no-row']).toEqual({ ok: 'no', last: '(the output does not say: a row of the report) PASS: last' })
    expect(rows['made-to-fail'].ok).toBe('yes')
    expect(rows['to-its-end'].ok).toBe('yes')
    expect(rows['not-of-the-tools']).toEqual({ ok: 'yes', last: 'done' })
  })

  it('names what it puts in place of the real job, and counts what it does not prove as a problem of the verdict', () => {
    // the watch and the entries of the render run at the pace of the tool's tests
    const master = read('tools', 'handoff.mjs')
    expect(master).toContain('const WATCH_SECONDS = 510')
    expect(master).toContain('const FAST_WATCH_SECONDS = 20')
    expect(F.ENTRY_MINUTES).toBe(30)
    expect(flow).toContain('follows the work for 20 s a call, where the line of the PC follows it for 510 s. The render writes an entry of its own every 240 s, where the render of the PC writes one every 30 minutes.')
    expect(at("Line 'approve-render'")).toBeLessThan(at('follows the work for 20 s a call'))
    expect(at('follows the work for 20 s a call')).toBeLessThan(at("Line 'render-started'"))
    // three lines of an entry are put together here, and every text of an entry is written here
    expect(flow.match(/"\$SayLine --files \$Hand\\report-(?:render|check)\.txt"/g)).toHaveLength(3)
    expect(flow).toContain('so what the file tool of Claude Code writes is not proven here')
    expect(flow).toContain('so this flow puts those three lines together')
    expect(at('so this flow puts those three lines together')).toBeLessThan(at("Pc-Says 'gate'"))
    for (const step of ['Step 11. The render', 'Step 12. The check of the two files']) {
      const under = guide.slice(guide.indexOf(`## ${step}`))
      expect(under.slice(0, under.indexOf('\n## ', 3)), step).not.toContain('pc-say')
    }
    // a render too short for an entry of its own is a problem of the verdict, and nothing unproven sits in a note alone
    expect(flow).toContain('Note "PROBLEM: the render took $render s after the GO, too short for an entry of its own')
    expect(flow).not.toMatch(/Note ['"]NOT PROVEN/)
    expect(read('.github', 'handoff-proof', 'stage-zero-verdict.mjs')).toContain("for (const n of notes) if (/^PROBLEM: /.test(n)) problems.push(n.slice(9))")
  })

  it('makes the folders at the commit of the kickoff and moves the film to the commit of the render by the two lines of the page', () => {
    expect(flow).toContain("$Kicked = '68c3083200c35731b7030f2a93f701cb40a497d1'")
    expect(flow).toContain('$env:STAGE_ZERO_TOOL_COMMIT = $Kicked')
    expect(flow).toContain('relay.mjs init --tool $Kicked ')
    expect(flow).not.toContain('--tool $Sha')
    expect(pick(page, 'What you do on the kickoff alone', 3).slice(3, 5)).toEqual(['git -C C:\\render\\snow-globe-4k\\film fetch --depth 1 origin {{TOOL_COMMIT}}', 'git -C C:\\render\\snow-globe-4k\\film checkout --detach {{TOOL_COMMIT}}'])
    expect(pick(page, 'When a Builder entry names a commit', 1)).toEqual(['git -C C:\\render\\snow-globe-4k\\film fetch --depth 1 origin <the 40 characters>', 'git -C C:\\render\\snow-globe-4k\\film checkout --detach <the 40 characters>'])
    expect(flow).toContain("Line 'pin-fetch' '0' ($PinLines[0].Replace('<the 40 characters>', $Sha))")
    expect(flow).toContain("Line 'pin-checkout' '0' ($PinLines[1].Replace('<the 40 characters>', $Sha)) 'HEAD is now at '")
    const order = ["Line 'film-checkout'", '$AtKickoff = [string](git -C $Film rev-parse HEAD)', "Line 'npm-ci'", "Line 'build'", "Line 'pin-checkout'", '$Moved = [string](git -C $Film rev-parse HEAD)', "if ($Kicked -eq $Sha) {", '} elseif ($AtKickoff -ne $Kicked -or $Moved -ne $Sha) {', '} elseif ($Dirty.Count) {', "Line 'pin'"].map(at)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('makes its two measures after the last line the verdict counts, and no verdict of them', () => {
    const after = flow.slice(at('NOT RUN: step 14 of the guide'))
    expect(after).not.toMatch(/PROBLEM|\bLine '|Builder-Says|Pc-Says/)
    expect(after).toContain("node (Join-Path $Help 'held.mjs') $Film (Join-Path $env:RUNNER_TEMP 'held')")
    expect(after.match(/\} catch \{\n  Note "NOT MEASURED: /g)).toHaveLength(2)
    // the second PowerShell of each is known by other words than the child that keeps the machine awake
    expect(flow).toContain('powershell.exe -NoProfile -NonInteractive -ExecutionPolicy $policy -Command $line')
    const measure = read('.github', 'handoff-proof', 'held.mjs')
    expect(measure).toContain("spawn(shell, ['-NoProfile', '-Command', script]")
    expect(measure).not.toMatch(/PROBLEM|EncodedCommand|snow-globe-4k/)
    const bare = { ...process.env }
    delete bare.PROOF_POWERSHELL
    const none = spawnSync(process.execPath, [path.resolve('.github', 'handoff-proof', 'held.mjs')], { encoding: 'utf8', env: bare })
    expect(none.status).toBe(0)
    expect(none.stdout).toMatch(/^NOT MEASURED: the file that another process holds\. .*\n$/)
  })

  it.runIf(shell)('measures a held file with a second PowerShell and says it in one line', () => {
    const r = spawnSync(process.execPath, [path.resolve('.github', 'handoff-proof', 'held.mjs'), path.resolve('.'), path.join(tmp, 'held')], { encoding: 'utf8', env: { ...process.env, PROOF_POWERSHELL: shell } })
    expect(r.status).toBe(0)
    expect(r.stdout.trim().split('\n')).toHaveLength(1)
    expect(r.stdout).toMatch(/^MEASURED, no verdict: a file that a second PowerShell holds open with no sharing for 4 s, under Node v[\d.]+ on \w+\. By itself, fs\.copyFileSync of it ended after \d+ ms (?:and passed|with \w+) and fs\.rmSync of it ended after \d+ ms (?:and passed|with \w+)\. With tools\/lib\/handoff-win-fs\.mjs of the film loaded \(.+\), fs\.copyFileSync ended after \d+ ms (?:and passed|with \w+) and fs\.rmSync ended after \d+ ms (?:and passed|with \w+)\.\n$/)
  })

  it('holds check.json against what the sending reads: the verdict, the pin, both marks and two files with four fields each', () => {
    const record = F.checkRecord({ pass: true, pin: 'a'.repeat(40), engine: marks.engine, planSha256: marks.planSha256, files: [1, 2].map((n) => ({ name: `f${n}.mp4`, path: `/x/f${n}.mp4`, bytes: n, sha256: 'b'.repeat(64), more: 1 })), time: 't' })
    expect(record.verdict).toBe('PASS')
    expect(Object.keys(record.files[0]).join(',')).toBe('name,path,bytes,sha256')
    for (const held of ["$rec.verdict -ne 'PASS'", '$rec.pin -ne $Sha', '$rec.engine -ne $marks.engine', '$rec.planSha256 -ne $marks.planSha256', '@($rec.files).Count -ne 2', "$fields -ne 'name,path,bytes,sha256'", '.StartsWith("$Film\\")', 'Get-FileHash -Algorithm SHA256 -LiteralPath $f.path']) expect(flow, held).toContain(held)
  })
})
