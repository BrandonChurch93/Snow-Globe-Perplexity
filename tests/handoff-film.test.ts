import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import * as F from '../tools/lib/handoff-film.mjs'
import * as R from '../tools/lib/relay.mjs'
import { CARD_ENV, cardOptions } from '../tools/lib/handoff-processes.mjs'
import * as W from '../tools/lib/handoff-render.mjs'
import * as X from '../tools/lib/handoff-machine.mjs'

const ROOT = path.resolve(__dirname, '..')
const marks = F.readMarks()
const PIN = 'a'.repeat(40)
const at = R.mountainTime(new Date('2026-12-03T03:00:00Z'))
const entry = (n: number, body: string) => R.formatEntry({ who: 'builder', n, time: at, body })
const log = (...bodies: string[]) => [R.HEADS.builder, '', ...bodies.map((body, i) => entry(i + 1, body))].join('\n')
const LINE = (words: string) => `node /film/tools/handoff.mjs ${words}`
const decide = (what: string, verdict: any, text: string) => {
  const state = R.builderState(text)
  return F.approval({ what, verdict, stop: R.stoppedFor(state, what), answer: verdict?.builderLast == null ? null : R.answered(state, what, verdict.builderLast), line: LINE })
}

describe('the Builder entries that a step has read', () => {
  const state = (...bodies: string[]) => R.builderState(log(...bodies))
  const pcLog = (...bodies: string[]) => [R.HEADS.pc, '', ...bodies.map((body, i) => R.formatEntry({ who: 'pc', n: i + 1, time: at, body }))].join('\n')
  const pc = (...bodies: string[]) => R.parseLog(pcLog(...bodies), 'pc').entries
  const word = 'a word for Claude Code that no line has named yet'

  it('counts the pin that the check passed on, and no entry that only lies in the clone', () => {
    // the Builder wrote a word while the short test ran: test and approve brought it into the clone, and no step read it
    expect(F.builderRead({ builder: state(`RENDER PIN ${PIN}`, word), pc: pc('After BUILDER 1. 9 PM, THE SHORT TEST PASSED.'), pin: PIN })).toBe(1)
    expect(F.builderRead({ builder: state(`RENDER PIN ${PIN}`, word), pin: PIN })).toBe(1)
    expect(F.builderRead({ builder: state(`RENDER PIN ${PIN}`, word), pin: 'b'.repeat(40) })).toBe(0)
    expect(F.builderRead({ builder: state(`RENDER PIN ${PIN}`, word) })).toBe(0)
    // the first entry that names the pin counts, not one that names it again behind a word no step has read
    expect(F.builderRead({ builder: state(`RENDER PIN ${PIN}`, word, `RENDER PIN ${PIN}`), pin: PIN })).toBe(1)
    expect(F.builderRead({ builder: state(), pin: PIN })).toBe(0)
  })

  it('counts what a whole entry of the PC names in its first words, and never more than the Builder has written', () => {
    const builder = state(`RENDER PIN ${PIN}`, word, 'a second word')
    expect(F.builderRead({ builder, pc: pc('After BUILDER 1. 9 PM, PIN, SETUP AND DOCTOR PASSED.', 'After BUILDER 2. 10 PM, an answer.'), pin: PIN })).toBe(2)
    expect(F.builderRead({ builder, pc: pc('After BUILDER 3. 10 PM, an answer.', 'After BUILDER 1. 11 PM, a later entry that names less.') })).toBe(3)
    expect(F.builderRead({ builder, pc: pc('After BUILDER 9. 10 PM, a number the Builder never wrote.') })).toBe(3)
    expect(F.builderRead({ builder, pc: pc('An answer. After BUILDER 2. is not its first word.') })).toBe(0)
    expect(F.builderRead({ builder, pc: pc('After BUILDER 2, with no full stop behind the number.') })).toBe(0)
    // an entry of the render names what was read, so it raises nothing
    const own = F.progressEntry({ builderN: 1, time: '9 PM', done: 1, total: 2, piecesDone: 0, pieces: 23, secondsPerPicture: 3, ends: '' })
    expect(F.builderRead({ builder, pc: pc(own, own), pin: PIN })).toBe(1)
  })

  it('counts the STOP that stands last and the GO render after it, and a GO render that answered a verdict', () => {
    expect(F.builderRead({ builder: state(`RENDER PIN ${PIN}`, 'STOP'), pin: PIN })).toBe(2)
    expect(F.builderRead({ builder: state(`RENDER PIN ${PIN}`, 'STOP', 'GO render'), pin: PIN })).toBe(3)
    expect(F.builderRead({ builder: state(`RENDER PIN ${PIN}`, 'STOP', 'GO send'), pin: PIN })).toBe(2)
    expect(F.builderRead({ builder: state(`RENDER PIN ${PIN}`, 'GO render', 'STOP'), pin: PIN })).toBe(1)
    // a GO render that the tool did not need is a word like any other, until a record says it answered a verdict
    expect(F.builderRead({ builder: state(`RENDER PIN ${PIN}`, 'GO render'), pin: PIN })).toBe(1)
    expect(F.builderRead({ builder: state(`RENDER PIN ${PIN}`, 'GO render'), pin: PIN, answered: [2, null, undefined] })).toBe(2)
    // a word before the STOP ends the count: the line of the render names it, with the STOP and the GO behind it
    const gap = state(`RENDER PIN ${PIN}`, word, 'STOP', 'GO render')
    expect(F.builderRead({ builder: gap, pin: PIN })).toBe(1)
    expect(F.builderRead({ builder: gap, pc: pc('After BUILDER 2. 10 PM, an answer.'), pin: PIN })).toBe(4)
  })

  it('is read from the two logs of the clone and the records of the tool, by the worker and by the line alike', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'builder read '))
    try {
      const H = path.join(dir, 'handoff')
      fs.mkdirSync(path.join(dir, 'relay'), { recursive: true })
      fs.mkdirSync(H)
      const text = log(`RENDER PIN ${PIN}`, 'GO render', word)
      fs.writeFileSync(path.join(dir, 'relay', 'from-builder.md'), text)
      const b = { clone: dir, state: R.builderState(text) }
      // no log of the PC yet: the pin alone
      expect(W.builderRead(b, PIN, W.builderAnswers({ H }, b.state, PIN))).toBe(1)
      fs.writeFileSync(path.join(dir, 'relay', 'from-pc.md'), pcLog('After BUILDER 1. 9 PM, THE SHORT TEST FAILED.'))
      expect(W.builderAnswers({ H }, b.state, PIN)).toEqual([null, null])
      // the yes for the render came by BUILDER 2, on this head
      fs.writeFileSync(path.join(H, 'approve-render.json'), JSON.stringify({ what: 'render', by: 'builder', entry: 2, head: PIN }))
      expect(W.builderAnswers({ H }, b.state, PIN)).toEqual([2, null])
      expect(W.builderRead(b, PIN, W.builderAnswers({ H }, b.state, PIN))).toBe(2)
      expect(W.builderAnswers({ H }, b.state, 'c'.repeat(40))).toEqual([null, null])
      // a render that was held after BUILDER 1 is lifted by the same GO
      fs.rmSync(path.join(H, 'approve-render.json'))
      fs.writeFileSync(path.join(H, 'render-hold.json'), JSON.stringify({ head: PIN, builderLast: 1, why: 'x', time: 't' }))
      expect(W.builderAnswers({ H }, b.state, PIN)).toEqual([null, 2])
      fs.writeFileSync(path.join(H, 'render-hold.json'), JSON.stringify({ head: PIN, builderLast: 2, why: 'x', time: 't' }))
      expect(W.builderAnswers({ H }, b.state, PIN)).toEqual([null, null])
      // an answer of Claude Code to the word raises the count to it
      fs.writeFileSync(path.join(dir, 'relay', 'from-pc.md'), pcLog('After BUILDER 1. 9 PM, THE SHORT TEST FAILED.', 'After BUILDER 3. 10 PM, an answer.'))
      expect(W.builderRead(b, PIN, [])).toBe(3)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
    // the worker writes that number into its entry, and the line starts its count of the new entries there
    const worker = fs.readFileSync(path.join(ROOT, 'tools', 'lib', 'handoff-render.mjs'), 'utf8')
    expect(worker).toContain('F.progressEntry({ builderN: builderRead(b, stand.pin, answered), ')
    expect(worker).not.toContain('builderN: b.state.last')
    const line = fs.readFileSync(path.join(ROOT, 'tools', 'handoff.mjs'), 'utf8')
    expect(line).toContain("if (cmd === 'render') writeJson(file('builder-seen.json'), { n: await builderReadInClone(relayOf(OWN_ARGS)) })")
    expect(line).toContain('return Film.builderRead({ clone: dir, state }, head, Film.builderAnswers({ H }, state, head))')
    expect(line).toContain('${F.newBuilderWords(told, now.builderLast)} and the render goes on in the background.')
  })

  it('the line of the render names one new entry, or the first and the last of several', () => {
    expect(F.newBuilderWords(1, 2)).toBe('BUILDER 2 is new in the channel')
    expect(F.newBuilderWords(1, 4)).toBe('BUILDER 2 to 4 are new in the channel')
    expect(F.newBuilderWords(0, 1)).toBe('BUILDER 1 is new in the channel')
  })
})

