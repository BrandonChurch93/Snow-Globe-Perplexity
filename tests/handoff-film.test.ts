import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import * as F from '../tools/lib/handoff-film.mjs'
import * as R from '../tools/lib/relay.mjs'
import { CARD_ENV, cardOptions } from '../tools/lib/handoff-processes.mjs'

const ROOT = path.resolve(__dirname, '..')
const marks = F.readMarks()
const PIN = 'a'.repeat(40)
const at = R.mountainTime(new Date('2026-12-03T03:00:00Z'))
const entry = (n: number, body: string) => R.formatEntry({ who: 'builder', n, time: at, body })
const log = (...bodies: string[]) => [R.HEADS.builder, '', ...bodies.map((body, i) => entry(i + 1, body))].join('\n')
const decide = (what: string, verdict: any, text: string) => {
  const state = R.builderState(text)
  return F.approval({ what, verdict, stop: R.stoppedFor(state, what), answer: verdict?.builderLast == null ? null : R.answered(state, what, verdict.builderLast) })
}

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
    expect(decide('render', null, log()).why).toContain('run node tools/handoff.mjs test first')
    expect(decide('send', null, log()).why).toContain('run node tools/handoff.mjs check first')
    expect(decide('render', { state: 'FAIL', builderLast: null }, log('GO render')).why).toContain('again with --relay')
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
  })
  it('the entry of every 30 minutes begins as the channel wants and names pictures, pace and hour', () => {
    const text = F.progressEntry({ builderN: 4, time: '9:14:07 PM Mountain, December 2', done: 1230, total: 4608, piecesDone: 5, pieces: 21, secondsPerPicture: 3.26, ends: '12:40 AM Mountain, December 3' })
    expect(text.startsWith('After BUILDER 4. 9:14:07 PM Mountain, December 2, RENDER GOES ON. ')).toBe(true)
    expect(text).toContain('1230 of 4608 pictures of the cut drawn, 3.3 s a picture, 5 of 21 pieces')
    expect(text).toContain('It expects to end at about 12:40 AM Mountain, December 3.')
    expect(text).not.toMatch(/[\u2014!]/)
  })
  it('the forecast counts the pictures left', () => {
    const f = F.forecast({ left: 3600, secondsPerPicture: 3, now: 0 })
    expect(f.seconds).toBe(10800)
    expect(f.hours).toBe(3)
    expect(f.endsAt.getTime()).toBe(10800000)
    expect(F.roomNeed({ pngBytes: 13e6, pieceMost: 720, rate: 50, marks }).all).toBeGreaterThan(2 * 720 * 13e6)
  })
  it('status names the step the records stand at and the next line', () => {
    const time = '2026-12-03T03:10:00.000Z'
    expect(F.statusPlan({ head: PIN, pin: null })).toMatchObject({ step: 7, word: 'pin' })
    const pin = { pass: true, head: PIN }
    expect(F.statusPlan({ head: PIN, pin: { pass: true, head: 'b'.repeat(40) } }).word).toBe('pin')
    expect(F.statusPlan({ head: PIN, pin, ended: { setup: { state: 'PASS' } } }).word).toBe('doctor')
    const ended: Record<string, any> = { setup: { state: 'PASS' }, doctor: { state: 'PASS' } }
    expect(F.statusPlan({ head: PIN, pin, ended, relay: 'C:\\r' })).toMatchObject({ step: 9, line: 'node tools/handoff.mjs test --relay C:\\r' })
    const test = { state: 'FAIL', time, head: PIN }
    expect(F.statusPlan({ head: PIN, pin, ended, test }).word).toBe('approve render')
    const render = { what: 'render', head: PIN, verdictTime: time }
    expect(F.statusPlan({ head: PIN, pin, ended, test, approvals: { render } })).toMatchObject({ step: 11, word: 'render' })
    expect(F.statusPlan({ head: PIN, pin, ended, test: { ...test, time: 'later' }, approvals: { render } }).word).toBe('approve render')
    const done = { ...ended, render: { state: 'PASS' } }
    const check = { state: 'PASS', time, head: PIN }
    expect(F.statusPlan({ head: PIN, pin, ended: done, test, approvals: { render } }).word).toBe('check')
    expect(F.statusPlan({ head: PIN, pin, ended: done, test, check, approvals: { render } }).word).toBe('approve send')
    const send = { what: 'send', head: PIN, verdictTime: time }
    expect(F.statusPlan({ head: PIN, pin, ended: done, test, check, approvals: { render, send } })).toMatchObject({ step: 14, word: 'send' })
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
    expect(set.stdout).toContain(`handoff-run: ${marks.format} at 65 Mbit/s, engine ${marks.engine}`)
    expect(set.status).toBe(1)
  }, 60000)
})
