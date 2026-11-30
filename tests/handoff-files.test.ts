import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'
import * as L from '../tools/lib/handoff.mjs'
import * as X from '../tools/lib/handoff-machine.mjs'
import * as Work from '../tools/lib/handoff-work.mjs'
import { PROFILE_ENV, profileRoot, rememberBrowser, stopVerifiedProcess } from '../tools/lib/handoff-processes.mjs'
import { compareLoopScreenshot, decodeScreenshot, LOOP_SCREENSHOT_MEASURE, validScreenshotSpec } from '../tools/lib/handoff-screenshot.mjs'
import { encodeMasterChunk, haveFfmpeg } from '../tools/lib/encode.mjs'
import { readBack, recordsFor, recordsZip } from '../tools/lib/handoff-upload.mjs'
import { readAssetStream } from '../tools/lib/handoff-release-assets.mjs'
import { redactRecordText, releaseBody, releaseMachine, safeDraftIdentity } from '../tools/lib/handoff-record-privacy.mjs'
import { zipRead, zipWrite } from '../tools/lib/handoff-zip.mjs'
import { rel, readJson } from '../tools/lib/paths.mjs'
import { bootstrapGuide, chooseGuideLine, guideCommands, planGuideLine } from '../.github/handoff-proof/guide-lines.mjs'

const roots: string[] = []
const temporary = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff files '))
  roots.push(root)
  return root
}
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

// order 373, MUST 2: a check and a delivery name the opening pack they were made with; these fixtures name the pack
// the stamp of this clone names, as a check and a delivery of this clone do
const PACK_HERE = readJson(rel('render', 'STAMP.json')).opening.files

const write = (file: string, body: string) => {
  fs.writeFileSync(file, body)
  return { file, bytes: Buffer.byteLength(body), sha256: L.sha256File(file) }
}