describe('the marks of the film', () => {
  it('are whole and carry the numbers of the delivered finals', () => {
    expect(F.marksProblems(marks)).toEqual([])
    expect(marks.cut.pictures).toBe(4608)
    expect(marks.opening.pictures).toBe(738)
    expect(marks.films['with-prompt']).toMatchObject({ name: 'Snow Globe Seasons - With Prompt - 3840x2160.mp4', pictures: 5346 })
    expect(marks.films['without-prompt']).toMatchObject({ name: 'Snow Globe Seasons - Without Prompt - 3840x2160.mp4', pictures: 4608 })
    expect([marks.width, marks.height, marks.fps, marks.tier]).toEqual([3840, 2160, 60, 'final'])
  })
  it('are refused when a number or a sum is missing', () => {
    expect(F.marksProblems(null)).toHaveLength(1)
    expect(F.marksProblems({ ...marks, engine: 'x' }).join(' ')).toContain('engine')
    expect(F.marksProblems({ ...marks, cut: { pictures: 4000 } }).join(' ')).toContain('the opening and the cut together')
  })
  it('give the size the encoder aims at', () => {
    expect(Math.round(F.expectedBytes(marks, 'without-prompt') / 1e6)).toBe(483)
    expect(Math.round(F.expectedBytes(marks, 'with-prompt') / 1e6)).toBe(560)
  })
})

