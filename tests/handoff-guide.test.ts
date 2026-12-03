import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import * as L from '../tools/lib/handoff.mjs'
import * as F from '../tools/lib/handoff-film.mjs'
import { browserTemp, profileRoot } from '../tools/lib/handoff-processes.mjs'
import { blocksOf } from '../.github/handoff-proof/stage-zero-lines.mjs'
import { rel } from '../tools/lib/paths.mjs'

// The guide of the render, RENDER-ON-YOUR-PC.md: what it tells the PC is held here against the tool and the marks of
// the film. That its lines run on Windows as written is proven by the hosted run of .github/handoff-proof/render.ps1.

const guide = fs.readFileSync(rel('RENDER-ON-YOUR-PC.md'), 'utf8')
const readme = fs.readFileSync(rel('tools', 'relay', 'README.md'), 'utf8')
const marks = F.readMarks()
const ROOT = 'C:\\render\\snow-globe-4k'
const TOOL = `node ${ROOT}\\film\\tools\\handoff.mjs `
const SAY = `node ${ROOT}\\tool\\tools\\relay.mjs pc-say `
const SEND = `node ${ROOT}\\send\\tools\\film-parts.mjs send `
const PIN = 'a'.repeat(40)

const blocks: { heading: string; lang: string; lines: string[] }[] = []
{
  let heading = ''
  let open: { heading: string; lang: string; lines: string[] } | null = null
  for (const line of guide.split('\n')) {
    const fence = /^```(\w*)\s*$/.exec(line)
    if (fence && !open) open = { heading, lang: fence[1], lines: [] }
    else if (fence && open) {
      blocks.push(open)
      open = null
    } else if (open) open.lines.push(line)
    else if (/^#{1,2} /.test(line)) heading = line.replace(/^#+ /, '')
  }
}
const lines = blocks.flatMap((b) => b.lines)
const headings = guide.split('\n').filter((l) => l.startsWith('## ')).map((l) => l.slice(3))
const thousands = (n: number) => n.toLocaleString('en-US')

describe('the guide of the render', () => {
  it('names the two files, their pictures and the marks as the film has them', () => {
    const w = marks.films['with-prompt']
    const c = marks.films['without-prompt']
    expect(guide).toContain(`| \`${w.name}\` | ${thousands(w.pictures)} | ${(w.pictures / marks.fps).toFixed(1)} |`)
    expect(guide).toContain(`| \`${c.name}\` | ${thousands(c.pictures)} | ${(c.pictures / marks.fps).toFixed(1)} |`)
    expect(guide).toContain(`${marks.width} x ${marks.height} at ${marks.fps} pictures a second`)
    expect(guide).toContain(`the opening before it, ${marks.opening.pictures} pictures`)
    expect(guide).toContain(`plan ${marks.plan}, plan hash ${marks.planSha256}, engine mark ${marks.engine}`)
    expect(guide).toContain(`\`PASS: pin <the 40 characters> engine ${marks.engine} plan ${marks.planSha256}\``)
    expect(w.pictures).toBe(c.pictures + marks.opening.pictures)
  })

  it('every fenced line is one PowerShell 5.1 line that leans on no folder', () => {
    expect(blocks.length).toBeGreaterThan(8)
    for (const b of blocks) expect(b.lang, b.heading).toBe('powershell')
    for (const line of lines) {
      expect(line, line).not.toMatch(/&&|\|\||\s>\s|\s>>\s|2>&1|`\s*$/)
      expect(line, line).not.toMatch(/^\s*(cd|Set-Location|Push-Location)\b/)
      expect(line, line).not.toMatch(/winget|choco|msiexec|RunAs|Set-ExecutionPolicy|Remove-Item|\brm\b|\bdel\b|\$env:/i)
      expect(line.trim(), line).toBe(line)
      const paths = line.match(/(?<![\w/])[A-Za-z]:\\[^\s,"']*/g) ?? []
      for (const p of paths) expect(p.startsWith(ROOT), `${p} in ${line}`).toBe(true)
      const called = /^node (\S+)/.exec(line)
      if (called) expect(called[1].startsWith(`${ROOT}\\`), line).toBe(true)
    }
  })

  it("every line of the render's tool is one the tool takes, with the channel clone where the word reads the channel", () => {
    const own = lines.filter((l) => l.includes('handoff.mjs'))
    expect(own.length).toBeGreaterThanOrEqual(9)
    const words: string[] = []
    for (const line of own) {
      expect(line.startsWith(TOOL), line).toBe(true)
      const argv = line.slice(TOOL.length).replace('<the 40 characters>', PIN).split(' ')
      const got = F.filmArgs(argv) as any
      expect(got.problem, line).toBeUndefined()
      expect(got.worker, line).toBe(false)
      if (got.relay !== null) expect(got.relay, line).toBe(`${ROOT}\\relay`)
      if (['test', 'approve', 'render', 'check'].includes(got.word)) expect(got.relay, line).toBe(`${ROOT}\\relay`)
      if (got.word === 'pin') expect(got.expect, line).toBe(PIN)
      words.push(got.what ? `${got.word} ${got.what}` : got.word)
    }
    expect(words).toEqual(['status', 'pin', 'setup', 'doctor', 'test', 'approve render', 'render', 'check', 'approve send'])
  })

  it('its steps are the steps the word status names', () => {
    const plan = F.statusPlan({ head: PIN, pin: null, line: (w: string) => w })
    const steps = plan.lines.map((l: string) => Number(/step\s+(\d+)/.exec(l)?.[1]))
    const numbered = headings.map((h) => /^Step (\d+)\. /.exec(h)).filter(Boolean).map((m) => Number(m![1]))
    expect(numbered).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15])
    for (const n of steps) expect(numbered).toContain(n)
    expect(headings).toContain(F.SEND_SECTION)
    expect(headings).toContain(L.PROGRAMS_SECTION)
    expect(readme).toContain(`## ${L.NODE_SECTION}`)
    for (const name of ['To wait', 'After a restart of yourself', 'When to write an entry', L.NODE_SECTION]) expect(guide).toContain(`"${name}"`)
    for (const name of ['To wait', 'After a restart of yourself', 'When to write an entry']) expect(readme).toContain(`## ${name}`)
  })

  it('names what lies outside the folder and is not the tool\'s to move', () => {
    expect(guide).toContain('1. You write and delete nothing outside `C:\\render\\snow-globe-4k`, and the tool writes its files inside it.')
    expect(readme).toContain('4. You write and delete nothing outside `C:\\render\\snow-globe-4k`, and the tools write their files inside it.')
    expect(guide).toContain("Two things lie outside the folder and are not the tool's to move: the installed Google Chrome, which draws the film where it is installed and of which the tool changes nothing, and the caches that the driver of the graphics card keeps for shaders, where it will, for every program that draws; whether the drawing of this film adds to those caches on this PC, and how much, is UNKNOWN on Windows.")
    // the Chrome of the render is the installed one, and what Chrome itself keeps lies in a profile inside the clone
    expect(guide).toContain('drawn once, by the Google Chrome of this PC on its graphics card')
    const work = path.join('r', 'film', 'out', 'work', 'handoff')
    expect(profileRoot(work).startsWith(path.join('r', 'film', 'out', 'work'))).toBe(true)
  })

  it('says what the wait lines leave in the temp folder of the user, and gives the owner the line that takes it away', () => {
    expect(guide).toContain('While you follow this page one thing more may be laid outside the folder, and you leave it there.')
    expect(guide).toContain('Where a wait ends within its first seconds, as it does when a Builder entry is there already, an empty folder of that helper may stay in the temp folder of the user, named with eight small letters and digits: on three hosted Windows machines one stayed for each such wait, on a fourth none.')
    expect(guide).toContain("What the kickoff's own lines laid in that folder before this page, the README names.")
    expect(guide).not.toContain('One thing the job itself leaves outside the folder')
    expect(guide).toContain("The render's own helper has its temp folder inside `film\\` and leaves none there. You remove none of them: rule 1 stands.")
    const owner = /in a PowerShell of his own, which takes away the empty folders of that kind in his temp folder and nothing else: `([^`]+)`/.exec(guide)?.[1] ?? ''
    expect(owner).toBe("Get-ChildItem -LiteralPath $env:TEMP -Directory | Where-Object { $_.Name -cmatch '^[a-z0-5]{8}$' -and -not (Get-ChildItem -LiteralPath $_.FullName -Force) } | Remove-Item")
    expect(guide).toContain('| Remove-Item` The line knows that kind by the form of the name alone: it takes every empty folder in his temp folder whose name is eight characters long, each a small letter or a digit from 0 to 5, whoever left it; it takes no file and no folder that holds anything. Where no such folder was left, that line finds nothing to take and ends with code 0, as it did on the hosted machine that left none, and that is no fault.\n')
    // it is the owner's line and no line of Claude Code: no fenced block holds it, and it takes no folder that holds a name
    expect(lines.some((l) => l.includes('$env:TEMP') || l.includes('Remove-Item'))).toBe(false)
    expect(owner).not.toMatch(/-Recurse|-Force\s*$/)
    // the names that were measured on the hosted machine are of the kind the line knows
    for (const name of ['mokc0pes', 'uyzsld3l', 'gj5itn5h', 'kk2irvf3']) expect(name).toMatch(/^[a-z0-5]{8}$/)
    // the render's own helper: its temp folder is in the clone
    expect(fs.readFileSync(rel('tools', 'lib', 'handoff-render.mjs'), 'utf8')).toContain("X.keepAwake(process.pid, { temp: path.join(browserTemp(ctx.H, 'win32'), 'awake') })")
  })

  it('says of the tool what the tool does to keep its files inside the folder', () => {
    expect(guide).toContain("The tool itself writes inside the folder alone, and it tells the programs it starts to do the same where it can: the temporary files of every Chrome it starts, the profile of that Chrome and the temp folder of its helper that keeps the PC awake lie inside `film\\`, npm and the build are told to keep no cache of compiled code, and no Chrome it starts lays a name beside the installed Chrome. The hosted Windows proof holds the tool to that with its verdict in four places: it fails when the temp folder of that helper is not there inside `film\\` while the render runs, when a name is new in the temp folder of the user after a render that a STOP ended, when Node's cache of compiled code in that folder holds another count of files or of bytes after the last line of the tool than before its first, and when the folders of the installed Chrome hold other names after the last line of the tools than before the first doctor of the kickoff. Its other looks at the temp folder of the user fail nothing and only note what they count: those around the lines of the kickoff, after setup and the doctors, after the short test, after a wait line, after the whole render and at the end.")
    // what the proof holds to it: the four problems of its flow, and its other looks at that folder write none
    const proof = fs.readFileSync(rel('.github', 'handoff-proof', 'render.ps1'), 'utf8')
    for (const held of ['PROBLEM: while the render runs, the temp folder of the child that keeps the machine awake is not there in the clone', 'PROBLEM: the render that a STOP ended left ', "PROBLEM: Node's cache of compiled code in the temp folder of the user changed while the render's tool worked", 'PROBLEM: the folders of the installed Chrome do not hold the names they held before the first doctor of the kickoff']) expect(proof, held).toContain(held)
    const look = proof.slice(proof.indexOf('function Temp-New('), proof.indexOf('# One line of a text in a second Windows PowerShell'))
    expect(look).toContain('Note "MEASURED: $when the temp folder of the user holds')
    expect(look).not.toContain('PROBLEM')
    for (const when of ['before the first doctor of the kickoff', 'after the first doctor of the kickoff', 'after the lines of the kickoff that install and build', 'after setup and the five doctors', 'after the short test', 'after the render that a STOP ended', 'after the line that waits for a Builder entry', 'after the render that ended whole', 'at the end']) expect(proof, when).toContain(`Temp-New '${when}`)
    expect(proof.match(/^Temp-New '/gm)).toHaveLength(9)
    expect(proof.match(/^if \(\$script:TempNew\.Count\) \{ Note "PROBLEM: the render that a STOP ended left /gm)).toHaveLength(1)
    expect(proof.match(/TempNew\.Count/g)).toHaveLength(2)
    const work = path.join('r', 'film', 'out', 'work', 'handoff')
    // Chrome's own temporary files and its profile, and the helper's temp folder: all under the folder of the clone
    for (const inside of [browserTemp(work, 'win32'), profileRoot(work), path.join(browserTemp(work, 'win32'), 'awake')]) expect(inside.startsWith(path.join('r', 'film') + path.sep), inside).toBe(true)
    const render = fs.readFileSync(rel('tools', 'lib', 'handoff-render.mjs'), 'utf8')
    expect(render).toContain("X.keepAwake(process.pid, { temp: path.join(browserTemp(ctx.H, 'win32'), 'awake') })")
    expect(fs.readFileSync(rel('tools', 'lib', 'handoff-processes.mjs'), 'utf8')).toContain('browser = await chromium.launch({ ...opts, env: { ...(opts.env ?? saved), TMPDIR: own, TMP: own, TEMP: own } })')
    // the cache of compiled code: the tool turns it off before it starts a process
    expect(fs.readFileSync(rel('tools', 'handoff.mjs'), 'utf8')).toContain('X.keepNoCompileCache()')
    // beside the installed Chrome: no line of the tools takes away the switches of the driver that keep Chrome from laying its folder
    const tools = fs.readdirSync(rel('tools', 'lib')).filter((n) => n.endsWith('.mjs')).map((n) => fs.readFileSync(rel('tools', 'lib', n), 'utf8')).join('\n')
    expect(tools).not.toMatch(/ignoreDefaultArgs|ignoreAllDefaultArgs/)
  })

  it('the page of the channel says what the lines of the kickoff leave in the temp folder of the user', () => {
    // the promise as it is true: Claude Code and the tools write inside the folder, and what programs keep outside is named
    expect(readme).not.toContain('Nothing is written or deleted outside')
    expect(readme).not.toContain('It changes nothing on the machine')
    expect(readme).toContain('What the programs that these lines start lay in the temp folder of the user is named where it happens, with its size as it was measured: Node\'s cache of compiled code and two temporary files of Chrome at the first doctor, that cache again at `npm ci` and the build, and an empty folder under "To wait". They may grow, your PC may differ, and this page promises nothing about that folder beyond those sentences. You remove none of them.')
    // at the first doctor
    expect(readme).toContain('3. The first doctor. It changes no setting of the machine and writes its report into the folder.')
    expect(readme).toContain('After it, on a hosted Windows machine, three new names lay in the temp folder of the user. One is Node\'s cache of compiled code, the folder `node-compile-cache`, 237,532 bytes: npm lays it when the doctor asks it for its version. Two are temporary files of Chrome, each named by 32 digits and letters in five groups with `.tmp` behind them, 248,531 and 162,041 bytes.')
    // what was there is said, not that it stays: the page names what was not measured
    expect(readme).toContain("Whether the two files came from the doctor's own Chrome, and whether any of the three is still there when the job ends, was not measured when this page was written. They may be larger on your PC.")
    expect(readme).not.toMatch(/stay in the temp folder of the user after it|they stay because/)
    for (const name of ['76dac56c-3f6c-444d-ac5a-824013b6d1cc.tmp', '7e244fae-a5be-4efd-9bfc-d010bf2562bd.tmp']) expect(name.replace(/-/g, '')).toMatch(/^[0-9a-f]{32}\.tmp$/)
    expect(readme).toContain('Beside the installed Chrome the doctor lays nothing: an installed Chrome has its folder `Extensions` already, and only a Chrome that lacks that folder makes it, empty, at such a start.')
    // at npm ci and the build
    expect(readme).toContain("Node's cache of compiled code is no part of npm's cache: npm lays it in the temp folder of the user, in the folder `node-compile-cache`, and these two lines add to it. After both it held 3,152,988 bytes on Linux with the same Node and npm; on Windows its size after these lines was not measured when this page was written. It may grow with every later call of npm, and your PC may differ.")
    // under To wait
    const wait = readme.slice(readme.indexOf('## To wait'), readme.indexOf('## What you do on the kickoff alone'))
    expect(wait).toContain('While it blocks, a small helper of Windows PowerShell keeps the PC awake. Where the line ends within its first seconds, as it does when a Builder entry is there already, an empty folder of that helper may stay in the temp folder of the user, named with eight small letters and digits and 0 bytes large: on three hosted Windows machines one stayed for each such wait, on a fourth none. Your PC may differ.')
    expect(readme).not.toMatch(/an empty folder of that helper stays/)
    // no line of the page deletes in the temp folder of the user: the page names what stays and leaves it there
    for (const b of blocksOf(readme)) for (const l of b.lines) expect(l, l).not.toMatch(/Remove-Item|\$env:TEMP|\$env:TMP\b/)
    // the doctor of the kickoff starts Chrome by itself and asks npm for its version: that is where the two come from
    const doctor = fs.readFileSync(rel('tools', 'lib', 'relay-doctor.mjs'), 'utf8')
    expect(doctor).toContain('child = spawn(file, [...switches, `--user-data-dir=${profile}`,')
    expect(fs.readFileSync(rel('tools', 'lib', 'handoff-machine.mjs'), 'utf8')).toContain("version: run(process.execPath, [npm, '--version']).out.trim()")
    // the page keeps its length: the lines after these keep their numbers
    expect(readme.split('\n')).toHaveLength(230)
  })

  it('says that the line of the pin cannot run with its blank still in it', () => {
    expect(guide).toContain('Left as it stands, with `<the 40 characters>` in it, the line cannot run: Windows PowerShell refuses the `<` before anything starts, and the tool takes nothing but the 40 characters of a commit. The line that `status` names for this step holds the same blank.')
    // the tool: nothing but 40 characters of a commit passes, and the line of status holds a blank of the same kind
    const given = F.pinVerdict({ expect: '<the 40 characters>', head: PIN, engine: marks.engine, planSha256: marks.planSha256, marks })
    expect(given.pass).toBe(false)
    expect(given.differs.join(' ')).toContain('the pin given with --expect is not the 40 characters of a commit: <the 40 characters>')
    const next = F.statusPlan({ head: PIN, pin: null, line: (w: string) => w })
    expect(JSON.stringify(next)).toContain('pin --expect <the 40 characters of the RENDER PIN entry>')
    // two lines of the guide carry the blank: the check of the pin, and the sending
    const blank = lines.filter((l) => l.includes('<the 40 characters>'))
    expect(blank).toHaveLength(2)
    expect(blank[0]).toBe(`${TOOL}pin --expect <the 40 characters>`)
    expect(blank[1]).toContain(' --pin <the 40 characters> ')
  })

  it('says of the entries while the render runs what the page of the channel says', () => {
    // the render writes the entry of the half hour by itself, and an answer to the Builder is written all the same
    const when = readme.slice(readme.indexOf('## When to write an entry'))
    expect(when).toContain("- While a render runs: at least every 30 minutes, with the pictures done, the seconds a picture and the hour you expect it to end. The render's watching line writes this entry by itself.")
    expect(when).toContain('- Answers to what the Builder asked.')
    expect(guide).toContain('While the line says `RUNNING:` you write no entry about the progress. An answer to a Builder entry you do write, as the README says under "When to write an entry".')
    expect(guide).toContain('where one asks something, write your answer as an entry. Then run the render line again.')
    expect(guide).not.toContain('You write no entry of your own')
    // the entry of the render names what was read, as the tool has it
    expect(guide).toContain('Its first words name the last Builder entry that a step has read, not one that only lies in the clone.')
    expect(F.newBuilderWords(1, 3)).toBe('BUILDER 2 to 3 are new in the channel')
    expect(guide).toContain('- `RUNNING:` that names a new Builder entry, or several: the render goes on in the background.')
  })

  it('names the numbers of the short test and the render as the tool has them', () => {
    const drawn = F.TEST_STRETCHES.reduce((n: number, s: { first: number; last: number }) => n + s.last - s.first + 1, 0)
    expect(F.REF_FRAMES).toHaveLength(12)
    expect(guide).toContain('Twelve of them it holds against the reference pictures')
    expect(guide).toContain(`${drawn} of them, two stretches of the cut, it encodes`)
    expect(F.TEST_STRETCHES).toHaveLength(2)
    // the rate: 37 dB is asked of 50 and of 65, and at 80, the last, the floor of the render decides
    const top = F.RATES.at(-1)
    expect(F.RATES).toEqual([50, 65, 80])
    expect(guide).toContain(`the first of ${F.RATES.slice(0, -1).join(' and ')} Mbit/s at which the weakest picture lies ${F.RATE_WANTS_DB} dB or more from its source, and ${top} Mbit/s where neither reaches that. At ${top} Mbit/s the test passes when the weakest picture lies ${F.FLOOR_DB} dB or more from its source, the floor that every piece of the render is held to, and fails under it.`)
    expect(F.rateAfter(50, F.RATE_WANTS_DB)).toEqual({ rate: 50, again: false, pass: true })
    expect(F.rateAfter(50, F.RATE_WANTS_DB - 0.1)).toEqual({ rate: 65, again: true, pass: false })
    expect(F.rateAfter(65, F.RATE_WANTS_DB - 0.1)).toEqual({ rate: top, again: true, pass: false })
    expect(F.rateAfter(top, F.FLOOR_DB)).toEqual({ rate: top, again: false, pass: true })
    expect(F.rateAfter(top, F.FLOOR_DB - 0.1)).toEqual({ rate: top, again: false, pass: false })
    expect(guide).toContain(`every ${F.CHANNEL_SECONDS / 60} minutes, it reads the Builder's log`)
    expect(guide).toContain(`When GitHub gives no answer within ${F.CHANNEL_ASK_SECONDS} seconds, the render goes on and asks again after ${F.channelPause(1) / 60} minutes, then every ${F.CHANNEL_SECONDS_MOST / 60} minutes, until GitHub answers.`)
    expect(guide).toContain(`Every ${F.ENTRY_MINUTES} minutes it writes an entry of its own`)
    expect(guide).toContain('`PASS:` with exit code 0, `FAIL:` with exit code 1, `RUNNING:` with exit code 3')
    expect([L.EXIT.PASS, L.EXIT.FAIL, L.EXIT.RUNNING]).toEqual([0, 1, 3])
  })

  it('every entry it asks for is sent by the line of the channel, with files that the tool writes under those names', () => {
    const says = lines.filter((l) => l.includes('relay.mjs'))
    expect(says).toHaveLength(2)
    const H = `${ROOT}\\film\\out\\work\\handoff\\`
    const files = says.map((line) => {
      expect(line.startsWith(`${SAY}--clone ${ROOT}\\relay --text ${ROOT}\\notes\\entry.txt --files `), line).toBe(true)
      return line.split(' --files ')[1].split(',')
    })
    expect(files[0]).toEqual(['pin', 'setup', 'doctor'].map((w) => `${H}report-${w}.txt`))
    expect(files[1]).toEqual([`${H}report-test.txt`, ...[1, 2, 3].map((n) => `${H}test\\${F.testSheetName(n)}`)])
    expect(F.TEST_SHEETS).toBe(3)
    for (const word of ['render', 'check']) expect(guide).toContain(`\`${H}report-${word}.txt\``)
    for (const first of ['PIN, SETUP AND DOCTOR PASSED.', 'THE SHORT TEST PASSED.', 'THE SHORT TEST FAILED.', 'THE RENDER IS WHOLE.', 'THE CHECK OF THE FILES PASSED.', 'THE CHECK OF THE FILES FAILED.', 'THE FILES ARE SENT.']) expect(guide).toContain(`\`After BUILDER N. <time>, ${first}\``)
  })

  it('the line of the sending binds the pin and the two names of this render', () => {
    const send = lines.filter((l) => l.includes('film-parts.mjs'))
    expect(send).toHaveLength(1)
    const line = send[0]
    expect(line.startsWith(`${SEND}--film ${ROOT}\\film --clone ${ROOT}\\parts `), line).toBe(true)
    expect(line).toContain(' --pin <the 40 characters> ')
    expect(line.endsWith(` --names "${marks.films['with-prompt'].name}/${marks.films['without-prompt'].name}"`), line).toBe(true)
    expect(line).toContain(' --author "Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>" ')
    expect(line).toContain(' --trailer "Co-authored-by: Perplexity <noreply@perplexity.ai>" ')
    expect(line).not.toContain('--manifest-sha256')
    // the whole line, word for word: none of the repository, the branch, the author, the trailer, the pin and the
    // names can go from it unseen. The repository and the branch of the parts are those the proof gives the kickoff.
    const repo = 'https://github.com/BrandonChurch93/Snow-Globe-Perplexity'
    const branch = 'film/4k-parts'
    const proof = fs.readFileSync(rel('.github', 'handoff-proof', 'render.ps1'), 'utf8')
    expect(proof).toContain(`$env:STAGE_ZERO_REPO = '${repo}'`)
    expect(proof).toContain(`$env:STAGE_ZERO_PARTS_BRANCH = '${branch}'`)
    const whole = [
      `${SEND}--film ${ROOT}\\film --clone ${ROOT}\\parts`,
      `--repo ${repo}`,
      `--branch ${branch}`,
      '--author "Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>"',
      '--trailer "Co-authored-by: Perplexity <noreply@perplexity.ai>"',
      '--pin <the 40 characters>',
      `--names "${marks.films['with-prompt'].name}/${marks.films['without-prompt'].name}"`,
    ]
    expect(line).toBe(whole.join(' '))
    for (let i = 1; i < whole.length; i++) expect(whole.filter((_, k) => k !== i).join(' '), whole[i]).not.toBe(line)
    expect(guide).toContain('`check.json`')
  })

  it('installs nothing for the whole machine and leaves no word of the earlier film', () => {
    const block = blocks.find((b) => b.heading === L.PROGRAMS_SECTION)
    expect(block?.lines).toHaveLength(5)
    expect(block!.lines[1]).toContain('https://github.com/GyanD/codexffmpeg/releases/download/8.0.1/ffmpeg-8.0.1-essentials_build.zip')
    expect(block!.lines[2]).toMatch(/-eq '[0-9a-f]{64}'/)
    for (const l of block!.lines) expect(l).toContain(`${ROOT}\\programs`)
    for (const word of ['winget', 'administrator rights']) expect(guide.split(word).length - 1, word).toBe(word === 'winget' ? 0 : 1)
    expect(guide).toContain('without administrator rights')
    for (const old of ['1920', '1080', '3600', '3,600', 'film-b', 'upload', 'Desktop', 'OneDrive', 'his words', 'Brandon wrote', '2.2', '2.5', 'loop.mp4', 'screenshot.png']) expect(guide, old).not.toContain(old)
    expect(guide).not.toMatch(/\u2014|!/)
  })
})