describe('process ownership', () => {
  it('puts only this handoff profile option in its child environment without changing its graphics switches', () => {
    vi.stubEnv(PROFILE_ENV, '')
    vi.stubEnv('SHOWCASE_LOCAL_ARGS', '')
    const H = temporary()
    const switches = Work.setChromeSwitches({ H, T: { angle: 'swiftshader' } })
    expect(switches).toEqual(['--force_high_performance_gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    expect(process.env[PROFILE_ENV]).toBe(profileRoot(H))
  })

  it('does not end another or unrecorded browser profile or a reused process number', async () => {
    const root = temporary()
    const H = path.join(root, 'clone work')
    const owned = path.join(profileRoot(H), 'playwright_chromiumdev_profile-owned')
    const other = path.join(root, 'other work', 'playwright_chromiumdev_profile-other')
    const unrecorded = path.join(profileRoot(H), 'playwright_chromiumdev_profile-unrecorded')
    const children = [owned, other, unrecorded].map((profile) => {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', `--user-data-dir=${profile}`], { stdio: 'ignore' })
      return { child, exited: once(child, 'exit') }
    })
    const [ours, theirs, fresh] = children
    try {
      expect(X.stopLeftBrowsers(H)).toBe(0)
      const ownPid = ours.child.pid as number
      const theirPid = theirs.child.pid as number
      rememberBrowser(H, ownPid, owned)
      const started = X.processStart(theirPid)
      expect(started).toBeTruthy()
      expect(stopVerifiedProcess({ pid: theirPid, started: `${started}-old` })).toBe(false)
      expect(stopVerifiedProcess({ pid: theirPid })).toBe(false)
      fs.writeFileSync(path.join(H, 'browser-processes', `${theirPid}.json`), JSON.stringify({ pid: theirPid, started, profile: owned }))
      expect(X.stopLeftBrowsers(H)).toBe(1)
      await ours.exited
      expect(X.alive(theirPid)).toBe(true)
      expect(X.alive(fresh.child.pid)).toBe(true)
    } finally {
      for (const { child } of children) child.kill()
      await Promise.all(children.map(({ exited }) => exited))
    }
  }, 15_000)

  it('records an operating system start token for a tool and drops it only after that tool closes', async () => {
    const H = temporary()
    let saw: unknown
    const r = await Work.runFile({ H, note: (line: string) => {
      if (line.includes('child ready')) saw = JSON.parse(fs.readFileSync(path.join(H, 'children.json'), 'utf8'))
    } }, process.execPath, ['-e', "console.log('child ready'); setTimeout(() => {}, 100)"])
    expect(r.code).toBe(0)
    expect(saw).toEqual([{ pid: expect.any(Number), started: expect.any(String) }])
    expect(JSON.parse(fs.readFileSync(path.join(H, 'children.json'), 'utf8'))).toEqual([])
  })
})

function failedBundle() {
  const root = temporary()
  const H = path.join(root, 'work')
  const desktop = path.join(root, 'Desktop with spaces')
  fs.mkdirSync(H)
  fs.mkdirSync(desktop)
  write(path.join(H, 'test.json'), 'old')
  const messages: string[] = []
  return { ctx: { H, note: (m: string) => messages.push(m) }, result: { desktop, time: new Date().toISOString() }, messages }
}

describe('Desktop ownership', () => {
  it('replaces or removes only the sealed files of a failure bundle, including its report', () => {
    const { ctx, result } = failedBundle()
    const first = Work.keepFailedTest(ctx, result)
    expect(first?.folder).toBe(path.join(result.desktop, L.failedTestName()))
    const folder = first?.folder as string
    Work.writeFailedTestReport(ctx, folder, 'the first report')
    write(path.join(ctx.H, 'test.json'), 'new')
    expect(Work.keepFailedTest(ctx, result)?.folder).toBe(folder)
    expect(fs.readFileSync(path.join(folder, 'test.json'), 'utf8')).toBe('new')
    expect(fs.existsSync(path.join(folder, 'report-test.txt'))).toBe(false)
    Work.writeFailedTestReport(ctx, folder, 'the second report')
    Work.dropFailedTest(ctx, result)
    expect(fs.existsSync(folder)).toBe(false)
  })

  it('keeps a failure bundle wholly intact when a file changes or another file is added', () => {
    const { ctx, result, messages } = failedBundle()
    const folder = Work.keepFailedTest(ctx, result)?.folder as string
    Work.writeFailedTestReport(ctx, folder, 'the report')
    write(path.join(folder, 'test.json'), 'new')
    write(path.join(folder, 'my notes.txt'), 'owner')
    expect(Work.keepFailedTest(ctx, result)?.folder).toBe(path.join(ctx.H, 'test-failed'))
    Work.dropFailedTest(ctx, result)
    expect(fs.readdirSync(folder).sort()).toEqual(['my notes.txt', 'report-test.txt', 'test.json'])
    expect(fs.readFileSync(path.join(folder, 'test.json'), 'utf8')).toBe('new')
    expect(messages.join('\n')).toContain('other or changed files: my notes.txt, test.json')
  })

  it('leaves a delivery folder and same-name files alone when they are not the checked copies', async () => {
    const { ctx, result } = failedBundle()
    const width = Work.loadCfg().formats.preview.width
    const height = Work.loadCfg().formats.preview.height
    const folder = path.join(result.desktop, L.deliveryFolder(true))
    fs.mkdirSync(folder)
    const files = Object.fromEntries(L.KINDS.map((kind: string) => [kind, write(path.join(ctx.H, kind), kind)]))
    write(path.join(ctx.H, 'check.json'), JSON.stringify({ pass: true, small: true, files, pack: PACK_HERE }))
    vi.spyOn(X, 'readMachine').mockReturnValue({ desktop: result.desktop } as ReturnType<typeof X.readMachine>)
    const job = { H: ctx.H, T: { small: true }, say: () => {} }
    const renderReport = () => 'the render report'
    const unrelated = path.join(folder, 'my files')
    fs.mkdirSync(unrelated)
    expect(await Work.deliver(job, renderReport)).toMatchObject({ pass: false, why: expect.stringContaining('my files') })
    expect(fs.readdirSync(folder)).toEqual(['my files'])
    fs.rmdirSync(unrelated)
    const sameName = L.deliveryName('still', width, height)
    write(path.join(folder, sameName), 'mine')
    expect(await Work.deliver(job, renderReport)).toMatchObject({ pass: false, why: expect.stringContaining(sameName) })
    expect(fs.readFileSync(path.join(folder, sameName), 'utf8')).toBe('mine')
    expect(fs.readdirSync(folder)).toEqual([sameName])
    fs.unlinkSync(path.join(folder, sameName))
    const delivered = await Work.deliver(job, renderReport)
    expect(delivered.pass).toBe(true)
    if (!('report' in delivered) || !delivered.report) throw new Error('the delivery did not write its report')
    expect(delivered.reportSha256).toBe(L.sha256File(delivered.report))
    write(path.join(ctx.H, 'deliver.json'), JSON.stringify(delivered))
    expect((await Work.deliver(job, () => 'a second report')).pass).toBe(true)
    expect(fs.readFileSync(delivered.report, 'utf8')).toBe('the render report')
  })

  it('does not clean the work or make a records zip when a delivered file changes at the same size', () => {
    const { ctx, result } = failedBundle()
    const files = L.KINDS.map((kind: string) => ({ kind, ...write(path.join(result.desktop, kind), 'yes') }))
    write(path.join(ctx.H, 'deliver.json'), JSON.stringify({ pass: true, files, pack: PACK_HERE }))
    write(path.join(ctx.H, 'render-state.json'), '{}')
    write(files[0].file, 'not')
    const zip = vi.fn(() => { throw new Error('do not clean this test fixture') })
    const cleaned = Work.clean({ H: ctx.H, T: { small: true } }, zip)
    expect(cleaned.pass).toBe(false)
    expect(cleaned.why).toContain('does not match the last delivery by SHA-256')
    expect(zip).not.toHaveBeenCalled()
    expect(fs.existsSync(path.join(ctx.H, 'render-state.json'))).toBe(true)
  })

  it('keeps the work when the delivered report is unsealed or differs from its sealed hash', () => {
    const { ctx, result } = failedBundle()
    const files = L.KINDS.map((kind: string) => ({ kind, ...write(path.join(result.desktop, kind), kind) }))
    const report = path.join(result.desktop, 'render report.txt')
    const sealed = write(report, 'old')
    write(path.join(ctx.H, 'render-state.json'), '{}')
    const zip = vi.fn(() => { throw new Error('do not clean this test fixture') })
    const check = (reportSha256?: string) => {
      write(path.join(ctx.H, 'deliver.json'), JSON.stringify({ pass: true, files, report, reportSha256, pack: PACK_HERE }))
      expect(Work.clean({ H: ctx.H, T: { small: true } }, zip)).toMatchObject({ pass: false, why: expect.stringContaining(report) })
    }
    check()
    write(report, 'new')
    check(sealed.sha256)
    expect(zip).not.toHaveBeenCalled()
    expect(fs.existsSync(path.join(ctx.H, 'render-state.json'))).toBe(true)
  })
})

describe('screenshot proof', () => {
  const pngSpec = { width: 64, height: 64, bitDepth: 8, measure: LOOP_SCREENSHOT_MEASURE, measuredDb: 45, marginDb: 3, floorDb: 42, from: 'a test fixture' }
  const image = (color: string) => sharp({ create: { width: pngSpec.width, height: pngSpec.height, channels: 3, background: color } }).png()

  it('refuses an older stamp or a changed floor before it checks any release file', async () => {
    const plan = { screenshot: pngSpec }
    const format = { width: pngSpec.width, height: pngSpec.height }
    // order 410, MUST 7: this answer comes before anything is read or checked, so it is a refusal
    const expected = { pass: false, refused: true, why: 'the stamp is older than the plan and must be made again by the remote team' }
    expect(await Work.check({}, { stamp: { format }, plan })).toEqual(expected)
    expect(await Work.check({}, { stamp: { format, screenshot: { ...pngSpec, measuredDb: 44, floorDb: 41 } }, plan })).toEqual(expected)
    expect(validScreenshotSpec(pngSpec, format)).toBe(true)
    expect(validScreenshotSpec({ ...pngSpec, floorDb: 41 }, format)).toBe(false)
    expect(validScreenshotSpec(pngSpec, { ...format, width: 32 })).toBe(false)
  })

  it('rejects a PNG with a readable header but incomplete pixels, and checks the original bit depth', async () => {
    const root = temporary()
    const good = path.join(root, 'good.png')
    const bad = path.join(root, 'bad.png')
    const data = await image('#336699').toBuffer()
    fs.writeFileSync(good, data)
    fs.writeFileSync(bad, data.subarray(0, data.indexOf(Buffer.from('IDAT')) + 13))
    expect(await sharp(bad).metadata()).toMatchObject({ width: 64, height: 64, format: 'png' })
    expect(await decodeScreenshot(good, pngSpec)).toMatchObject({ ok: true, said: expect.stringContaining('every pixel decoded') })
    expect(await decodeScreenshot(good, { ...pngSpec, bitDepth: 16 })).toMatchObject({ ok: false })
    expect(await decodeScreenshot(good, { ...pngSpec, width: 32 })).toMatchObject({ ok: false })
    expect(await decodeScreenshot(bad, pngSpec)).toMatchObject({ ok: false })
  })

  it.skipIf(!haveFfmpeg())('measures the decoded first loop frame and fails below the stated floor', async () => {
    const root = temporary()
    const png = path.join(root, 'screen.png')
    const other = path.join(root, 'another.png')
    const bad = path.join(root, 'wrong first frame.mp4')
    const good = path.join(root, 'right first frame.mp4')
    await image('#445566').toFile(png)
    await image('#ddcccc').toFile(other)
    const { video: settings, intermediate } = Work.loadCfg().deliver.master
    const video = { ...settings, ...intermediate }
    const fps = Work.loadCfg().film.fps
    await encodeMasterChunk({ files: [other, png], video, fps, gop: 2, out: bad })
    await encodeMasterChunk({ files: [png, other], video, fps, gop: 2, out: good })
    const proof = (file: string) => compareLoopScreenshot({ file, png, fps, pixFmt: video.pixFmt, floorDb: pngSpec.floorDb })
    expect(await proof(bad)).toMatchObject({ pass: false, found: expect.stringContaining('MEASURED') })
    expect(await proof(good)).toMatchObject({ pass: true, found: expect.stringContaining('MEASURED') })
    expect(await proof(path.join(root, 'not there.mp4'))).toMatchObject({ pass: false })
  })
})

describe('release readback', () => {
  const env = { gh: 'fake gh', slug: 'owner/repo' }
  const ctx = { say: () => {}, note: () => {} }
  const names = ['video.mp4', 'reports.zip']
  const contents = [Buffer.from('the film'), Buffer.from('the records')]
  const sum = (value: Buffer) => createHash('sha256').update(value).digest('hex')
  const wanted = contents.map((value, i) => ({ name: names[i], label: names[i], bytes: value.length, sha256: sum(value) }))
  const assets = wanted.map((w, i) => ({ id: i + 71, name: w.name, label: w.label, size: w.bytes, digest: `sha256:${w.sha256}`, state: 'uploaded' }))
  const list = (assetsOfRelease: { digest?: string }[] = assets) => vi.fn(async () => ({ ok: true, kind: '', json: { draft: true, assets: assetsOfRelease }, bytes: Buffer.alloc(0) }))
  const fetch = (which = contents) => vi.fn(async (_ctx: unknown, _endpoint: unknown, id: number) => {
    const value = which[id - 71]
    return { bytes: value.length, sha256: sum(value), why: '' }
  })

  it('downloads each listed asset and passes only if every byte count and SHA-256 match', async () => {
    const get = list()
    const fetchAsset = fetch()
    const good = await readBack(ctx, env, 27, wanted, { get, fetchAsset })
    expect(get).toHaveBeenCalledWith(ctx, env, 'GET', 'repos/owner/repo/releases/27')
    expect(fetchAsset.mock.calls.map(([, , id]) => id)).toEqual([71, 72])
    expect(good.rows.filter((r: { pass: boolean | null }) => r.pass === false)).toEqual([])
    const wrong = Buffer.from('bad film')
    expect(wrong.length).toBe(contents[0].length)
    const bad = await readBack(ctx, env, 27, wanted, { get, fetchAsset: fetch([wrong, contents[1]]) })
    expect(bad.rows.filter((r: { pass: boolean | null }) => r.pass === false)).toMatchObject([{ check: 'downloaded from the draft: video.mp4' }])
    const short = await readBack(ctx, env, 27, wanted, { get, fetchAsset: fetch([contents[0], contents[1].subarray(0, 3)]) })
    expect(short.rows.filter((r: { pass: boolean | null }) => r.pass === false)).toMatchObject([{ check: 'downloaded from the draft: reports.zip' }])
  })

  it('fails when GitHub omits the listed digest or a download supplies no hash', async () => {
    const get = list([{ ...assets[0], digest: undefined }, assets[1]])
    const back = await readBack(ctx, env, 27, wanted, { get, fetchAsset: fetch() })
    expect(back.rows.filter((r: { pass: boolean | null }) => r.pass === false)).toMatchObject([{ check: 'on the release: video.mp4', found: expect.stringContaining('did not list a valid SHA-256') }])
    const partial = await readBack(ctx, env, 27, wanted, { get: list(), fetchAsset: async () => ({ bytes: 4, sha256: null, why: 'the download did not complete' }) })
    expect(partial.rows.filter((r: { pass: boolean | null }) => r.pass === false)).toMatchObject([
      { check: 'downloaded from the draft: video.mp4', found: expect.stringContaining('no SHA-256 from the download') },
      { check: 'downloaded from the draft: reports.zip', found: expect.stringContaining('no SHA-256 from the download') },
    ])
    const noLocal = await readBack(ctx, env, 27, [{ ...wanted[0], sha256: '' }, wanted[1]], { get: list(), fetchAsset: fetch() })
    expect(noLocal.rows.filter((r: { pass: boolean | null }) => r.pass === false)).toMatchObject([{ check: 'downloaded from the draft: video.mp4' }])
  })

  it('hashes a child asset response incrementally and discards a hash on an unsuccessful exit', async () => {
    const bytes = Buffer.alloc(1024 * 1024, 13)
    const response = (code: number) => vi.fn<NonNullable<Parameters<typeof readAssetStream>[3]>>((_file, _args, options) => spawn(process.execPath, ['-e', `const b = Buffer.alloc(1024 * 64, 13); for (let i = 0; i < 16; i++) process.stdout.write(b); process.exitCode = ${code}`], options))
    const good = response(0)
    expect(await readAssetStream(ctx, env, 71, good)).toEqual({ bytes: bytes.length, sha256: sum(bytes), why: '' })
    expect(good.mock.calls[0].slice(0, 2)).toEqual(['fake gh', ['api', '--method', 'GET', '-H', 'Accept: application/octet-stream', 'repos/owner/repo/releases/assets/71']])
    expect(await readAssetStream(ctx, env, 71, response(3))).toEqual({ bytes: bytes.length, sha256: null, why: 'the download did not complete' })
  })
})

describe('release and records privacy', () => {
  const ctx = (H: string) => ({ H, say: () => {} })
  const mode = { small: true }

  it('uses the platform and known card in draft metadata and refuses a legacy or mismatched draft', () => {
    const host = 'A-Private-Computer'
    const card = 'NVIDIA GeForce RTX 5080'
    const machine = releaseMachine({ platform: 'win32', cards: [{ name: 'AMD Radeon Graphics' }, { name: card }], renderer: `ANGLE (${card} Direct3D)` })
    const renderTime = '2026-11-28T12:00:00.000Z'
    const engineHash = '7dbb2c54aa42b34a'
    const commit = '2'.repeat(40)
    const names = L.releaseNames({ date: renderTime, engineHash, machine })
    const body = releaseBody({ machine, engineHash, commit, renderTime })
    expect(machine).toBe(`Windows ${card}`)
    expect([names.tag, names.title, body].join('\n')).not.toContain(host)
    expect(releaseMachine({ platform: 'darwin' })).toBe('macOS')
    expect(body).toContain('visible to everyone with write access to this repository')
    const legacy = L.releaseNames({ date: renderTime, engineHash, machine: host })
    const draft = { draft: true, tag_name: names.tag, name: names.title, body }
    expect(safeDraftIdentity(draft, names, body)).toBe(true)
    expect(safeDraftIdentity({ ...draft, tag_name: legacy.tag, name: legacy.title }, names, body)).toBe(false)
    expect(safeDraftIdentity({ ...draft, body: `made on ${host}` }, names, body)).toBe(false)
    expect(safeDraftIdentity({ ...draft, body: releaseBody({ machine, engineHash, commit, renderTime: '2026-11-28T12:01:00.000Z' }) }, names, body)).toBe(false)
  })

  it('redacts a home root in plain text, file URLs and escaped JSON without touching sibling paths', () => {
    const windows = String.raw`C:\Users\Case Name`
    const output = redactRecordText(JSON.stringify({ path: `${windows}\\Desktop\\render.txt`, similar: `${windows}-other\\Desktop` }), windows)
    expect(JSON.parse(output)).toEqual({ path: '~\\Desktop\\render.txt', similar: `${windows}-other\\Desktop` })
    expect(redactRecordText('from c:/USERS/case name/Desktop and file:///C:/Users/Case%20Name/Desktop', windows)).toBe('from ~/Desktop and file:///~/Desktop')
    const posix = '/home/left'
    const inputs = `exact "${posix}"; nested ${posix}/render; file://${posix}/report; other ${posix}2/report; under /tmp${posix}/report`
    expect(redactRecordText(inputs, posix)).toBe('exact "~"; nested ~/render; file://~/report; other /home/left2/report; under /tmp/home/left/report')
  })

  it('redacts text in a new records zip and leaves approval and ownership entries out', () => {
    const H = fs.mkdtempSync(path.join(process.cwd(), '.handoff-records-test-'))
    roots.push(H)
    const home = os.homedir()
    const report = path.join(home, 'Desktop', 'render report.txt')
    // order 422, point 5 (the reader's line 67): the zip takes a file beside the records only under a name of the
    // tool's own, so the record of this test has the name of one (check.json; no file of the tool is named render.json)
    write(path.join(H, 'check.json'), JSON.stringify({ report }))
    for (const file of ['approval-render.json', 'approval-upload.json', 'approval-asked.json', 'job-approve.json', 'report-approve.txt']) write(path.join(H, file), 'do not include')
    for (const name of ['browser-profiles', 'browser-processes', 'failed-test-ownership']) {
      fs.mkdirSync(path.join(H, name))
      write(path.join(H, name, 'private.json'), 'do not include')
    }
    const zip = zipRead(recordsZip(ctx(H), mode).file)
    const own = zip.filter(({ name }) => name.startsWith(path.basename(H) + '/'))
    expect(own.map(({ name }) => path.basename(name))).toEqual(['check.json'])
    expect(JSON.parse(own[0].data.toString('utf8'))).toEqual({ report: `~${path.sep}Desktop${path.sep}render report.txt` })
    expect(fs.readFileSync(path.join(H, 'check.json'), 'utf8')).toBe(JSON.stringify({ report }))
  })

  it('removes private entries and redacts an older cached zip before it can be reused', () => {
    const H = temporary()
    const dir = path.join(H, 'upload')
    const file = path.join(dir, L.recordsName())
    fs.mkdirSync(dir)
    const home = os.homedir()
    zipWrite(file, [
      { name: 'out/work/handoff/approval-render.json', data: 'do not include' },
      { name: 'out/work/handoff/browser-processes/process.json', data: 'do not include' },
      { name: 'out/work/handoff/report-render.txt', data: `in "${path.join(home, 'Desktop')}"\n` },
    ])
    const made = recordsFor(ctx(H), mode)
    expect(made.entries).toBe(1)
    expect(zipRead(made.file).map(({ name, data }) => [name, data.toString('utf8')])).toEqual([['out/work/handoff/report-render.txt', `in "~${path.sep}Desktop"\n`]])
    const hash = L.sha256File(file)
    expect(recordsFor(ctx(H), mode)).toMatchObject({ file, entries: 1 })
    expect(L.sha256File(file)).toBe(hash)
  })
})

describe('the handoff guide proof', () => {
  const helpers = path.resolve('.github', 'handoff-proof')
  const powerShell = process.env.HANDOFF_PROOF_PWSH || (process.platform === 'win32' ? 'powershell.exe' : 'pwsh')
  const havePowerShell = spawnSync(powerShell, ['-NoProfile', '-NonInteractive', '-Command', 'exit 0']).status === 0
  const fence = (lines: string[]) => ['```sh', ...lines, '```', ''].join('\n')
  const fixture = (lines: string[]) => {
    const clone = temporary()
    const out = temporary()
    const guide = path.join(clone, 'RENDER-ON-YOUR-PC.md')
    const md = fence(lines)
    fs.writeFileSync(guide, md)
    fs.writeFileSync(path.join(out, 'clone-path.txt'), clone)
    return { clone, out, guide, commands: guideCommands(md) }
  }
  const record = (out: string, name: string, cmd: string, proof: unknown = null, last = '', code = '0', want = '0', ok = 'yes') => {
    const tsv = [name, cmd.replace(/\t/g, ' '), code, want, ok, '1', last, proof ? JSON.stringify(proof) : ''].join('\t')
    fs.appendFileSync(path.join(out, 'results.tsv'), tsv + '\n')
  }
  const verdict = (out: string, { job = 'fixture', want = '', mode = '', branch = '' } = {}) =>
    spawnSync(process.execPath, [path.join(helpers, 'verdict.mjs'), out, job, want], {
      encoding: 'utf8',
      env: { ...process.env, PROOF_MODE: mode, PROOF_BRANCH: branch, GITHUB_STEP_SUMMARY: path.join(out, 'summary.md') },
    })

  it('reads only trimmed executable lines of closed fences and refuses ambiguous choices', () => {
    const F = '```'
    const md = ['node outside', F + 'sh', '  node tools/handoff.mjs setup\t--as-written  ', 'git --version', 'brew --version',
      'winget install --id Git.Git', 'cd MyClone', 'some git --version', 'npm run build', F, F, 'git --version', F,
      'The fence ' + F + ' in prose opens nothing.', F, 'node no-closing-fence'].join('\r\n')
    const lines = guideCommands(md)
    expect([...lines]).toEqual(['node tools/handoff.mjs setup\t--as-written', 'git --version', 'brew --version', 'winget install --id Git.Git', 'cd MyClone'])
    expect(chooseGuideLine(lines, 'setup')).toBe('node tools/handoff.mjs setup\t--as-written')
    expect(() => chooseGuideLine(guideCommands(fence(['node tools/handoff.mjs setup', 'node tools/handoff.mjs setup --another'])), 'setup')).toThrow('more than one distinct command')
    expect(() => chooseGuideLine(lines, 'clean')).toThrow('no command')
  })

  it('changes only the clone branch token or the approval placeholder when requested', () => {
    const commands = guideCommands(fence(['git clone --depth=3 --branch  main https://example.test/film.git folder',
      'node tools/handoff.mjs approve render <his words>', 'node tools/handoff.mjs approve upload <words>']))
    const branch = planGuideLine(commands, 'clone', 'bootstrap', { branch: 'agent/fixture' })
    expect(branch.actual).toBe('git clone --depth=3 --branch  agent/fixture https://example.test/film.git folder')
    expect(branch.change).toContain('replaced branch main with agent/fixture')
    expect(planGuideLine(commands, 'clone', 'bootstrap', { branch: 'main' })).toMatchObject({ change: '', actual: branch.original })
    expect(() => planGuideLine(commands, 'clone', 'bootstrap', { branch: 'main; git status' })).toThrow('plain branch name')
    for (const w of ['render', 'upload']) {
      const approval = planGuideLine(commands, 'approve-' + w, 'clone', { words: 'For proof 7' })
      expect(approval.actual).toBe('node tools/handoff.mjs approve ' + w + ' For proof 7')
      expect(approval.change).toContain('proof-only words')
    }
    expect(() => planGuideLine(commands, 'approve-render', 'clone', { words: 'yes; stop' })).toThrow('letters, digits and spaces')
  })

  it('reports exact, changed and original commands separately in the verdict', () => {
    const f = fixture(['node tools/handoff.mjs status', 'node tools/handoff.mjs approve render <his words>'])
    const exact = planGuideLine(f.commands, 'status', 'clone')
    const approval = planGuideLine(f.commands, 'approve-render', 'clone')
    const branch = 'agent/fixture'
    const clone = planGuideLine(guideCommands(fs.readFileSync(bootstrapGuide, 'utf8')), 'clone', 'bootstrap', { branch })
    record(f.out, 'status', exact.actual, exact)
    record(f.out, 'clone', clone.actual, clone)
    record(f.out, 'approve', approval.actual, approval)
    const ran = verdict(f.out, { branch, want: 'status,clone,approve' })
    expect(ran.status, ran.stdout + ran.stderr).toBe(0)
    expect(ran.stdout).toContain(exact.actual + '   (written in the file)')
    expect(ran.stdout).toContain(clone.actual + '   (changed for this proof: replaced branch main with agent/fixture')
    expect(ran.stdout).toContain(approval.actual + '   (changed for this proof: replaced <his words> with proof-only words')
    expect(ran.stdout).toContain('guide  ' + clone.original)
    expect(fs.readFileSync(path.join(f.out, 'summary.md'), 'utf8')).toContain('VERDICT: PASS')
    const main = fixture(['node tools/handoff.mjs status'])
    const literal = planGuideLine(guideCommands(fs.readFileSync(bootstrapGuide, 'utf8')), 'clone', 'bootstrap', { branch: 'main' })
    record(main.out, 'clone', literal.actual, literal)
    const ranMain = verdict(main.out, { branch: 'main', want: 'clone' })
    expect(ranMain.status, ranMain.stdout + ranMain.stderr).toBe(0)
    expect(ranMain.stdout).toContain(literal.actual + '   (written in the file)')
  })

  it('returns a failing process status for a forged substitution, a bad result or a missing row', () => {
    const f = fixture(['node tools/handoff.mjs status'])
    const correct = planGuideLine(f.commands, 'status', 'clone')
    const actual = correct.actual + ' --not-in-guide'
    record(f.out, 'mismatch', actual, { ...correct, actual, change: 'made up for this test' })
    record(f.out, 'bad-result', correct.actual, correct, 'FAIL: own fixture', '1', '0', 'no')
    const ran = verdict(f.out, { want: 'mismatch,bad-result,not-run' })
    expect(ran.status).toBe(1)
    expect(ran.stdout).toContain('does not match the guide or a permitted proof substitution')
    expect(ran.stdout).toContain('bad-result: MEASURED exit 1, STATED wanted 0')
    expect(ran.stdout).toContain('not-run: never ran')
    expect(ran.stdout).not.toContain(actual + '   (written in the file)')
    expect(fs.readFileSync(path.join(f.out, 'verdict.txt'), 'utf8')).toContain('VERDICT: FAIL')
  })

  it('keeps the shader and upload stand-in commands separate from the guide', () => {
    const shader = fixture(['git clone --branch main https://example.test/film.git folder'])
    record(shader.out, 'clone', 'git clone --branch unrelated https://example.test/film.git shaders')
    const shaders = verdict(shader.out, { mode: 'shaders', want: 'clone' })
    expect(shaders.status).toBe(0)
    expect(shaders.stdout).toContain('the shader job ran its own line, not a guide command')
    const upload = fixture(['node tools/handoff.mjs upload'])
    record(upload.out, 'upload-test', 'node tools/handoff.mjs upload-test')
    const test = verdict(upload.out, { mode: 'upload', want: 'upload-test' })
    expect(test.status).toBe(0)
    expect(test.stdout).toContain("the upload's own test, by design not a guide command")
    expect(verdict(upload.out).status).toBe(1)
  })

  it('labels the Windows picture-only pass without treating it as render readiness', () => {
    const f = fixture(['node tools/handoff.mjs test'])
    const test = planGuideLine(f.commands, 'test', 'clone')
    const ending = 'PASS: the picture passed on the hosted card, and the render is not ready: the final mixes are missing'
    record(f.out, 'test', test.actual, test, ending)
    fs.writeFileSync(path.join(f.out, 'test.out.txt'), 'progress\n' + ending + '\n')
    const windows = verdict(f.out, { job: 'windows-3840', want: 'test' })
    expect(windows.status).toBe(0)
    expect(windows.stdout).toContain('(picture only; render not ready)')
    const small = verdict(f.out, { job: 'windows-powershell-small', want: 'test' })
    expect(small.status).toBe(1)
    expect(small.stdout).toContain('needs a render-ready short test')
  })

  it.skipIf(process.platform === 'win32')('executes newly written guide arguments through the Bash runner', () => {
    const cmd = 'node tools/handoff.mjs setup\t--only-in-the-guide'
    const f = fixture([cmd])
    fs.mkdirSync(path.join(f.clone, 'tools'))
    fs.writeFileSync(path.join(f.clone, 'tools', 'handoff.mjs'), 'console.log(process.argv.slice(2).join(" "))\n')
    const script = 'HELP="$1"; . "$HELP/proof.sh"; line setup 0 setup --only-in-the-guide'
    const ran = spawnSync('bash', ['-c', script, 'proof', helpers], {
      cwd: f.clone, encoding: 'utf8',
      env: { ...process.env, PROOF_GUIDE: f.guide, PROOF_GUIDE_SOURCE: 'clone', PROOF_OUT: f.out, PROOF_BRANCH: '' },
    })
    expect(ran.status, ran.stdout + ran.stderr).toBe(0)
    expect(fs.readFileSync(path.join(f.out, 'setup.out.txt'), 'utf8')).toBe('setup --only-in-the-guide\n')
    const checked = verdict(f.out, { want: 'setup' })
    expect(checked.status, checked.stdout + checked.stderr).toBe(0)
    expect(checked.stdout).toContain(cmd + '   (written in the file)')
  })

  it.skipIf(!havePowerShell)('executes the guide line in PowerShell and keeps native stderr for the verdict', () => {
    const cmd = 'node tools/handoff.mjs status --from-the-guide'
    const f = fixture([cmd])
    const script = [
      '$Help = $env:PROOF_HELP',
      '. (Join-Path $Help "proof.ps1")',
      '$script:ProofGuide = $env:PROOF_GUIDE',
      '$script:ProofGuideSource = "clone"',
      'Line "status-before-clone" "1" "status" "Cannot find module" -Once',
      'if (-not $script:LastOk) { exit 1 }; exit 0',
    ].join('; ')
    const ran = spawnSync(powerShell, ['-NoProfile', '-NonInteractive', '-Command', script], {
      cwd: f.clone, encoding: 'utf8',
      env: { ...process.env, PROOF_HELP: helpers, PROOF_GUIDE: f.guide, PROOF_OUT: f.out, PROOF_BRANCH: '', POWERSHELL_TELEMETRY_OPTOUT: '1' },
    })
    expect(ran.status, ran.stdout + ran.stderr).toBe(0)
    expect(fs.readFileSync(path.join(f.out, 'status-before-clone.out.txt'), 'utf8')).toContain('Cannot find module')
    const checked = verdict(f.out, { want: 'status-before-clone' })
    expect(checked.status, checked.stdout + checked.stderr).toBe(0)
    expect(checked.stdout).toContain(cmd + '   (written in the file)')
  })
})