describe('the check of the pin', () => {
  const good = { expect: PIN, head: PIN, dirty: [], engine: marks.engine, planSha256: marks.planSha256, marks }
  it('passes on the pin with a clean tree and both marks, and prints them', () => {
    const v = F.pinVerdict(good)
    expect(v.pass).toBe(true)
    expect(v.sentence).toBe(`pin ${PIN} engine ${marks.engine} plan ${marks.planSha256}`)
  })
  it('says in one line what differs', () => {
    expect(F.pinVerdict({ ...good, head: 'b'.repeat(40) }).sentence).toBe(`the head is ${'b'.repeat(40)} and the pin is ${PIN}`)
    expect(F.pinVerdict({ ...good, dirty: [' M src/a.ts', '?? x'] }).sentence).toContain('the tree is not clean: 2 paths changed or new, the first M src/a.ts')
    expect(F.pinVerdict({ ...good, engine: '0'.repeat(16) }).sentence).toContain(`the engine mark worked out here is ${'0'.repeat(16)} and the finals' is ${marks.engine}`)
    expect(F.pinVerdict({ ...good, planSha256: 'f'.repeat(64) }).sentence).toContain('the plan hash worked out here')
    expect(F.pinVerdict({ ...good, expect: 'main' }).sentence).toContain('not the 40 characters of a commit')
    expect(F.pinVerdict({ ...good, expect: undefined }).pass).toBe(false)
    const all = F.pinVerdict({ ...good, head: 'b'.repeat(40), dirty: ['?? x'], engine: '', planSha256: '' })
    expect(all.differs).toHaveLength(4)
    expect(all.sentence).not.toContain('\n')
  })
})

describe('the chunks of the render', () => {
  const spans = [{ first: 0, last: 215 }, { first: 216, last: 431 }, { first: 432, last: 1151 }]
  it('are 30 pictures, more on a fast card, fewer where 30 would pass eight minutes', () => {
    expect(F.chunkSize(undefined)).toBe(30)
    expect(F.chunkSize(8)).toBe(30)
    expect(F.chunkSize(3)).toBe(80)
    expect(F.chunkSize(0.2)).toBe(240)
    expect(F.chunkSize(40)).toBe(12)
    expect(F.chunkSize(900)).toBe(2)
    for (const s of [0.2, 1, 3, 8, 16, 40, 100]) expect(F.chunkSize(s) * s).toBeLessThanOrEqual(480)
  })
  it('never cross the border of a piece and draw every picture once', () => {
    const chunks = F.chunkPlan(spans, 50)
    const drawn = chunks.flatMap((c) => Array.from({ length: c.last - c.first + 1 }, (_, i) => c.first + i))
    expect(drawn).toEqual(Array.from({ length: 1152 }, (_, i) => i))
    for (const c of chunks) expect(c.first >= spans[c.piece].first && c.last <= spans[c.piece].last).toBe(true)
    expect(chunks.filter((c) => c.ends).map((c) => c.last)).toEqual([215, 431, 1151])
  })
  it('take the next rate while the weakest picture lies under 37 dB, and pass at the floor of 36', () => {
    expect(F.rateAfter(50, 41.3)).toEqual({ rate: 50, again: false, pass: true })
    expect(F.rateAfter(50, 36.4)).toEqual({ rate: 65, again: true, pass: false })
    expect(F.rateAfter(65, 36.9)).toEqual({ rate: 80, again: true, pass: false })
    expect(F.rateAfter(80, 36.4)).toEqual({ rate: 80, again: false, pass: true })
    expect(F.rateAfter(80, 35.9)).toEqual({ rate: 80, again: false, pass: false })
    expect(() => F.rateAfter(20, 40)).toThrow()
  })
})

