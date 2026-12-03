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
    expect(code).toContain('\n    needs: [stage-zero, send, send-cases, render]\n')
    expect(code).toContain('\n      PROOF_JOBS: windows-stage-zero,windows-send,windows-send-cases,windows-render\n')
    const wanted = (/\n      PROOF_EXPECT: (.*)/.exec(job)?.[1] ?? '').split(',')
    const ran = [...new Set([...flow.matchAll(/\b(?:Line|Builder-Says|Pc-Says) ['"]([a-z0-9$-]+)['"]/g)].map((m) => m[1]))]
    expect(ran.slice(0, 2)).toEqual(['chrome-folders-first', 'kickoff-$i'])
    // one Builder entry is written only after a short test that failed, so the job cannot want it
    expect(ran).toContain('builder-go-after-the-test')
    expect(wanted).toEqual(ran.flatMap((n) => (n === 'kickoff-$i' ? [1, 3, 4, 5, 6, 7, 8].map((k) => `kickoff-${k}`) : n === 'builder-go-after-the-test' ? [] : [n])))
    expect(wanted).toHaveLength(63)
    expect(flow.trimEnd().split('\n').at(-1)).toBe('Leave 0')
    expect(flow).toContain("if ($code -eq 0) { Note 'the flow ran to its end' }")
  })

  it('takes every line of Claude Code out of the text that gives it, under a heading the text has, with the count it expects', () => {
    const asked = [...flow.matchAll(/Lines-Of \$(Guide|Page|Readme|Kickoff) '([^']+)' (\d+) (\d+)/g)].map((m) => ({ text: m[1], heading: m[2], block: Number(m[3]), count: Number(m[4]) }))
    expect(asked.map((a) => `${a.text}: ${a.heading} ${a.block}`)).toEqual([
      'Kickoff: - 1',
      'Page: To write an entry 1',
      'Page: To wait 1',
      'Page: What you do on the kickoff alone 1',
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
      "Line 'chrome-folders-first'",
      "Line \"kickoff-$i\"",
      "Line 'channel-made'",
      "Line 'kickoff-2'",
      "Pc-Says 'gate'",
      "Line 'chrome-folders-before'",
      "Line 'first-doctor'",
      "Line 'film-init'",
      "Builder-Says 'builder-pin'",
      "Line 'pin-checkout'",
      "Line 'pin-unfilled'",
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
      "Builder-Says 'builder-word'",
      "Line 'approve-render'",
      "Line 'render-started'",
      "Line 'render-names-the-word'",
      "Builder-Says 'builder-stop'",
      "Line 'render-stopped'",
      "Left-After 'render-stopped'",
      "Line 'render-held'",
      "Builder-Says 'builder-go-render'",
      "Builder-Says 'builder-word-again'",
      "Line 'render'",
      "Left-After 'render'",
      "Line 'check'",
      "Line 'approve-send-held'",
      "Builder-Says 'builder-go-send'",
      "Line 'approve-send'",
      "Line 'status'",
      "Line 'owner-clears-temp'",
      "Line 'chrome-folders-after'",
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
    // and the folders of the installed Chrome are listed before this flow starts that Chrome
    expect(at("Line 'chrome-folders-first'")).toBeLessThan(at('$script:Other = Start-Process'))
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
    expect(helper).toContain("if ($Must -and $script:LastLineDecides -and $Cmd -match 'tools[\\\\/](handoff|relay|relay-doctor)\\.mjs') {")
    expect(helper).toContain('$last = "(the last line does not say: $Must) $last"')
    expect(helper).toContain('$last = "(the output does not say: $Above) $last"')
    // the flows of stage zero hold a line against its whole output, as they ran
    for (const other of ['stage-zero.ps1', 'stage-zero-channel.ps1']) expect(read('.github', 'handoff-proof', other)).not.toMatch(/LastLineDecides|-Above/)
    // the row of FFmpeg stands in the doctor's report, above the line that decides
    expect(flow).toContain("Line 'doctor' '0' $Machine[1] '(?m)^PASS: ' -Above '\\(the folder programs of the render\\), the picture encoder libx264 yes, the sound encoder aac yes'")
    expect(flow.match(/ -Above '/g)).toHaveLength(1)
    // every line of the two tools says what it must: none is run for its exit code alone
    const calls = flow.split('\n').filter((l) => /^\s*(?:\$\w+ = Timed \{ )?Line '/.test(l) && /\$(?:Machine|PinLine|PinBlank|FirstDoctor|TestLine|YesRender|RenderLine|CheckLine|YesSend|StatusLine|Wait)\b|relay\.mjs/.test(l))
    expect(calls).toHaveLength(23)
    for (const call of calls) expect(call, call).toMatch(/ (?:'[^']+'|"[^"]+")(?: -Once| -Above '[^']+')?(?: \})?$/)
    expect(flow).toContain("Line $name '0' $line $Said")
    expect(flow).toContain('"(?m)^SAID: BUILDER $($script:B) in [0-9a-f]{40}, pushed$"')
  })

  it('runs the first doctor of the kickoff as a line of its own, and lists the folders of the installed Chrome around it and at the end', () => {
    // the line is the page's, and the tool in the folder is the kickoff's
    expect(pick(page, 'What you do on the kickoff alone', 1)).toEqual(['node C:\\render\\snow-globe-4k\\tool\\tools\\relay-doctor.mjs --folder C:\\render\\snow-globe-4k'])
    expect(flow).toContain("$FirstDoctor = @(Lines-Of $Page 'What you do on the kickoff alone' 1 1)[0]")
    expect(flow).toContain("Line 'first-doctor' '1' $FirstDoctor '(?m)^FAIL: '")
    // its report names the Chrome it started, and that is the Chrome whose folders are listed
    expect(read('tools', 'lib', 'relay-doctor.mjs')).toContain("lines.push(`CHROME: ${c.file ? `${c.version || 'version not read'} at ${c.file}` : 'not found'}`)")
    expect(flow).toContain("Where-Object { $_ -match '^CHROME: ' }")
    expect(flow).toContain('if ($Told -notlike "* at $ChromeExe") { Note "PROBLEM: ')
    // three lists: before this flow starts a Chrome of its own, before the first doctor, after the last line of the tools
    expect(flow.match(/Line 'chrome-folders-(?:first|before|after)' '0' \$ChromeList 'chrome\\\.exe'/g)).toHaveLength(3)
    expect(flow).toContain("$dll = @(Get-ChildItem -LiteralPath $dirs[0] -Recurse -Filter 'chrome.dll'")
    expect(flow).toContain('$changed = Chrome-Changed $ChromeFirst $ChromeBefore')
    expect(flow).toContain('$changed = Chrome-Changed $ChromeBefore @($script:LastOut | Where-Object { $_.Trim() })')
    // a name born or gone between the second list and the third is a problem of the verdict
    const end = flow.slice(at("Line 'chrome-folders-after'"))
    expect(end.slice(0, end.indexOf('Note \'NOT RUN'))).toContain('if ($changed) {\n  Note "PROBLEM: the folders of the installed Chrome do not hold the names they held before the first doctor of the kickoff: $changed"')
    // what the first doctor leaves in the temp folder of the user is listed, with no verdict: the doctor is the kickoff's
    expect(at("Line 'first-doctor'")).toBeLessThan(at("Temp-New 'after the first doctor of the kickoff,"))
  })

  it('writes two words of the Builder that no line of the flow reads, and holds the lines and the entry of the render against them', () => {
    // a word before the yes, which the yes brings into the clone, and a word behind the GO
    expect(flow).toContain("Builder-Says 'builder-word' 'the proof: a word that asks for nothing, written before the yes for the render. No line of this flow reads it.' ''\n$WordN = $script:B\n")
    expect(flow).toContain("$GoN = $script:B\nBuilder-Says 'builder-word-again' 'the proof: a second word that asks for nothing, written behind the GO. No line of this flow reads it.' ''\n")
    // the words the line of the render says, as the tool has them
    expect(F.newBuilderWords(1, 2)).toBe('BUILDER 2 is new in the channel')
    expect(F.newBuilderWords(3, 5)).toBe('BUILDER 4 to 5 are new in the channel')
    expect(flow).toContain('$_ -match "^RUNNING: BUILDER $WordN is new in the channel"')
    expect(flow).toContain('$_ -match "^RUNNING: BUILDER $GoN to $($GoN + 1) are new in the channel"')
    // the entry of the render begins with the GO, the last Builder entry a step had read
    expect(F.progressEntry({ builderN: 4, time: 't', done: 1, total: 2, piecesDone: 0, pieces: 23, secondsPerPicture: 1, ends: '' }).startsWith('After BUILDER 4. ')).toBe(true)
    expect(flow).toContain('if ($Own.Count -and $Own[0] -notmatch "^After BUILDER $GoN\\. ") {\n  Note "PROBLEM: ')
    for (const problem of ['was not named by the first two lines of the render', 'no line of the render named BUILDER $GoN to $($GoN + 1) as new', 'the first entry of the render does not begin After BUILDER $GoN.']) expect(flow, problem).toContain(`Note "PROBLEM: ${problem.startsWith('was') ? 'BUILDER $WordN, a word that the yes for the render brought into the clone and that no step had read, ' : problem.startsWith('no line') ? 'after the GO ' : ''}${problem}`)
  })

  it('takes a name that the stopped render leaves in the temp folder of the user as a problem, and the line of the pin with its blank as one that cannot run', () => {
    expect(flow).toContain("Left-After 'render-stopped' 'the render that a STOP ended' (Stop-Sampler $watch 'render-stopped') 3 'powershell\\.exe'")
    expect(flow).toContain("Temp-New 'after the render that a STOP ended' $TempBeforeRender\nif ($script:TempNew.Count) { Note \"PROBLEM: the render that a STOP ended left ")
    expect(flow).toContain('  $script:TempNew = $new\n')
    // and while the render runs that folder is there in the clone, where the render names it
    expect(flow).toContain('$AwakeTemp = "$Film\\out\\work\\t\\awake"\nif (Test-Path -LiteralPath $AwakeTemp) {')
    expect(flow).toContain("Note 'PROBLEM: while the render runs, the temp folder of the child that keeps the machine awake is not there in the clone (out\\work\\t\\awake)'")
    expect(read('tools', 'lib', 'handoff-render.mjs')).toContain("X.keepAwake(process.pid, { temp: path.join(browserTemp(ctx.H, 'win32'), 'awake') })")
    expect(at("Line 'render-started'")).toBeLessThan(at('$AwakeTemp = '))
    expect(at('$AwakeTemp = ')).toBeLessThan(at("Line 'render-names-the-word'"))
    // the wait is the kickoff's, so what it leaves is listed and makes no verdict
    const wait = flow.slice(at("Temp-New 'after the line that waits for a Builder entry'"))
    expect(wait.slice(0, wait.indexOf('\n', 1) + 40)).not.toContain('PROBLEM')
    // step 7 with its blank: PowerShell refuses the line before node starts
    expect(flow).toContain("$PinBlank = @(Lines-Of $Guide 'Step 7. The check of the pin' 1 1)[0]\n$PinLine = $PinBlank.Replace('<the 40 characters>', $Sha)\n")
    expect(flow).toContain("Line 'pin-unfilled' '127' $PinBlank 'reserved for future use'\nLine 'pin' '0' $PinLine ")
    expect(helper).toContain('$code = 127')
    expect(helper).toContain('$all.Add("PowerShell could not run the line: $($_.Exception.Message)")')
    expect(guide).toContain('Windows PowerShell refuses the `<` before anything starts')
  })

  it("measures the temp folder of the user by its files and bytes as well, and takes a cache of Node that grows under the render's tool as a problem", () => {
    expect(flow).toContain("function Temp-Size([string]$name = '') {")
    // every look names what is gone since the look before, as it names what is new
    expect(flow).toContain('  if ($script:TempSeen) { $gone = @($script:TempSeen | Where-Object { $all -notcontains $_ }) }\n  $script:TempSeen = $all\n')
    expect(flow).toContain('of them new: $what. Gone since the look before: $went. In all it holds $($whole.files) files')
    // and at the end the flow says of each name that was new after the first doctor whether it is still there, and how large
    expect(flow).toContain("Temp-New 'after the first doctor of the kickoff, whose Chrome has the temp folder of the user,' $TempBeforeFirst\n$DoctorNew = @($script:TempNew)\n")
    expect(flow).toContain('Note "MEASURED: of the $($DoctorNew.Count) names that were new in the temp folder of the user after the first doctor of the kickoff, at the end: ')
    expect(at('$DoctorNew = @($script:TempNew)')).toBeLessThan(at('$fate = @($DoctorNew | ForEach-Object {'))
    // the Chrome that the flow starts by itself has a temp folder of its own, and the flow's own is given back at once
    const other = flow.slice(at("$OtherTemp = Join-Path $env:RUNNER_TEMP 'another-chrome-temp'"), at('$Kick = @(Lines-Of'))
    expect(other).toContain('  $env:TEMP = $OtherTemp\n  $env:TMP = $OtherTemp\n  $script:Other = Start-Process ')
    expect(other).toContain(" -PassThru\n  $env:TEMP = $UserTemp\n  $env:TMP = $UserTmp\n")
    expect(flow).toContain("  $script:TempCache = Temp-Size 'node-compile-cache'\n")
    expect(flow).toContain("In all it holds $($whole.files) files and $($whole.bytes) bytes, and Node's cache of compiled code there, node-compile-cache, $($script:TempCache.files) files and $($script:TempCache.bytes) bytes.")
    // what the kickoff's own lines lay there is measured: its first doctor, and its npm ci and build
 const kickoff = ["Temp-New 'before the first doctor of the kickoff, with no name counted as new,' $TempBeforeFirst", "Line 'first-doctor'", "Temp-New 'after the first doctor of the kickoff,", "Line 'npm-ci'", "Line 'build'", "Temp-New 'after the lines of the kickoff that install and build,", "$CacheAtFirst = Temp-Size 'node-compile-cache'", "Line 'pin'"].map(at)
    expect(kickoff).toEqual([...kickoff].sort((a, b) => a - b))
    // from the first line of the render's tool to its last the cache may not change: the tool turns it off for its children
    expect(flow).toContain("if ($script:TempCache.files -ne $CacheAtFirst.files -or $script:TempCache.bytes -ne $CacheAtFirst.bytes) {\n  Note \"PROBLEM: Node's cache of compiled code in the temp folder of the user changed while the render's tool worked,")
    expect(read('tools', 'handoff.mjs')).toContain('X.keepNoCompileCache()')
    expect(read('tools', 'lib', 'handoff-machine.mjs')).toContain("export const NO_COMPILE_CACHE = 'NODE_DISABLE_COMPILE_CACHE'")
    expect(at("Temp-New 'at the end, counted from before the first line of the tool,'")).toBeLessThan(at("Note \"PROBLEM: Node's cache of compiled code"))
    expect(at("Note \"PROBLEM: Node's cache of compiled code")).toBeLessThan(at("Line 'owner-clears-temp'"))
  })

  it('runs the line that the guide gives the owner for the empty folders in his temp folder, and wants them gone', () => {
    const owner = /in a PowerShell of his own, which takes away the empty folders of that kind in his temp folder and nothing else: `([^`]+)`/.exec(guide)?.[1] ?? ''
    expect(owner.startsWith('Get-ChildItem -LiteralPath $env:TEMP -Directory | Where-Object { ')).toBe(true)
    expect(owner.endsWith(' | Remove-Item')).toBe(true)
    // the flow takes the line out of the guide by the same words, and holds the folder against the same rule before and after
    expect(flow).toContain("$OwnerLine = [regex]::Match((Get-Content -Raw -LiteralPath $Guide), 'in a PowerShell of his own, which takes away the empty folders of that kind in his temp folder and nothing else: `([^`]+)`').Groups[1].Value")
    expect(flow).toContain("Line 'owner-clears-temp' '0' $OwnerLine\n")
    const rule = "$_.Name -cmatch '^[a-z0-5]{8}$' -and -not (Get-ChildItem -LiteralPath $_.FullName -Force)"
    expect(owner).toContain(rule)
    expect(flow).toContain(`function Empty-Kept { return @(Get-ChildItem -LiteralPath $env:TEMP -Directory -Force -ErrorAction SilentlyContinue | Where-Object { ${rule} } | ForEach-Object { $_.Name }) }`)
    // a run in which no such folder lay there proves nothing of the line, and a folder that is left is a problem
    // a machine does not always leave such a folder, so the flow lays one itself, with two that the line must leave
    expect(flow).toContain("$LaidEmpty = Join-Path $env:TEMP 'pr0of5aa'\n$LaidFull = Join-Path $env:TEMP 'pr0of5bb'\n$LaidOther = Join-Path $env:TEMP 'proof-of-the-flow'\n")
    for (const [name, of] of [['pr0of5aa', true], ['pr0of5bb', true], ['proof-of-the-flow', false]] as const) expect(/^[a-z0-5]{8}$/.test(name), name).toBe(of)
    expect(flow).toContain("[System.IO.File]::WriteAllText((Join-Path $LaidFull 'kept.txt'), 'a file of the proof')")
    expect(flow).toContain('Note "A SUBSTITUTION OF THE PROOF: a machine does not always leave an empty folder after a wait line, and this one left $($KeptBefore.Count).')
    for (const problem of ['the guide does not hold the line for the owner', 'after the line of the owner $($KeptAfter.Count) empty folders of that kind still lie in the temp folder of the user', 'the line of the owner took more than the empty folders of its one kind']) expect(flow, problem).toContain(`PROBLEM: ${problem}`)
    expect(flow).not.toContain('so this run does not prove that line')
    // what the flow laid and the line left is taken away by the flow, after the last look at the temp folder
    expect(flow).toContain('Remove-Item -LiteralPath $LaidEmpty, $LaidFull, $LaidOther -Recurse -Force -ErrorAction SilentlyContinue\n')
    expect(at("Temp-New 'at the end, counted from before the first line of the tool,'")).toBeLessThan(at("Line 'owner-clears-temp'"))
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
      `Line 'with-its-blank' '127' "node '${tool}' pin --expect <the 40 characters>" 'reserved for future use'`,
      'exit 0',
    ]
    const file = path.join(tmp, 'lines.ps1')
    fs.writeFileSync(file, script.join('\n') + '\n')
    const r = spawnSync(shell as string, ['-NoProfile', '-File', file], { encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: tmp } })
    expect(r.status, r.stderr).toBe(0)
    const rows = Object.fromEntries(fs.readFileSync(path.join(out, 'results.tsv'), 'utf8').trim().split('\n').map((l) => l.split('\t')).map((c) => [c[0], { ok: c[4], last: c[6] }]))
    expect(Object.keys(rows)).toEqual(['whole-output', 'above-alone', 'last', 'no-row', 'made-to-fail', 'to-its-end', 'not-of-the-tools', 'with-its-blank'])
    expect(rows['whole-output']).toEqual({ ok: 'yes', last: 'FAIL: last' })
    expect(rows['above-alone']).toEqual({ ok: 'no', last: '(the last line does not say: (?m)^PASS: ) FAIL: last' })
    expect(rows.last).toEqual({ ok: 'yes', last: 'PASS: last' })
    expect(rows['no-row']).toEqual({ ok: 'no', last: '(the output does not say: a row of the report) PASS: last' })
    expect(rows['made-to-fail'].ok).toBe('yes')
    expect(rows['to-its-end'].ok).toBe('yes')
    expect(rows['not-of-the-tools']).toEqual({ ok: 'yes', last: 'done' })
    // a line that the shell cannot read is ended with the code 127 before anything starts, and says why
    expect(rows['with-its-blank'].ok).toBe('yes')
    expect(rows['with-its-blank'].last).toContain("PowerShell could not run the line: ")
    expect(rows['with-its-blank'].last).toContain("The '<' operator is reserved for future use.")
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
