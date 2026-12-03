import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as L from '../tools/lib/handoff.mjs'
import * as F from '../tools/lib/handoff-film.mjs'
import * as Work from '../tools/lib/handoff-work.mjs'
import * as Film from '../tools/lib/handoff-render.mjs'
import * as X from '../tools/lib/handoff-machine.mjs'
import { CARD_ENV, PROFILE_ENV, processStart, profileRoot, stopVerifiedTree } from '../tools/lib/handoff-processes.mjs'
import { compositorHash } from '../tools/lib/globes-hash.mjs'

const marks = F.readMarks()
const roots: string[] = []
const temporary = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff render '))
  roots.push(root)
  return root
}
afterEach(() => {
  vi.unstubAllEnvs()
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

const TREE = `
const { spawn } = require('node:child_process')
const c = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' })
console.log('started ' + c.pid)
setInterval(() => {}, 1000)
`
const gone = async (pid: number) => {
  for (let i = 0; i < 100; i++) {
    if (processStart(pid) === null) return true
    await new Promise((r) => setTimeout(r, 100))
  }
  return false
}

describe('an ended call takes all it started with it', () => {
  it.skipIf(process.platform === 'win32')('ends the tool and what the tool started, and nothing where the start is not the recorded one', async () => {
    const parent = spawn(process.execPath, ['-e', TREE], { stdio: ['ignore', 'pipe', 'ignore'], detached: true })
    const exited = once(parent, 'exit')
    let child = 0
    try {
      const [said] = await once(parent.stdout, 'data')
      child = Number(/started (\d+)/.exec(String(said))?.[1])
      const pid = parent.pid as number
      const started = processStart(pid) as string
      expect(started).toBeTruthy()
      expect(processStart(child)).toBeTruthy()
      expect(stopVerifiedTree({ pid, started: `${started}0` })).toBe(false)
      expect(stopVerifiedTree({ pid: process.pid, started: processStart(process.pid) })).toBe(false)
      expect(processStart(pid)).toBe(started)
      expect(processStart(child)).toBeTruthy()
      expect(stopVerifiedTree({ pid, started })).toBe(true)
      await exited
      expect(await gone(pid)).toBe(true)
      expect(await gone(child)).toBe(true)
    } finally {
      for (const pid of [parent.pid, child]) {
        try {
          if (pid) process.kill(pid, 'SIGKILL')
        } catch {}
      }
    }
  }, 30_000)

  it('a tool that writes no line for its limit is ended with what it started, and the call says so', async () => {
    const H = temporary()
    const notes: string[] = []
    const r = await Work.runFile({ H, note: (line: string) => notes.push(line) }, process.execPath, ['-e', TREE], null, { silent: 1 })
    expect(r.silent).toBe(true)
    expect(r.code).not.toBe(0)
    const child = Number(/started (\d+)/.exec(r.tail.join('\n'))?.[1])
    expect(child).toBeGreaterThan(0)
    expect(await gone(child)).toBe(true)
    expect(notes.join('\n')).toContain('it is ended here with all it started')
    expect(JSON.parse(fs.readFileSync(path.join(H, 'children.json'), 'utf8'))).toEqual([])
  }, 60_000)

  it('a tool that ends by itself is not called silent', async () => {
    const r = await Work.runFile({ H: temporary(), note: () => {} }, process.execPath, ['-e', "console.log('one line')"], null, { silent: 30 })
    expect(r).toMatchObject({ code: 0, silent: false, tail: ['one line'] })
  })
})

describe('the size the tool draws at, and the room it asks for', () => {
  const real = Work.modeOf({ T: L.testSwitches('') }, marks)
  const small = Work.modeOf({ T: L.testSwitches('small,linux') }, marks)

  it('draws the masters at 3840 x 2160 at the tier of the finals, and the test of the tool itself small', () => {
    expect(real).toMatchObject({ small: false, local: true, tier: marks.tier, fps: 60, plan: marks.planFile })
    expect(real.format).toMatchObject({ id: 'uhd', width: 3840, height: 2160 })
    expect(small).toMatchObject({ small: true, tier: 'draft', fps: 60, local: process.platform !== 'linux' })
    expect(small.format).toMatchObject({ id: 'preview', width: 960, height: 540 })
    expect(small.master).toEqual(real.format)
  })

  it('names the two films as the marks name them, and a test of the tool by another name', () => {
    expect(Film.filmName(marks, 'with-prompt', real)).toBe('Snow Globe Seasons - With Prompt - 3840x2160.mp4')
    expect(Film.filmName(marks, 'without-prompt', real)).toBe('Snow Globe Seasons - Without Prompt - 3840x2160.mp4')
    expect(Film.filmName(marks, 'with-prompt', small)).toBe('Snow Globe Seasons - With Prompt - 960x540 (tool test).mp4')
  })

  it('counts as there only what this render made, and asks for three pieces of pictures, the pieces and both films', () => {
    const H = temporary()
    const ctx = { H, T: L.testSwitches('') }
    const before = Work.roomPlan(ctx, real, marks)
    expect(before.spare).toBe(3 * 1024 ** 3)
    expect(before.need).toBeGreaterThan(3 * F.PIECE_MOST * F.PNG_BYTES)
    expect(before.left).toBe(Math.max(0, before.need - before.there))
    fs.mkdirSync(path.join(H, 'frames', 'piece'), { recursive: true })
    fs.mkdirSync(path.join(H, 'films'), { recursive: true })
    fs.mkdirSync(path.join(H, 'test'), { recursive: true })
    fs.writeFileSync(path.join(H, 'frames', 'piece', 'frame-000000.png'), Buffer.alloc(1000))
    fs.writeFileSync(path.join(H, 'films', 'a.mp4'), Buffer.alloc(500))
    fs.writeFileSync(path.join(H, 'test', 'not-of-the-render.png'), Buffer.alloc(700))
    expect(Work.roomPlan(ctx, real, marks).there - before.there).toBe(1500)
    const measured = Work.roomPlan(ctx, real, marks, { pngBytes: 10e6, rate: 80 })
    const other = Work.roomPlan(ctx, real, marks, { pngBytes: 14e6, rate: 80 })
    expect(Math.abs(other.need - measured.need - (3 * F.PIECE_MOST + 2 * 23) * 4e6 * 1.1)).toBeLessThan(2)
    expect(Work.roomPlan({ H, T: L.testSwitches('small,linux') }, small, marks).spare).toBe(64 * 1024 ** 2)
  })

  it('puts the installed Chrome on the card for the draw tool of the film, and leaves the test machines as they are', () => {
    for (const name of [PROFILE_ENV, 'SHOWCASE_LOCAL_ARGS', CARD_ENV, 'SHOWCASE_RENDERER']) vi.stubEnv(name, '')
    vi.stubEnv('SHOWCASE_CHROME', process.execPath)
    const H = temporary()
    expect(Work.setChromeSwitches({ H, T: L.testSwitches('angle=d3d11') })).toEqual(['--force_high_performance_gpu', '--use-angle=d3d11'])
    expect(process.env[PROFILE_ENV]).toBe(profileRoot(H))
    expect(process.env[CARD_ENV]).toBe('1')
    expect(process.env.SHOWCASE_RENDERER).toBe('swiftshader')
    expect(process.env.SHOWCASE_CHROME).toBe(process.execPath)
    if (process.platform === 'linux') {
      Work.setChromeSwitches({ H, T: L.testSwitches('linux') })
      expect(process.env[CARD_ENV]).toBeUndefined()
    }
  })
})

describe('the words test, render and check start nothing before the pin stands', () => {
  const ctxOf = (cmd: string, args: string[]) => ({ cmd, args, H: temporary(), T: L.testSwitches('small,linux'), say: () => {}, note: () => {} })
  const checkout = () => ({ head: 'a'.repeat(40), dirty: [] as string[], engine: marks.engine, planSha256: marks.planSha256, marks })

  it('each names the line of the pin and leaves no record', async () => {
    for (const [cmd, word] of [['test', Film.shortTest], ['render', Film.fullRender], ['check', Film.check]] as const) {
      const ctx = ctxOf(cmd, ['--relay', '/no/such/clone'])
      const got = await word(ctx, { checkout })
      expect(got, cmd).toMatchObject({ pass: false, refused: true })
      expect(got.why, cmd).toContain(`Run this line first: ${X.toolLine('pin --expect <the 40 characters of the RENDER PIN entry>')}`)
      expect(fs.readdirSync(ctx.H), cmd).toEqual([])
    }
  })
})

describe("the stand in of the draw tool, for the tool's own tests", () => {
  const ctxOf = (cmd: string, switches: string) => ({ cmd, args: ['--relay', '/no/such/clone'], H: temporary(), T: L.testSwitches(switches), say: () => {}, note: () => {} })
  const run = async (switches: string, args: string[]) => {
    const child = spawn(process.execPath, [path.resolve('tools/lib/handoff-stand-in-draw.mjs'), ...args], { env: { ...process.env, [L.TEST_VARIABLE]: switches }, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    const [code] = await once(child, 'exit')
    return { code, lines: out.split('\n').filter(Boolean), err }
  }

  it('is refused by the short test, and by the render and the check where the small size is not asked', async () => {
    const test = await Film.shortTest(ctxOf('test', 'small,linux,stand-in-draw'))
    expect(test).toMatchObject({ pass: false, refused: true })
    expect(test.why).toContain("the film's own draw tool")
    for (const [cmd, word] of [['render', Film.fullRender], ['check', Film.check]] as const) {
      const got = await word(ctxOf(cmd, 'linux,stand-in-draw'))
      expect(got, cmd).toMatchObject({ pass: false, refused: true })
      expect(got.why, cmd).toContain('small size alone')
    }
  })

  it("runs under its two switches alone and leaves a folder that the film's own piece tool takes", async () => {
    const dir = path.join(temporary(), 'frames')
    const frames = [2878, 2879, 2880, 2881]
    const args = ['--plan', path.resolve(marks.planFile), '--format', 'preview', '--tier', 'draft', '--step', '1', '--coarse', '1', '--join', 'no', '--first', String(frames[0]), '--last', String(frames[3]), '--frames', dir]
    for (const switches of ['', 'small', 'stand-in-draw']) {
      const not = await run(switches, args)
      expect(not.code, switches).toBe(2)
      expect(not.err, switches).toContain('nowhere else')
    }
    expect(fs.existsSync(dir)).toBe(false)

    const got = await run('small,stand-in-draw', args)
    expect(got.err).toBe('')
    expect(got.code).toBe(0)
    expect(got.lines.map((l) => /^pass 1 of 1, frame (\d+) \(\d of 4\): [\d.]+ s, [0-9a-f]{16}, /.exec(l)).filter(Boolean).map((m) => Number(m![1]))).toEqual(frames)
    const record = JSON.parse(fs.readFileSync(path.join(dir, 'frames.json'), 'utf8'))
    expect(record).toMatchObject({ plan: marks.plan, planSha256: marks.planSha256, engineHash: marks.engine, tier: 'draft', format: 'preview', fps: marks.fps, frameCount: marks.cut.pictures, renderer: "the stand in of the handoff's own tests", assets: null })
    expect(record.browser).toMatch(/^no browser, in place of Chrome /)
    for (const i of frames) {
      const file = path.join(dir, `frame-${String(i).padStart(6, '0')}.png`)
      const png = fs.readFileSync(file)
      expect(L.sha256File(file), String(i)).toBe(record.frames[i].sha256)
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], String(i)).toEqual([960, 540])
    }
    expect(new Set(frames.map((i) => record.frames[i].sha256)).size).toBe(frames.length)
    expect(record.frames[2879].compositor).toBeUndefined()
    expect(record.frames[2880].compositor).toBe(compositorHash())

    const P = await import('../tools/lib/pieces.mjs')
    const D = await import('../tools/lib/drawn.mjs')
    const list = await D.planCut(D.readPlan(path.resolve(marks.planFile)).plan)
    expect(() => P.folderRecord(dir, { track: 'cut', plan: marks.plan, planSha256: marks.planSha256, engineHash: marks.engine, tier: 'draft', format: 'preview', frameCount: marks.cut.pictures }, list)).not.toThrow()

    const again = await run('small,stand-in-draw', args)
    expect(again.code).toBe(0)
    expect(again.lines.filter((l) => l.startsWith('pass '))).toEqual([])
  }, 120000)
})

describe('what the checkout carries for the render', () => {
  it('holds the 12 reference pictures at half the size of the film, each the file its record names', () => {
    const refs = JSON.parse(fs.readFileSync(path.join(F.REFS_DIR, 'refs.json'), 'utf8'))
    expect(refs).toMatchObject({ planSha256: marks.planSha256, engineHash: marks.engine, tier: marks.tier, format: marks.format, width: marks.width, height: marks.height })
    expect(refs.frames.map((r: { frame: number }) => r.frame)).toEqual(F.REF_FRAMES)
    for (const r of refs.frames) {
      expect(r.file).toBe(`frame-${String(r.frame).padStart(6, '0')}.webp`)
      expect(L.sha256File(path.join(F.REFS_DIR, r.file)), r.file).toBe(r.sha256)
      expect([r.width, r.height]).toEqual([marks.width / 2, marks.height / 2])
    }
    expect(fs.readdirSync(F.REFS_DIR).sort()).toEqual([...refs.frames.map((r: { file: string }) => r.file), 'refs.json'].sort())
  })

  it('holds the pack of the opening at the size of the film, with the pictures of the opening', () => {
    const pack = JSON.parse(fs.readFileSync(path.join(F.PACK_DIR, 'pack.json'), 'utf8'))
    const manifest = JSON.parse(fs.readFileSync(path.join(F.PACK_DIR, 'manifest.json'), 'utf8'))
    expect(manifest).toMatchObject({ width: marks.width, height: marks.height, fps: marks.fps, frameCount: marks.opening.pictures })
    expect(pack).toMatchObject({ width: marks.width, height: marks.height, fps: marks.fps, frameCount: marks.opening.pictures })
    for (const f of pack.files) {
      expect(fs.statSync(path.join(F.PACK_DIR, f.name)).size, f.name).toBe(f.bytes)
      expect(L.sha256File(path.join(F.PACK_DIR, f.name)), f.name).toBe(f.sha256)
    }
    expect(fs.readdirSync(F.PACK_DIR).sort()).toEqual(['manifest.json', 'opening.bin', 'pack.json'])
  })
})

describe('the sheets of the short test', () => {
  const noise = (w: number, h: number, seed: number) => {
    const b = Buffer.alloc(w * h * 3)
    let x = seed
    for (let i = 0; i < b.length; i++) {
      x = (x * 1103515245 + 12345) & 0x7fffffff
      b[i] = (x >> 16) & 255
    }
    return b
  }
  const item = (i: number) => ({ label: `frame ${i}`, pairs: [{ ref: noise(480, 270, i + 1), here: noise(480, 270, i + 50), w: 480, h: 270, label: 'the whole picture' }] })

  it('are three files with the same names at every run, each with its share of the pictures, each made to fit a file of the channel', async () => {
    const dir = temporary()
    const items = [0, 1, 2, 3, 4].map(item)
    const full = await Film.testSheets(items, dir, 'a test of the sheets', 1e9)
    expect(full.map((s: any) => path.basename(s.file))).toEqual([1, 2, 3].map(F.testSheetName))
    expect(F.TEST_SHEETS).toBe(3)
    expect(full.map((s: any) => [s.pictures, s.quality, s.scale])).toEqual([[2, 82, 1], [2, 82, 1], [1, 82, 1]])
    const most = Math.floor(Math.min(full[0].bytes, full[1].bytes) * 0.6)
    const fitted = await Film.testSheets(items, dir, 'a test of the sheets', most)
    for (const s of fitted) {
      expect(s.bytes).toBeLessThanOrEqual(most)
      expect(fs.statSync(s.file).size).toBe(s.bytes)
    }
    for (const s of fitted.slice(0, 2)) expect(s.quality * s.scale).toBeLessThan(82)
  }, 120000)

  it('a sheet without a picture is still made, and one that cannot fit is given at its smallest with its size', async () => {
    const dir = temporary()
    const sheets = await Film.testSheets([item(0)], dir, 'a test of the sheets', 1)
    expect(sheets.map((s: any) => s.pictures)).toEqual([1, 0, 0])
    expect(sheets.map((s: any) => [s.quality, s.scale])).toEqual([[34, 0.5], [34, 0.5], [34, 0.5]])
    for (const s of sheets) expect(s.bytes).toBeGreaterThan(1)
    expect(fs.readdirSync(dir).sort()).toEqual([1, 2, 3].map(F.testSheetName))
  }, 120000)
})

describe("npm's cache", () => {
  it('lies under programs beside the checkout, always so when the checkout is the folder film of the render', () => {
    expect(X.npmCacheDir(path.join('r', 'film'), '')).toBe(path.join('r', 'programs', 'npm-cache'))
    expect(X.npmCacheDir(path.join('r', 'FILM'), '')).toBe(path.join('r', 'programs', 'npm-cache'))
    expect(X.npmCacheDir(path.join('r', 'clone'), '')).toBe('')
    expect(X.npmCacheDir(path.join('r', 'clone'), path.join('r', 'programs'))).toBe(path.join('r', 'programs', 'npm-cache'))
  })

  it('is named in every line of npm that setup runs, the build as well, so that npm lays its log nowhere else', () => {
    const lines = fs.readFileSync(path.resolve('tools', 'lib', 'handoff-work.mjs'), 'utf8').split('\n').filter((l) => l.includes("[npm, '"))
    expect(lines.map((l) => l.match(/\[npm, '(\w+)'/)?.[1])).toEqual(['ci', 'run'])
    for (const l of lines) expect(l).toContain(', ...cache])')
  })
})