describe('the three former stops: who says yes', () => {
  const passed = { state: 'PASS', builderLast: 1, time: '2026-12-03T03:10:00.000Z' }
  const failed = { state: 'FAIL', builderLast: 1, time: '2026-12-03T03:10:00.000Z' }
  it('builds a log the channel reads', () => {
    expect(R.builderState(log(`RENDER PIN ${PIN}`, 'Seen.\nGO render')).last).toBe(2)
  })
  it('a verdict that passed goes on by the kickoff, with no Builder entry', () => {
    for (const what of ['render', 'send']) expect(decide(what, passed, log(`RENDER PIN ${PIN}`))).toMatchObject({ ok: true, by: 'kickoff', entry: null })
  })
  it('a verdict that failed waits', () => {
    const got = decide('render', failed, log(`RENDER PIN ${PIN}`))
    expect(got).toMatchObject({ ok: false, by: null })
    expect(got.why).toContain('no whole Builder entry after BUILDER 1 says GO render')
    expect(decide('send', failed, log(`RENDER PIN ${PIN}`)).why).toContain('GO send')
  })
  it('a Builder entry after the failed verdict answers, and the record names it', () => {
    const got = decide('render', failed, log(`RENDER PIN ${PIN}`, 'I have seen the sheet.\nGO render'))
    expect(got).toMatchObject({ ok: true, by: 'builder', entry: 2 })
    expect(F.approvalRecord({ what: 'render', got, verdict: failed, head: PIN, time: 't' })).toMatchObject({ what: 'render', by: 'builder', entry: 2, verdict: 'FAIL', verdictTime: failed.time, builderLast: 1, head: PIN })
    expect(decide('send', failed, log(`RENDER PIN ${PIN}`, 'GO send'))).toMatchObject({ ok: true, by: 'builder', entry: 2 })
  })
  it('a GO written before the failed verdict, or for the other step, does not answer it', () => {
    expect(decide('render', { ...failed, builderLast: 2 }, log(`RENDER PIN ${PIN}`, 'GO render')).ok).toBe(false)
    expect(decide('send', failed, log(`RENDER PIN ${PIN}`, 'GO render')).ok).toBe(false)
  })
  it('a half written entry is not acted on', () => {
    const open = entry(2, 'GO render').split('\n').filter((l) => !/^END OF ENTRY/.test(l)).join('\n')
    expect(decide('render', failed, [log(`RENDER PIN ${PIN}`), open].join('\n')).ok).toBe(false)
  })
  it('a STOP refuses even a verdict that passed, until a later entry says GO', () => {
    const stopped = decide('render', passed, log(`RENDER PIN ${PIN}`, 'STOP'))
    expect(stopped).toMatchObject({ ok: false, entry: 2 })
    expect(stopped.why).toContain('BUILDER 2 says STOP')
    expect(decide('render', passed, log(`RENDER PIN ${PIN}`, 'STOP', 'GO render'))).toMatchObject({ ok: true, by: 'kickoff' })
    expect(decide('render', failed, log(`RENDER PIN ${PIN}`, 'GO render', 'STOP')).ok).toBe(false)
  })
  it('refuses without a verdict, without --relay after a failure, and for another word', () => {
    expect(decide('render', null, log()).why).toBe('there is no record of the short test (test.json). Run this line first: node /film/tools/handoff.mjs test')
    expect(decide('send', null, log()).why).toBe('there is no record of the check of the files (check.json). Run this line first: node /film/tools/handoff.mjs check')
    expect(decide('render', { state: 'FAIL', builderLast: null }, log('GO render')).why).toContain('was run without --relay, so no Builder entry can be held against it. Run this line: node /film/tools/handoff.mjs test')
    expect(decide('film', passed, log()).ok).toBe(false)
  })
  it('a yes holds for its own verdict on its own head alone', () => {
    const record = F.approvalRecord({ what: 'render', got: decide('render', passed, log()), verdict: passed, head: PIN, time: 't' })
    expect(F.approvalStands(record, passed, PIN)).toBe('')
    expect(F.approvalStands(record, passed, 'b'.repeat(40))).toContain('the head is')
    expect(F.approvalStands(record, { ...passed, time: 'later' }, PIN)).toContain('earlier verdict')
    expect(F.approvalStands(null, passed, PIN)).toBe('no yes is recorded')
  })
})

