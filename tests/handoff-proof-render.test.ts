// @vitest-environment node
// The guide on the hosted Windows machine: the flow takes every line of Claude Code out of the text that gives it,
// the job wants every line the flow runs, and what the flow holds an output against is what the tool itself says.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { pick } from '../.github/handoff-proof/stage-zero-lines.mjs'
import * as L from '../tools/lib/handoff.mjs'
import * as F from '../tools/lib/handoff-film.mjs'

const read = (...p: string[]) => fs.readFileSync(path.resolve(...p), 'utf8')
const guide = read('RENDER-ON-YOUR-PC.md')
const page = read('tools', 'relay', 'README.md')
const texts: Record<string, string> = { Guide: guide, Page: page, Readme: page, Kickoff: read('tools', 'relay', 'KICKOFF.md') }
const yml = read('.github', 'workflows', 'handoff-proof.yml')
const flow = read('.github', 'handoff-proof', 'render.ps1')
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

  it('holds check.json against what the sending reads: the verdict, the pin, both marks and two files with four fields each', () => {
    const record = F.checkRecord({ pass: true, pin: 'a'.repeat(40), engine: marks.engine, planSha256: marks.planSha256, files: [1, 2].map((n) => ({ name: `f${n}.mp4`, path: `/x/f${n}.mp4`, bytes: n, sha256: 'b'.repeat(64), more: 1 })), time: 't' })
    expect(record.verdict).toBe('PASS')
    expect(Object.keys(record.files[0]).join(',')).toBe('name,path,bytes,sha256')
    for (const held of ["$rec.verdict -ne 'PASS'", '$rec.pin -ne $Sha', '$rec.engine -ne $marks.engine', '$rec.planSha256 -ne $marks.planSha256', '@($rec.files).Count -ne 2', "$fields -ne 'name,path,bytes,sha256'", '.StartsWith("$Film\\")', 'Get-FileHash -Algorithm SHA256 -LiteralPath $f.path']) expect(flow, held).toContain(held)
  })
})