describe('the records of the render', () => {
  const files = [
    { name: marks.films['with-prompt'].name, path: 'C:\\render\\a.mp4', bytes: 560000000, sha256: '1'.repeat(64), extra: 1 },
    { name: marks.films['without-prompt'].name, path: 'C:\\render\\b.mp4', bytes: 483000000, sha256: '2'.repeat(64) },
  ]
  it('the record of the files carries what the sending tool reads, and PASS only when it is whole', () => {
    const r = F.checkRecord({ pass: true, pin: PIN, engine: marks.engine, planSha256: marks.planSha256, files, time: 't' })
    expect(r).toMatchObject({ verdict: 'PASS', pin: PIN, engine: marks.engine, planSha256: marks.planSha256 })
    expect(Object.keys(r.files[0])).toEqual(['name', 'path', 'bytes', 'sha256'])
    expect(F.checkRecord({ pass: false, pin: PIN, engine: marks.engine, planSha256: marks.planSha256, files, time: 't' }).verdict).toBe('FAIL')
    expect(F.checkRecord({ pass: true, pin: 'main', engine: marks.engine, planSha256: marks.planSha256, files, time: 't' }).verdict).toBe('FAIL')
    expect(F.checkRecord({ pass: true, pin: PIN, engine: marks.engine, planSha256: marks.planSha256, files: files.slice(0, 1), time: 't' }).verdict).toBe('FAIL')
    expect(F.checkRecord({ pass: true, pin: PIN, engine: marks.engine, planSha256: marks.planSha256, files: [files[0], { ...files[1], sha256: 'no' }], time: 't' }).verdict).toBe('FAIL')
    expect(F.checkRecord({ pass: true, pin: PIN, engine: '', planSha256: marks.planSha256, files, time: 't' }).verdict).toBe('FAIL')
    expect(F.checkRecord({ pass: true, pin: PIN, engine: marks.engine, planSha256: 'f2af', files, time: 't' }).verdict).toBe('FAIL')
  })
  it('the entry of every 30 minutes begins as the channel wants and names pictures, pace and hour', () => {
    const text = F.progressEntry({ builderN: 4, time: '9:14:07 PM Mountain, December 2', done: 1230, total: 4608, piecesDone: 5, pieces: 21, secondsPerPicture: 3.26, ends: '12:40 AM Mountain, December 3' })
    expect(text.startsWith('After BUILDER 4. 9:14:07 PM Mountain, December 2, RENDER GOES ON. ')).toBe(true)
    expect(text).toContain('1230 of 4608 pictures of the cut drawn, 3.3 s a picture, 5 of 21 pieces')
    expect(text).toContain('It expects to end at about 12:40 AM Mountain, December 3.')
    expect(text).not.toMatch(/[\u2014!]/)
  })
  it('the forecast counts the pictures left by the pace of their take, and the longer lane decides', () => {
    const takes = [
      { id: 'a', kind: 'single', first: 0, last: 99 },
      { id: 'g', kind: 'globes', first: 100, last: 199 },
    ]
    const pace = { single: 3, globes: { g: 12 } }
    const f = F.forecast({ takes, pace, now: 0 })
    expect(f).toMatchObject({ left: 200, drawSeconds: 1500, encodeSeconds: 0, seconds: 1500, hours: 0.4 })
    expect(f.endsAt.getTime()).toBe(1500000)
    expect(F.forecast({ takes, drawn: (i: number) => i < 150, pace, drawMoreSeconds: 60, moreSeconds: 30, now: 0 })).toMatchObject({ left: 50, drawSeconds: 660, seconds: 690 })
    expect(F.forecast({ takes, pace, encodePictures: 200, encodeSecondsPerPicture: 20, now: 0 })).toMatchObject({ encodeSeconds: 2000, seconds: 2000 })
    const shake = { id: 's', kind: 'shake', first: 0, last: 1 }
    expect(F.paceOf(shake, { single: 3 })).toBe(3)
    expect(F.paceOf(shake, { single: 3, byKind: { shake: 5 } })).toBe(5)
    expect(F.paceOf(shake, { single: 3, byKind: { shake: 5 }, byTake: { s: 7 } })).toBe(7)
    expect(F.roomNeed({ pngBytes: 13e6, pieceMost: 720, rate: 50, marks }).all).toBeGreaterThan(3 * 720 * 13e6)
  })
  it('status names the step the records stand at and the next line, whole', () => {
    const time = '2026-12-03T03:10:00.000Z'
    const plan = (r: Record<string, any>) => F.statusPlan({ head: PIN, line: LINE, ...r } as any)
    expect(plan({ pin: null })).toMatchObject({ step: 7, word: 'pin', line: 'node /film/tools/handoff.mjs pin --expect <the 40 characters of the RENDER PIN entry>' })
    const pin = { pass: true, head: PIN }
    expect(plan({ pin: { pass: true, head: 'b'.repeat(40) } }).word).toBe('pin')
    expect(plan({ pin, ended: { setup: { state: 'PASS' } } })).toMatchObject({ word: 'doctor', line: 'node /film/tools/handoff.mjs doctor' })
    const ended: Record<string, any> = { setup: { state: 'PASS' }, doctor: { state: 'PASS' } }
    expect(plan({ pin, ended, relay: 'C:\\r' })).toMatchObject({ step: 9, line: 'node /film/tools/handoff.mjs test --relay C:\\r' })
    expect(plan({ pin, ended }).line).toBe('node /film/tools/handoff.mjs test --relay <the channel clone>')
    const test = { state: 'FAIL', time, head: PIN }
    expect(plan({ pin, ended, test }).word).toBe('approve render')
    const render = { what: 'render', head: PIN, verdictTime: time }
    expect(plan({ pin, ended, test, approvals: { render } })).toMatchObject({ step: 11, word: 'render' })
    expect(plan({ pin, ended, test: { ...test, time: 'later' }, approvals: { render } }).word).toBe('approve render')
    const done = { ...ended, render: { state: 'PASS' } }
    const check = { state: 'PASS', time, head: PIN }
    expect(plan({ pin, ended: done, test, approvals: { render } }).word).toBe('check')
    expect(plan({ pin, ended: done, test, check, approvals: { render } }).word).toBe('approve send')
    const send = { what: 'send', head: PIN, verdictTime: time }
    const last = plan({ pin, ended: done, test, check, approvals: { render, send } })
    expect(last).toMatchObject({ step: 14, word: 'send' })
    expect(last.line).toContain(`under "${F.SEND_SECTION}" of RENDER-ON-YOUR-PC.md, with the 40 characters of the pin in it`)
    expect(last.line).toContain("a line for the sending in the Builder's own entry rules over it")
  })
  it('the folder after --relay is made whole, and nothing else of a call is touched', () => {
    const whole = (folder: string) => `/w/${folder}`
    expect(F.wholeArgs(['--relay', 'relay'], whole)).toEqual(['--relay', '/w/relay'])
    expect(F.wholeArgs(['render', '--relay', '..\\relay'], whole)).toEqual(['render', '--relay', '/w/..\\relay'])
    expect(F.wholeArgs(['--relay', '--expect', 'x'], whole)).toEqual(['--relay', '--expect', 'x'])
    expect(F.wholeArgs(['--expect', PIN], whole)).toEqual(['--expect', PIN])
    expect(F.wholeArgs([], whole)).toEqual([])
  })
  it('what the short test said of the pace is brought to the pace the render measures itself', () => {
    const takes = [{ id: 'a', kind: 'shake', first: 0, last: 9 }, { id: 'b', kind: 'take', first: 10, last: 19 }, { id: 'c', kind: 'take', first: 20, last: 29 }]
    const said = { single: 10, byKind: { shake: 4, take: 8 } }
    expect(F.paceScale(takes, { ...said, byTake: {} })).toBe(1)
    expect(F.paceScale(takes, { ...said, byTake: { a: 6 } })).toBe(1.5)
    expect(F.paceScale(takes, { ...said, byTake: { a: 6, b: 12 } })).toBe(1.5)
    expect(F.paceScale(takes, { ...said, byTake: { a: 2, b: 4 }, scale: 9 })).toBe(0.5)
    const pace = { ...said, byTake: { a: 6 }, scale: 1.5 }
    expect(F.paceOf(takes[0], pace)).toBe(6)
    expect(F.paceOf(takes[1], pace)).toBe(12)
    expect(F.paceOf({ id: 'd', kind: 'other', first: 30, last: 39 }, pace)).toBe(15)
    expect(F.forecast({ takes, drawn: (i: number) => i < 10, pace, now: 0 })).toMatchObject({ left: 20, drawSeconds: 240 })
    expect(F.forecast({ takes, drawn: (i: number) => i < 10, pace: { ...said, byTake: { a: 6 } }, now: 0 })).toMatchObject({ left: 20, drawSeconds: 160 })
  })
})

describe('the card and the rate', () => {
  const soft = { executablePath: '/pinned/chrome', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio'], env: { VK_ICD_FILENAMES: 'x' } }
  it('without the switch the launch of the film tool is left as it is', () => {
    expect(cardOptions(soft, {})).toBe(soft)
    expect(cardOptions({ channel: 'chrome', headless: false, args: [] }, { [CARD_ENV]: '1' })).toEqual({ channel: 'chrome', headless: false, args: [] })
  })
  it('with the switch the installed Chrome draws on the card, with no software flag left', () => {
    const got = cardOptions(soft, { [CARD_ENV]: '1', SHOWCASE_LOCAL_ARGS: '--force_high_performance_gpu' })
    expect(got).toEqual({ channel: 'chrome', headless: false, args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--force_high_performance_gpu'] })
    expect(soft.args).toHaveLength(4)
  })
  it('the encoder child wants its rate first, sets it for itself alone and keeps the engine mark', () => {
    const run = (...args: string[]) => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'lib', 'handoff-run.mjs'), ...args], { cwd: ROOT, encoding: 'utf8' })
    expect(run().status).toBe(2)
    expect(run('--piece', '--rate', '50').status).toBe(2)
    expect(run('--rate', '500').status).toBe(2)
    const set = run('--rate', '65')
    expect(set.stdout).toContain(`handoff-run: the encoder's rate for ${marks.format} is 65 Mbit/s in this process, engine ${marks.engine}`)
    expect(set.status).toBe(1)
  }, 60000)
})

describe('the words of the tool', () => {
  it('takes its lines and names what it does not know', () => {
    expect(F.filmArgs(['pin', '--expect', PIN])).toEqual({ word: 'pin', what: null, relay: null, expect: PIN, worker: false })
    expect(F.filmArgs(['approve', 'send', '--relay', 'C:\\r\\relay'])).toEqual({ word: 'approve', what: 'send', relay: 'C:\\r\\relay', expect: null, worker: false })
    expect(F.filmArgs(['render', '--worker'])).toMatchObject({ word: 'render', relay: null, worker: true })
    expect(F.filmArgs(['test'])).toMatchObject({ word: 'test', relay: null })
    for (const word of ['setup', 'doctor', 'status']) expect(F.filmArgs([word])).toMatchObject({ word })
    const bad = (argv: string[]) => (F.filmArgs(argv) as { problem: string }).problem
    expect(bad([])).toContain('no word was given')
    expect(bad(['deliver'])).toContain('deliver is no word of this tool')
    expect(bad(['upload'])).toContain('upload is no word of this tool')
    expect(bad(['pin'])).toContain('--expect')
    expect(bad(['pin', '--expect'])).toContain('--expect is followed by its value')
    expect(bad(['render'])).toContain('render is followed by --relay')
    expect(bad(['render', '--relay', 'a', '--relay', 'b'])).toContain('--relay was given twice')
    expect(bad(['approve', 'upload', '--relay', 'c'])).toContain('approve is followed by render or send')
    expect(bad(['approve', 'render'])).toContain('--relay')
    expect(bad(['setup', '--force'])).toContain('setup does not know --force')
    expect(bad(['test', '--small'])).toContain('test does not know --small')
    expect(bad(['doctor', 'now'])).toContain('doctor does not know now')
  })
})

describe('the words pin and approve, with what they read handed to them', () => {
  const made: string[] = []
  const ctxOf = (cmd: string, args: string[]) => {
    const H = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-film-'))
    made.push(H)
    return { cmd, args, H, say: () => {}, note: () => {} }
  }
  const checkout = (over = {}) => () => ({ head: PIN, dirty: [] as string[], engine: marks.engine, planSha256: marks.planSha256, marks, ...over })
  const builder = (text: string, over = {}) => (clone: string) => ({ problem: '', state: R.builderState(text), clone, pulled: true, pullError: '', ...over })
  const read = (H: string, name: string) => JSON.parse(fs.readFileSync(path.join(H, name), 'utf8'))
  const time = '2026-12-03T03:10:00.000Z'

  it('pin records a pass, and a fail with what differs', async () => {
    const ctx = ctxOf('pin', ['--expect', PIN])
    expect(await W.pin(ctx, { checkout: checkout() })).toEqual({ pass: true, why: `pin ${PIN} engine ${marks.engine} plan ${marks.planSha256}` })
    expect(read(ctx.H, 'pin.json')).toMatchObject({ pass: true, expect: PIN, head: PIN, engine: marks.engine, planSha256: marks.planSha256, differs: [] })
    expect(W.pinStands(ctx, { checkout: checkout() })).toMatchObject({ why: '', pin: PIN, head: PIN })
    expect(W.pinStands(ctx, { checkout: checkout({ dirty: [' M src/main.ts'] }) }).why).toContain('the check of the pin does not pass now: the tree is not clean')
    expect(W.pinStands(ctx, { checkout: checkout({ head: 'b'.repeat(40) }) }).why).toContain('the head is')
    const off = await W.pin(ctx, { checkout: checkout({ engine: '0'.repeat(16) }) })
    expect(off.pass).toBe(false)
    expect(off.why).toContain('the engine mark worked out here')
    expect(read(ctx.H, 'pin.json').pass).toBe(false)
    expect(W.pinStands(ctx, { checkout: checkout() }).why).toContain('no check of the pin has passed')
    expect(W.pinStands(ctxOf('test', []), { checkout: checkout() }).why).toContain(`Run this line first: ${X.toolLine('pin --expect <the 40 characters of the RENDER PIN entry>')}`)
    expect(X.toolLine('doctor')).toContain(path.join(ROOT, 'tools', 'handoff.mjs'))
    expect(X.toolLine('doctor')).toMatch(/ doctor$/)
  })

  it('approve takes the kickoff after a pass and records that it was the kickoff', async () => {
    const ctx = ctxOf('approve', ['render', '--relay', '/c'])
    fs.writeFileSync(path.join(ctx.H, 'test.json'), JSON.stringify({ state: 'PASS', head: PIN, time, builderLast: 1 }))
    const got = await W.approve(ctx, { checkout: checkout(), builder: builder(log(`RENDER PIN ${PIN}`)) })
    expect(got.pass).toBe(true)
    expect(got.why).toContain('the yes for render came by the kickoff')
    expect(read(ctx.H, 'approve-render.json')).toMatchObject({ what: 'render', by: 'kickoff', entry: null, verdict: 'PASS', verdictTime: time, head: PIN })
  })

  it('approve waits after a failure, and takes the Builder entry that answers it, by its number', async () => {
    const ctx = ctxOf('approve', ['send', '--relay', '/c'])
    fs.writeFileSync(path.join(ctx.H, 'check.json'), JSON.stringify({ state: 'FAIL', head: PIN, time, builderLast: 3 }))
    const waits = await W.approve(ctx, { checkout: checkout(), builder: builder(log('a', 'b', 'c')) })
    expect(waits.pass).toBe(false)
    expect(waits.why).toContain('no whole Builder entry after BUILDER 3 says GO send')
    expect(fs.existsSync(path.join(ctx.H, 'approve-send.json'))).toBe(false)
    const got = await W.approve(ctx, { checkout: checkout(), builder: builder(log('a', 'b', 'c', 'The sums are right.\nGO send')) })
    expect(got.pass).toBe(true)
    expect(read(ctx.H, 'approve-send.json')).toMatchObject({ what: 'send', by: 'builder', entry: 4, verdict: 'FAIL', builderLast: 3 })
  })

  it('approve refuses a STOP, a verdict of another head and a folder that is no channel', async () => {
    const ctx = ctxOf('approve', ['render', '--relay', '/c'])
    fs.writeFileSync(path.join(ctx.H, 'test.json'), JSON.stringify({ state: 'PASS', head: PIN, time, builderLast: 1 }))
    expect((await W.approve(ctx, { checkout: checkout(), builder: builder(log('x', 'STOP')) })).why).toContain('BUILDER 2 says STOP for render')
    expect((await W.approve(ctx, { checkout: checkout({ head: 'b'.repeat(40) }), builder: builder(log('x')) })).why).toContain(`Run this line again: ${X.toolLine('test --relay /c')}`)
    expect(await W.approve(ctx, { checkout: checkout(), builder: () => ({ problem: '/c is no clone of the channel: it holds no .git', state: null, clone: '/c', pulled: false, pullError: '' }) })).toMatchObject({ pass: false, refused: true })
    expect(W.builderNow(os.tmpdir()).problem).toContain('is no clone of the channel')
    expect(W.builderNow('').problem).toContain('--relay')
    const offline = await W.approve(ctx, { checkout: checkout(), builder: builder(log('x'), { pulled: false, pullError: 'no line to GitHub' }) })
    expect(offline.pass).toBe(true)
    expect(offline.why).toContain('could not be read from GitHub (no line to GitHub)')
    for (const H of made) fs.rmSync(H, { recursive: true, force: true })
  })
})

describe('the readings of the channel while the render runs', () => {
  it('pauses 5 minutes, and 5 more for each reading in a row that GitHub did not answer, 15 at the most', () => {
    expect([F.CHANNEL_SECONDS, F.CHANNEL_ASK_SECONDS, F.CHANNEL_SECONDS_MOST]).toEqual([300, 20, 900])
    expect([0, 1, 2, 3, 40].map((n) => F.channelPause(n))).toEqual([300, 600, 900, 900, 900])
    expect([F.channelPause(), F.channelPause(-3)]).toEqual([300, 300])
  })

  it('reads at every border while GitHub answers, and lets a border wait for the pause while it does not', () => {
    expect(F.channelDue({ since: 0, border: true })).toBe(true)
    expect(F.channelDue({ since: 0 })).toBe(false)
    expect([F.channelDue({ since: 299.9 }), F.channelDue({ since: 300 })]).toEqual([false, true])
    expect([F.channelDue({ since: 599, unanswered: 1, border: true }), F.channelDue({ since: 600, unanswered: 1, border: true })]).toEqual([false, true])
    expect([F.channelDue({ since: 899, unanswered: 7 }), F.channelDue({ since: 900, unanswered: 7 })]).toEqual([false, true])
  })

  it('asks GitHub once before a reading, and asks nothing more that time when no answer comes', () => {
    let clock = 0
    let answer = ''
    let asked = 0
    const notes: string[] = []
    const gate = W.channelGate({ asks: () => (asked++, answer), note: (line: string) => notes.push(line), now: () => clock * 1000 })
    expect([gate(true), gate(true), asked]).toEqual(['read', 'read', 2])
    clock += 299
    expect([gate(), asked]).toEqual(['', 2])
    clock += 1
    expect([gate(), asked]).toEqual(['read', 3])

    answer = 'git ls-remote gave no answer in 20 s'
    expect([gate(true), asked]).toEqual(['silent', 4])
    expect(notes).toEqual(['GitHub gave no answer this time (git ls-remote gave no answer in 20 s). Nothing more is asked now, the channel is read again in 10 minutes, and the render goes on'])
    clock += 599
    expect([gate(true), gate(), asked]).toEqual(['', '', 4])
    clock += 1
    expect([gate(), asked]).toEqual(['silent', 5])
    expect(notes[1]).toContain('read again in 15 minutes')
    clock += 899
    expect([gate(true), asked]).toEqual(['', 5])
    clock += 1
    expect([gate(true), asked, notes.length]).toEqual(['silent', 6, 3])
    expect(notes[2]).toContain('read again in 15 minutes')

    answer = ''
    clock += 900
    expect([gate(), gate(true), asked, notes.length]).toEqual(['read', 'read', 8, 3])
    clock += 299
    expect(gate()).toBe('')
  })

  it('takes a question that throws as no answer', () => {
    const notes: string[] = []
    const gate = W.channelGate({
      asks: () => {
        throw new Error('git could not be started\nmore')
      },
      note: (line: string) => notes.push(line),
      now: () => 0,
    })
    expect(gate(true)).toBe('silent')
    expect(notes[0]).toContain('(git could not be started)')
  })

  it('puts its one question as a listing of the heads with a limit of 20 s, and gives what git said when it fails', () => {
    const calls: unknown[] = []
    const git = (code: number, err = '', out = '') => (clone: string, args: string[], options: unknown) => (calls.push([clone, args, options]), { code, out, err })
    expect(W.channelAnswers('/c', { git: git(0) })).toBe('')
    expect(calls).toEqual([['/c', ['ls-remote', '--quiet', '--heads', 'origin'], { timeout: 20000 }]])
    expect(W.channelAnswers('/c', { git: git(128, "fatal: unable to access 'https://github.com/x/y/': Could not resolve host: github.com\n") })).toBe("fatal: unable to access 'https://github.com/x/y/': Could not resolve host: github.com")
    expect(W.channelAnswers('/c', { git: git(124, 'git ls-remote gave no answer in 20 s') })).toBe('git ls-remote gave no answer in 20 s')
    expect(W.channelAnswers('/c', { git: git(1) })).toBe('git ended with the code 1')
    expect(W.channelAnswers('/c', { git: git(0), seconds: 3 })).toBe('')
    expect(calls.at(-1)).toEqual(['/c', ['ls-remote', '--quiet', '--heads', 'origin'], { timeout: 3000 }])
  })

  it('gets an answer from a real channel, and ends a question that hangs at its limit', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-asks-'))
    const sockets: net.Socket[] = []
    const mute = net.createServer((socket) => sockets.push(socket))
    await new Promise<void>((done) => mute.listen(0, '127.0.0.1', () => done()))
    const kept = { no_proxy: process.env.no_proxy, NO_PROXY: process.env.NO_PROXY }
    process.env.no_proxy = process.env.NO_PROXY = '127.0.0.1'
    try {
      const git = (cwd: string, ...args: string[]) => expect(spawnSync('git', args, { cwd, encoding: 'utf8' }).status).toBe(0)
      const [origin, clone, lost, hung] = ['origin.git', 'clone', 'lost', 'hung'].map((name) => path.join(dir, name))
      git(dir, 'init', '--quiet', '--bare', origin)
      for (const [at, url] of [[clone, origin], [lost, path.join(dir, 'nothing-here.git')], [hung, `http://127.0.0.1:${(mute.address() as net.AddressInfo).port}/channel.git`]]) {
        git(dir, 'init', '--quiet', at)
        git(at, 'remote', 'add', 'origin', url)
      }
      expect(W.channelAnswers(clone)).toBe('')
      expect(W.channelAnswers(lost)).toMatch(/nothing-here\.git/)
      const t0 = Date.now()
      expect(W.channelAnswers(hung, { seconds: 2 })).toBe('git ls-remote gave no answer in 2 s')
      expect(Date.now() - t0).toBeGreaterThanOrEqual(1900)
      expect(Date.now() - t0).toBeLessThan(10000)
    } finally {
      for (const key of ['no_proxy', 'NO_PROXY'] as const) {
        if (kept[key] === undefined) delete process.env[key]
        else process.env[key] = kept[key]
      }
      for (const socket of sockets) socket.destroy()
      await new Promise<void>((done) => mute.close(() => done()))
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
