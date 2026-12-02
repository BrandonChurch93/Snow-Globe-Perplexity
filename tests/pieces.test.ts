import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { config } from '../src/config'
import type { Plan } from '../src/film/cut'
import { planCut, readPlan } from '../tools/lib/drawn.mjs'
import { decodedHashes, encodeFrames, join, keyFrames, probe, videoSettings } from '../tools/lib/encode.mjs'
import { compositorHash } from '../tools/lib/globes-hash.mjs'
import { CUT_MARGIN_DB, FLOOR_DB, PIECE_SECONDS, cutSha, finalFilm, layPieces, pieceSpans, readPieces } from '../tools/lib/pieces.mjs'

type Any = Record<string, any>
const W = config.formats.preview.width
const H = config.formats.preview.height
const rate = config.audio.sampleRate
const sha256 = (data: Buffer | string): string => crypto.createHash('sha256').update(data).digest('hex')
const frameName = (i: number): string => `frame-${String(i).padStart(6, '0')}.png`
const ENGINE = 'aaaaaaaaaaaaaaaa'
const BASE = [
  [150, 50, 50],
  [40, 140, 60],
  [50, 60, 160],
  [150, 130, 40],
]

const plan: Plan = {
  id: 'test-pieces',
  shots: [
    {
      id: 'open',
      kind: 'hold',
      season: 'winter',
      bars: 2,
      takes: [
        { id: 'pull', beats: 6, shows: 'the pull back from the macro camera', from: 'macro', to: 'hero', ease: 'pull' },
        { id: 'low', beats: 2, shows: 'the globe from below', camera: 'low' },
      ],
    },
    {
      id: 'row',
      kind: 'globes',
      bars: 1,
      shows: 'two globes side by side',
      room: 'winter',
      music: 'winter',
      takes: [
        { id: 'row-wide', beats: 2, shows: 'the two from the front', camera: { camera: 'hero', distanceMm: 900, aimHeightMm: 60 } },
        { id: 'row-near', beats: 2, shows: 'closer on the two', camera: { camera: 'hero', distanceMm: 600, aimHeightMm: 60 } },
      ],
      globes: [
        { id: 'one', season: 'winter', xMm: -150, zMm: 0 },
        { id: 'two', season: 'spring', xMm: 150, zMm: 0 },
      ],
    },
  ],
}

let root = ''
let planFile = ''
let sha = ''
let list: Any = {}
const at = (...parts: string[]): string => path.join(root, ...parts)
const takeAt = (i: number, of: Any = list): number => of.takes.findIndex((t: Any) => i >= t.first && i <= t.last)

/** A picture that is its frame's own: the ground of its take, a shade that follows the frame, and a bar that moves with it. */
async function picture(i: number, of: Any = list): Promise<Buffer> {
  const [r, g, b] = BASE[takeAt(i, of) % BASE.length]!.map((v) => v + (i % 24) * 2)
  const bar = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="${(i * 7) % (W - 120)}" y="${(i * 3) % (H - 80)}" width="120" height="80" fill="#f0f0f0"/></svg>`)
  return sharp({ create: { width: W, height: H, channels: 3, background: { r: r!, g: g!, b: b! } } }).composite([{ input: bar }]).png().toBuffer()
}

async function machine(dir: string, frames: number[], change: Any = {}): Promise<void> {
  fs.mkdirSync(dir, { recursive: true })
  const record: Any = { plan: plan.id, planSha256: sha, engineHash: ENGINE, tier: 'draft', format: 'preview', fps: list.fps, frameCount: list.frameCount, renderer: 'a renderer of this test', browser: 'A Browser 1.2', assets: 'cccccccccccccccc', list, ...change, frames: {} }
  for (const i of frames) {
    const bytes = await picture(i, record.list)
    fs.writeFileSync(path.join(dir, frameName(i)), bytes)
    const several = record.list.shots.some((t: Any) => t.kind === 'globes' && i >= t.first && i <= t.last)
    record.frames[i] = { sha256: sha256(bytes), seconds: 1, camera: [0, 0, 0, 0, 0, 0, 16], shot: 'open', season: 'winter', ...(several ? { compositor: compositorHash() } : {}) }
  }
  fs.writeFileSync(path.join(dir, 'frames.json'), `${JSON.stringify(record, null, 2)}\n`)
}

function wavFile(file: string, seconds: number): string {
  const n = Math.round(seconds * rate)
  const data = Buffer.alloc(n * 2)
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(6000 * Math.sin((2 * Math.PI * 330 * i) / rate)), i * 2)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(1, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * 2, 28)
  head.writeUInt16LE(2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  fs.writeFileSync(file, Buffer.concat([head, data]))
  return file
}

const range = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, k) => a + k)
const copy = (from: string, to: string): string => {
  fs.cpSync(from, to, { recursive: true })
  return to
}
const names = (dir: string): string[] => fs.readdirSync(dir).filter((f) => f.endsWith('.mp4')).sort()
const record = (file: string): Any => JSON.parse(fs.readFileSync(`${file}.json`, 'utf8'))

async function run(args: Any): Promise<{ said: string[]; got: Any; code: number | undefined }> {
  const said: string[] = []
  const before = process.exitCode
  process.exitCode = undefined
  try {
    const got = await finalFilm({ plan: planFile, tier: 'draft', format: 'preview', engine: ENGINE, ...args }, (line: string) => said.push(line))
    return { said, got, code: process.exitCode as number | undefined }
  } finally {
    process.exitCode = before
  }
}
const refusal = async (args: Any): Promise<string> => {
  const before = process.exitCode
  try {
    await finalFilm({ plan: planFile, tier: 'draft', format: 'preview', engine: ENGINE, ...args }, () => {})
  } catch (err) {
    return String((err as Error).message)
  } finally {
    process.exitCode = before
  }
  return 'it was not refused'
}

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'pieces-'))
  planFile = at('plan.json')
  fs.writeFileSync(planFile, JSON.stringify(plan))
  sha = readPlan(planFile).sha
  list = await planCut(plan)
  await machine(at('a'), range(0, 216))
  await machine(at('b'), range(216, 431))
  wavFile(at('film.wav'), list.frameCount / list.fps)
  await run({ piece: true, fps: '60', frames: at('a'), first: '0', last: '215', out: at('p60') })
  await run({ piece: true, fps: '60', frames: at('b'), first: '216', last: '431', out: at('p60b') })
  await run({ piece: true, fps: '30', frames: at('a'), first: '0', last: '215', out: at('p30') })
  await run({ piece: true, fps: '30', frames: at('b'), first: '216', last: '431', out: at('p30') })
}, 300_000)

afterAll(() => {
  fs.rmSync(root, { recursive: true, force: true })
})

describe('the stretches that pieces are made of (order 531, mend one)', () => {
  it('has a plan of 432 frames in four takes that begin on 0, 216, 288 and 360', () => {
    expect([list.fps, list.frameCount, list.takes.map((t: Any) => [t.first, t.last])]).toEqual([60, 432, [[0, 215], [216, 287], [288, 359], [360, 431]]])
  })

  it('lays a border on the first frame of every take, at every frame and at every second one', () => {
    const spans = (step: number, first: number | null = null, last: number | null = null): number[][] => pieceSpans({ takes: list.takes, frameCount: 432, step, fps: 60 / step, first, last }).map((s: Any) => [s.first, s.last, s.frames.length])
    expect(spans(1)).toEqual([[0, 215, 216], [216, 287, 72], [288, 359, 72], [360, 431, 72]])
    expect(spans(2)).toEqual([[0, 214, 108], [216, 286, 36], [288, 358, 36], [360, 430, 36]])
    expect(spans(1, 100, 300)).toEqual([[100, 215, 116], [216, 287, 72], [288, 300, 13]])
    expect(spans(2, 101, 216)).toEqual([[102, 214, 57], [216, 216, 1]])
  })

  it(`cuts a stretch without a cut into pieces of ${PIECE_SECONDS} seconds at the most`, () => {
    const spans = (fps: number): number[][] => pieceSpans({ takes: [], frameCount: 2000, step: 60 / fps, fps }).map((s: Any) => [s.first, s.last, s.frames.length])
    expect(spans(60)).toEqual([[0, 719, 720], [720, 1439, 720], [1440, 1999, 560]])
    expect(spans(30)).toEqual([[0, 718, 360], [720, 1438, 360], [1440, 1998, 280]])
  })
})

describe('a piece of the final film from a folder of drawn frames (order 531, mend one)', () => {
  it('makes the pieces of two folders at 60 pictures a second from every frame, each beginning with a key frame and closed in itself', () => {
    expect(names(at('p60'))).toEqual(['piece-000000-000215.mp4'])
    expect(names(at('p60b'))).toEqual(['piece-000216-000287.mp4', 'piece-000288-000359.mp4', 'piece-000360-000431.mp4'])
    for (const [dir, name, frames] of [[at('p60'), 'piece-000000-000215.mp4', 216], [at('p60b'), 'piece-000216-000287.mp4', 72]] as [string, string, number][]) {
      const file = path.join(dir, name)
      const seen = probe(file)
      expect([seen.width, seen.height, seen.fps, seen.frames, seen.audio]).toEqual([W, H, 60, frames, null])
      expect(keyFrames(file)[0]).toBe(0)
      const d = decodedHashes(file)
      expect([d.ok, d.frames.length]).toEqual([true, frames])
    }
  })

  it('makes the pieces at 30 pictures a second from the even frames alone', () => {
    expect(names(at('p30'))).toEqual(['piece-000000-000214.mp4', 'piece-000216-000286.mp4', 'piece-000288-000358.mp4', 'piece-000360-000430.mp4'])
    const seen = probe(at('p30', 'piece-000216-000286.mp4'))
    expect([seen.fps, seen.frames]).toEqual([30, 36])
    expect(record(at('p30', 'piece-000216-000286.mp4')).step).toBe(2)
  })

  it('writes a record that names the plan, the cut list, the engine, the tier, the format, the frames, one hash over them, the settings, the tools and the hash of the piece', () => {
    const file = at('p60b', 'piece-000216-000287.mp4')
    const r = record(file)
    const folder = JSON.parse(fs.readFileSync(at('b', 'frames.json'), 'utf8'))
    expect({ kind: r.kind, track: r.track, plan: r.plan, planSha256: r.planSha256, cutSha256: r.cutSha256, engineHash: r.engineHash, tier: r.tier, format: r.format, fps: r.fps, filmFps: r.filmFps, frameCount: r.frameCount, step: r.step, first: r.first, last: r.last, frames: r.frames }).toEqual({
      kind: 'piece', track: 'cut', plan: 'test-pieces', planSha256: sha, cutSha256: cutSha(list), engineHash: ENGINE, tier: 'draft', format: 'preview', fps: 60, filmFps: 60, frameCount: 432, step: 1, first: 216, last: 287, frames: 72,
    })
    expect(r.framesSha256).toBe(sha256(range(216, 287).map((i) => `${i} ${folder.frames[i].sha256}`).join('\n')))
    expect([r.firstSha256, r.lastSha256]).toEqual([folder.frames[216].sha256, folder.frames[287].sha256])
    expect(r.settings).toEqual(videoSettings({ format: config.formats.preview, fps: 60 }))
    expect(r.encoder).toContain('libx264')
    expect(Object.keys(r.tools).sort()).toEqual(['ffmpeg', 'node', 'x264'])
    expect(r.sha256).toBe(sha256(fs.readFileSync(file)))
    expect(r.keyFrames[0]).toBe(0)
    expect(r.decodedSha256).toBe(sha256(decodedHashes(file).frames.map((f: Any) => f.hash).join('\n')))
    expect(r.psnr.floorDb).toBe(FLOOR_DB)
    expect(r.psnr.leastDb).toBeGreaterThanOrEqual(FLOOR_DB)
    expect(r.psnr.under).toEqual([])
    expect(r.witness).toEqual({ first: 'piece-000216-000287.first.png', last: 'piece-000216-000287.last.png' })
  })

  it('lays the first and the last source picture of a piece beside it, the pictures the one who joins holds the film against', () => {
    const same = (a: string, b: string): boolean => fs.readFileSync(a).equals(fs.readFileSync(b))
    expect(same(at('p60b', 'piece-000216-000287.first.png'), at('b', frameName(216)))).toBe(true)
    expect(same(at('p60b', 'piece-000216-000287.last.png'), at('b', frameName(287)))).toBe(true)
    expect(same(at('p30', 'piece-000216-000286.first.png'), at('b', frameName(216)))).toBe(true)
    expect(same(at('p30', 'piece-000216-000286.last.png'), at('b', frameName(286)))).toBe(true)
    expect(fs.readdirSync(at('p60')).sort()).toEqual(['piece-000000-000215.first.png', 'piece-000000-000215.last.png', 'piece-000000-000215.mp4', 'piece-000000-000215.mp4.json'])
  })

  it('does not encode a piece again that is there of the same frames and settings', async () => {
    const before = fs.statSync(at('p60', 'piece-000000-000215.mp4')).mtimeMs
    const { said, got } = await run({ piece: true, fps: '60', frames: at('a'), first: '0', last: '215', out: at('p60') })
    expect(said[0]).toBe('piece-000000-000215.mp4 is there already, of the same frames and settings: not encoded again')
    expect(got.made.map((m: Any) => m.reused)).toEqual([true])
    expect(fs.statSync(at('p60', 'piece-000000-000215.mp4')).mtimeMs).toBe(before)
  })

  it('refuses a piece by name where a frame of its stretch is missing or is not the bytes its record names, and makes the others', async () => {
    const dir = copy(at('b'), at('b-holes'))
    fs.rmSync(path.join(dir, frameName(230)))
    fs.writeFileSync(path.join(dir, frameName(300)), await picture(0))
    const { said, got, code } = await run({ piece: true, fps: '60', frames: dir, first: '216', last: '431', out: at('p-holes') })
    expect(said[0]).toBe('refused piece-000216-000287.mp4, frames 216 to 287: 1 of its 72 frames is not in the folder (230). Nothing was encoded for it.')
    expect(said[1]).toBe('refused piece-000288-000359.mp4, frames 288 to 359: 1 is not the bytes the record names (300). Nothing was encoded for it.')
    expect(names(at('p-holes'))).toEqual(['piece-000360-000431.mp4'])
    expect(got.refused.map((r: Any) => [r.first, r.last])).toEqual([[216, 287], [288, 359]])
    expect(code).toBe(1)
  }, 120_000)

  it('refuses a piece at 60 from a folder that holds the even frames alone, and names how many are not there', async () => {
    await machine(at('even'), range(0, 215).filter((i) => i % 2 === 0))
    const { said, code } = await run({ piece: true, fps: '60', frames: at('even'), first: '0', last: '215', out: at('p-even') })
    expect(said[0]).toMatch(/^refused piece-000000-000215\.mp4, frames 0 to 215: 108 of its 216 frames are not in the folder \(1, 3, 5, /)
    expect(code).toBe(1)
    expect(fs.existsSync(at('p-even'))).toBe(false)
  })

  it('refuses a folder of another plan, engine, tier or format, and one of another cut, before anything is encoded', async () => {
    const head = JSON.parse(fs.readFileSync(at('a', 'frames.json'), 'utf8'))
    const folder = (name: string, change: Any): string => {
      fs.mkdirSync(at(name), { recursive: true })
      fs.writeFileSync(at(name, 'frames.json'), JSON.stringify({ ...head, ...change }))
      return at(name)
    }
    const ask = (dir: string, more: Any = {}): Promise<string> => refusal({ piece: true, fps: '60', frames: dir, out: at('p-none'), ...more })
    expect(await ask(folder('other-engine', { engineHash: 'bbbbbbbbbbbbbbbb' }))).toMatch(/other-engine is of another engine \(bbbbbbbbbbbbbbbb, where aaaaaaaaaaaaaaaa is asked\): no piece is made of it$/)
    expect(await ask(folder('other-plan', { planSha256: 'f'.repeat(64) }))).toMatch(/other-plan is of another plan by its hash \(f{24}, where .{24} is asked\): no piece is made of it$/)
    expect(await ask(at('a'), { tier: 'final' })).toMatch(/a is of another tier \(draft, where final is asked\): no piece is made of it$/)
    expect(await ask(at('a'), { format: 'hd' })).toMatch(/a is of another format \(preview, where hd is asked\): no piece is made of it$/)
    const moved = JSON.parse(JSON.stringify(head.list))
    moved.takes[1].first = 214
    expect(await ask(folder('other-cut', { list: moved }))).toMatch(/other-cut is of another cut: its record's cut list is not the plan's own: takes\[1\]\.first is 214 in the record and 216 in the plan's cut\. No piece is made of it$/)
    expect(await ask(at('nowhere'))).toMatch(/nowhere holds no frames\.json, the record of its frames: no piece is made of it$/)
    expect(fs.existsSync(at('p-none'))).toBe(false)
  })

  it('refuses a rate that the frames of the film do not give, a frame that is no whole number, and a line that says no one thing to do', async () => {
    expect(await refusal({ piece: true, fps: '25', frames: at('a') })).toBe("a film at 25 pictures a second is not made of every frame, or of every second or third one, of the film's 60 frames a second")
    expect(await refusal({ piece: true, frames: at('a') })).toBe('--fps says the pictures a second of the film, 60 or 30: it is not given')
    expect(await refusal({ piece: true, fps: '60', frames: at('a'), first: '1.5' })).toBe('--first takes a frame of the film, a whole number from 0 on: 1.5')
    expect(await refusal({ fps: '60' })).toBe('one of --piece, --join, --proof and --opening says what is done')
    expect(await refusal({ piece: true, join: true, fps: '60' })).toBe('one of --piece, --join, --proof and --opening says what is done')
    expect(await refusal({ piece: true, fps: '60' })).toBe('--frames names the folder of drawn frames that the pieces are made of')
  })

  it('takes another floor on the line, marks a piece that is under it and sets the exit code', async () => {
    const { said, got, code } = await run({ piece: true, fps: '60', frames: at('b'), first: '360', last: '431', floor: '99', out: at('p-floor') })
    expect(said[0]).toMatch(/^piece-000360-000431\.mp4: frames 360 to 431, 72 pictures at 60 a second, \d+\.\d\d MB, least \d+(\.\d+)? dB from its source at frame \d+, and \d+ pictures? (is|are) under the floor of 99 dB \(.*\): the proof does not pass a film with this piece$/)
    expect(got.under).toBe(1)
    expect(code).toBe(1)
    expect(record(at('p-floor', 'piece-000360-000431.mp4')).psnr.floorDb).toBe(99)
    expect(await refusal({ piece: true, fps: '60', frames: at('b'), floor: '12' })).toBe('--floor takes the floor in dB for the luma of a picture against its source, from 20 to 100: 12')
  }, 120_000)

  it('does not know --help or any other switch, and says so in one line without doing anything', () => {
    const r = spawnSync('node', ['tools/final.mjs', '--help'], { encoding: 'utf8' })
    expect(r.status).toBe(1)
    expect(r.stderr).toMatch(/^--help is not known to node tools\/final\.mjs: it takes --piece, --join, --proof, .*Nothing was written or drawn\.\n$/)
  })
})

describe('the join of the pieces into the final film (order 531, mend one)', () => {
  it('joins the pieces of two folders in their order without encoding the picture again, lays the sound under it and writes the record', async () => {
    const { said, got } = await run({ join: true, fps: '60', pieces: `${at('p60b')},${at('p60')}`, sound: at('film.wav'), out: at('film-60.mp4') })
    const r = got.record
    expect(r).toEqual(record(at('film-60.mp4')))
    expect([r.kind, r.frames, r.seconds, r.fps, r.withOpening]).toEqual(['film', 432, 7.2, 60, false])
    expect(r.pieces.map((p: Any) => [p.file, p.first, p.last, p.frames, p.at])).toEqual([
      ['piece-000000-000215.mp4', 0, 215, 216, 0],
      ['piece-000216-000287.mp4', 216, 287, 72, 216],
      ['piece-000288-000359.mp4', 288, 359, 72, 288],
      ['piece-000360-000431.mp4', 360, 431, 72, 360],
    ])
    expect(r.pieces.map((p: Any) => p.sha256)).toEqual([sha256(fs.readFileSync(at('p60', 'piece-000000-000215.mp4'))), ...names(at('p60b')).map((n) => sha256(fs.readFileSync(at('p60b', n))))])
    expect(r.sound.sha256).toBe(sha256(fs.readFileSync(at('film.wav'))))
    expect(r.sha256).toBe(sha256(fs.readFileSync(at('film-60.mp4'))))
    const seen = probe(at('film-60.mp4'))
    expect([seen.frames, seen.fps, seen.width, seen.height, seen.audio?.codec, seen.audio?.sampleRate]).toEqual([432, 60, W, H, 'aac', rate])
    expect(r.probeLine).toMatch(/^960 x 540, 60 fps, 432 frames, 7\.2\d\d s, h264 yuv420p, /)
    expect(r.audio).toEqual({ codec: config.export.audioCodec, kbps: config.export.audioKbps, sampleRate: rate })
    const whole = decodedHashes(at('film-60.mp4')).frames.map((f: Any) => f.hash)
    const parts = [at('p60', 'piece-000000-000215.mp4'), ...names(at('p60b')).map((n) => at('p60b', n))].flatMap((f) => decodedHashes(f).frames.map((x: Any) => x.hash))
    expect(whole).toEqual(parts)
    expect(keyFrames(at('film-60.mp4'))).toEqual(expect.arrayContaining([0, 216, 288, 360]))
    expect(said[0]).toMatch(/^joined 4 pieces into .*film-60\.mp4: 432 pictures of the cut$/)
  }, 120_000)

  it('joins the pieces at 30 pictures a second into a film of the same length', async () => {
    const { got } = await run({ join: true, fps: '30', pieces: at('p30'), sound: at('film.wav'), out: at('film-30.mp4') })
    expect([got.record.frames, got.record.seconds, got.record.fps]).toEqual([216, 7.2, 30])
    expect(got.record.takes.map((t: Any) => [t.id, t.at, t.lastAt])).toEqual([['pull', 0, 107], ['low', 108, 143], ['row-wide', 144, 179], ['row-near', 180, 215]])
    expect(probe(at('film-30.mp4')).frames).toBe(216)
  }, 120_000)

  it('refuses a missing piece and names the frames that no piece holds', async () => {
    const dir = copy(at('p60b'), at('p60b-gap'))
    for (const f of ['piece-000288-000359.mp4', 'piece-000288-000359.mp4.json']) fs.rmSync(path.join(dir, f))
    expect(await refusal({ join: true, fps: '60', pieces: `${at('p60')},${dir}`, sound: at('film.wav'), out: at('no-film.mp4') })).toBe('the film is not joined:\n- no piece holds the frames 288 to 359')
    expect(await refusal({ join: true, fps: '60', pieces: at('p60b'), sound: at('film.wav'), out: at('no-film.mp4') })).toBe('the film is not joined:\n- no piece holds the frames 0 to 215')
    expect(await refusal({ join: true, fps: '60', pieces: at('p60'), sound: at('film.wav'), out: at('no-film.mp4') })).toBe('the film is not joined:\n- no piece holds the frames 216 to 431')
    expect(fs.existsSync(at('no-film.mp4'))).toBe(false)
  })

  it('refuses a border frame that two machines laid: the piece that ends on it and the piece that begins on it are named, and it is not laid twice', async () => {
    const { got } = await run({ piece: true, fps: '60', frames: at('a'), first: '0', last: '216', out: at('p60-over') })
    expect(got.made.map((m: Any) => path.basename(m.file))).toEqual(['piece-000000-000215.mp4', 'piece-000216-000216.mp4'])
    const said = await refusal({ join: true, fps: '60', pieces: `${at('p60-over')},${at('p60b')}`, sound: at('film.wav'), out: at('no-film.mp4') })
    expect(said).toMatch(/^the film is not joined:\n- frame 216 would be laid twice: .*p60-over\/piece-000216-000216\.mp4 holds 216 to 216 and .*p60b\/piece-000216-000287\.mp4 holds 216 to 287$/)
    expect(fs.existsSync(at('no-film.mp4'))).toBe(false)
  }, 120_000)

  it('lays a piece once that two folders hold with the same bytes, and refuses one that they hold with other bytes', async () => {
    const twin = copy(at('p60'), at('p60-twin'))
    const { said } = await run({ join: true, fps: '60', pieces: `${at('p60')},${twin},${at('p60b')}`, silent: true, out: at('film-twin.mp4') })
    expect(said[0]).toMatch(/p60-twin\/piece-000000-000215\.mp4 is there twice with the same bytes, and is laid once$/)
    expect(probe(at('film-twin.mp4')).frames).toBe(432)
    const r = record(path.join(twin, 'piece-000000-000215.mp4'))
    fs.appendFileSync(path.join(twin, 'piece-000000-000215.mp4'), Buffer.from([0]))
    fs.writeFileSync(path.join(twin, 'piece-000000-000215.mp4.json'), JSON.stringify({ ...r, sha256: sha256(fs.readFileSync(path.join(twin, 'piece-000000-000215.mp4'))) }))
    expect(await refusal({ join: true, fps: '60', pieces: `${at('p60')},${twin},${at('p60b')}`, silent: true, out: at('no-film.mp4') })).toMatch(/^the film is not joined:\n- frames 0 to 215 are there in two pieces with other bytes, .*p60\/piece-000000-000215\.mp4 and .*p60-twin\/piece-000000-000215\.mp4: one of them is taken away before the film is joined$/)
  }, 120_000)

  it('refuses pieces of two rates and of two films, and a piece that is not the bytes its record names', async () => {
    const mixed = copy(at('p60b'), at('p-mixed'))
    for (const f of ['piece-000000-000214.mp4', 'piece-000000-000214.mp4.json']) fs.copyFileSync(at('p30', f), path.join(mixed, f))
    expect(await refusal({ join: true, fps: '60', pieces: mixed, silent: true, out: at('no-film.mp4') })).toMatch(/^the film is not joined:\n- .*p-mixed\/piece-000000-000214\.mp4 is a piece of another film or rate: fps is 30, where 60 is asked\n- no piece holds the frames 0 to 215$/)
    const other = copy(at('p60'), at('p-other'))
    const r = record(path.join(other, 'piece-000000-000215.mp4'))
    fs.writeFileSync(path.join(other, 'piece-000000-000215.mp4.json'), JSON.stringify({ ...r, engineHash: 'bbbbbbbbbbbbbbbb' }))
    expect(await refusal({ join: true, fps: '60', pieces: `${other},${at('p60b')}`, silent: true, out: at('no-film.mp4') })).toMatch(/p-other\/piece-000000-000215\.mp4 is a piece of another film or rate: engineHash is bbbbbbbbbbbbbbbb, where aaaaaaaaaaaaaaaa is asked\n- no piece holds the frames 0 to 215$/)
    fs.writeFileSync(path.join(other, 'piece-000000-000215.mp4.json'), JSON.stringify({ ...r, planSha256: 'e'.repeat(64) }))
    expect(await refusal({ join: true, fps: '60', pieces: `${other},${at('p60b')}`, silent: true, out: at('no-film.mp4') })).toMatch(/piece-000000-000215\.mp4 is a piece of another film or rate: planSha256 is e{24}, where .{24} is asked/)
    fs.writeFileSync(path.join(other, 'piece-000000-000215.mp4.json'), JSON.stringify(r))
    fs.appendFileSync(path.join(other, 'piece-000000-000215.mp4'), Buffer.from([0]))
    expect(await refusal({ join: true, fps: '60', pieces: `${other},${at('p60b')}`, silent: true, out: at('no-film.mp4') })).toMatch(/^the film is not joined:\n- .*p-other\/piece-000000-000215\.mp4 is not the bytes its record names\n- no piece holds the frames 0 to 215$/)
    expect(fs.existsSync(at('no-film.mp4'))).toBe(false)
  })

  it('refuses a take that begins inside a piece', () => {
    const { pieces } = readPieces([at('p60'), at('p60b')])
    const of = { ...pieces[0]!.record }
    const takes = [...list.takes.slice(0, 2), { id: 'late', first: 250, last: 287 }]
    expect(layPieces(pieces, of, takes).problems).toEqual(['take late begins on frame 250 inside a piece: a border lies on the first frame of every take'])
    expect(layPieces(pieces, of, list.takes).problems).toEqual([])
  })

  it('refuses a sound whose length is not the film\'s, lets half a frame of the film pass, and refuses a film without a word on its sound', async () => {
    const ask = (wav: string): Promise<string> => refusal({ join: true, fps: '60', pieces: `${at('p60')},${at('p60b')}`, sound: wav, out: at('no-film.mp4') })
    expect(await ask(wavFile(at('long.wav'), 7.2 + 1 / 60))).toMatch(/^the film is not joined: the sound .*long\.wav is 7\.2167 s long and the film 7\.2000 s, 16\.7 ms apart, where half a frame of the film's 60 a second is let pass \(8\.3 ms\): it is the sound of another film$/)
    expect(await ask(wavFile(at('short.wav'), 7.2 - 0.6))).toMatch(/is 6\.6000 s long and the film 7\.2000 s, 600\.0 ms apart/)
    expect(await ask(at('none.wav'))).toMatch(/^the film is not joined: the sound is not there: .*none\.wav$/)
    expect(await refusal({ join: true, fps: '60', pieces: `${at('p60')},${at('p60b')}`, out: at('no-film.mp4') })).toBe('the film is not joined: it has no sound. --sound <wav> names it, and --silent asks for a film without sound')
    expect(fs.existsSync(at('no-film.mp4'))).toBe(false)
    const { got } = await run({ join: true, fps: '60', pieces: `${at('p60')},${at('p60b')}`, sound: wavFile(at('near.wav'), 7.2 + 0.005), out: at('film-near.mp4') })
    expect(got.record.sound.seconds).toBeCloseTo(7.205, 3)
    expect(Math.abs(probe(at('film-near.mp4')).seconds - 7.2)).toBeLessThan(0.05)
  }, 120_000)
})

describe('the proof of a joined film (order 531, mend one)', () => {
  const ROWS = [
    'the film is the bytes its record names',
    'it decodes whole',
    "its frame count and rate are the plan's",
    "a key frame stands on every piece's first picture",
    "every take's first frame is the first picture of a piece, on its own place",
    "the film's decoded pictures are its pieces' decoded pictures, each on its place",
    `every picture of every piece was ${FLOOR_DB} dB or more from its source when its machine encoded it`,
    'a source picture is at hand for the first and the last picture of every take and of every piece',
    `the film's decoded pictures on those places are their source pictures, ${FLOOR_DB} dB or more`,
    'at every cut the picture after it is nearer to the first source picture of its take than to the last one before the cut, and the picture before it the other way round',
    "the file carries one sequence set and one picture set, the header's own, and the same at every key frame",
    'its picture track starts with the file, steps evenly in decode time and ends with its last picture on the length of its pictures',
    'its sound track is there, starts with the picture and ends with it',
    'the file names its colours bt709 / bt709 / bt709 / tv (matrix, primaries, transfer, range) in the colour box of its container and in its H.264 sequence header, each read by itself, and on its first decoded picture',
    'the index of the file stands before its pictures',
  ]
  const EXACT = ['-movflags', '+faststart', '-map_metadata', '-1', '-fflags', '+bitexact']
  const failed = (got: Any): string[] => got.rows.filter((x: Any) => !x.ok).map((x: Any) => x.what)

  it('holds for the film of the two folders by the pictures that lie beside its pieces: it decodes whole, its count and rate are the plan\'s, a key frame stands on every piece, and the first and the last picture of every take is its source picture', async () => {
    const { said, got, code } = await run({ proof: true, film: at('film-60.mp4'), pieces: `${at('p60')},${at('p60b')}` })
    expect(got.rows.map((r: Any) => [r.ok, r.what])).toEqual(ROWS.map((what) => [true, what]))
    expect(got.ok).toBe(true)
    expect(code).toBeUndefined()
    expect(got.measured.map((m: Any) => [m.frame, m.picture, m.named])).toEqual([0, 215, 216, 287, 288, 359, 360, 431].map((i) => [i, i, true]))
    expect(got.measured.map((m: Any) => m.of).slice(0, 3)).toEqual(['the first frame of take pull', 'the last picture of take pull', 'the first frame of take low'])
    expect(Math.min(...got.measured.map((m: Any) => m.db))).toBeGreaterThanOrEqual(FLOOR_DB)
    expect(got.rows[5].said).toBe('4 pieces by the hash their records name, 4 of them decoded here as well')
    expect(got.rows[7].said).toBe('8 of 8 places')
    expect(said.at(-1)).toMatch(/^the proof holds for .*film-60\.mp4$/)
    expect(said.at(-2)).toBe('8 decoded pictures were measured against their source pictures, the first frames of 4 of the 4 takes among them')
    const kept = record(at('film-60.mp4.proof'))
    expect(got.rows[9].said).toBe(`3 of the film's 3 cuts by ${CUT_MARGIN_DB} dB or more`)
    expect(got.cuts.map((c: Any) => [c.take, c.frame, c.picture])).toEqual([['low', 216, 216], ['row-wide', 288, 288], ['row-near', 360, 360]])
    for (const c of got.cuts) expect([c.afterDb - c.afterOtherDb > 10, c.beforeDb - c.beforeOtherDb > 10]).toEqual([true, true])
    expect([kept.ok, kept.floorDb, kept.cutMarginDb, kept.rows.length, kept.measured.length, kept.cuts.length]).toEqual([true, FLOOR_DB, CUT_MARGIN_DB, 15, 8, 3])
    expect(got.rows[10].said).toMatch(/^1 and 1 in the header, and the same two at (\d+) of the film's \1 key frames$/)
    expect(got.rows[11].said).toBe('432 pictures from 0.000000 s to 7.200000 s, 7.200000 s as the file names it from 0.000000 s, the last picture at 7.183333 s, decode times 16.666 ms to 16.667 ms apart, where a picture lasts 16.667 ms')
    expect(got.rows[12].said).toMatch(/^one track, aac 48000 Hz 1 ch, 7\.200000 s as the file names it from 0\.000000 s, its \d+ packets from -0\.021333 s to 7\.2\d{5} s$/)
  }, 120_000)

  it('holds by the folders of drawn frames where the pieces are not at hand, and measures a frame that two folders hold once', async () => {
    const { got } = await run({ proof: true, film: at('film-60.mp4'), pieces: at('no-pieces'), frames: `${at('a')},${at('b')}` })
    expect(got.ok).toBe(true)
    expect(got.rows[5].said).toBe('4 pieces by the hash their records name, 0 of them decoded here as well')
    expect(got.measured.map((m: Any) => m.frame)).toEqual([0, 215, 216, 287, 288, 359, 360, 431])
  }, 120_000)

  it('holds for the film at 30 pictures a second, whose takes end on their last even frame', async () => {
    const { got } = await run({ proof: true, film: at('film-30.mp4'), pieces: at('p30') })
    expect(got.ok).toBe(true)
    expect(got.measured.map((m: Any) => [m.frame, m.picture])).toEqual([[0, 0], [214, 107], [216, 108], [286, 143], [288, 144], [358, 179], [360, 180], [430, 215]])
  }, 120_000)

  it('does not hold where no source picture is at hand, and names the places that were not measured', async () => {
    const { said, got, code } = await run({ proof: true, film: at('film-60.mp4') })
    expect(failed(got)).toEqual([ROWS[7], ROWS[8], ROWS[9]])
    expect(got.rows[9].said).toBe('no cut could be measured')
    expect(got.rows[7].said).toBe('for 0 of 8 places, and none for the first frame of take pull (frame 0), the last picture of take pull (frame 215), the first frame of take low (frame 216), the last picture of take low (frame 287), the first frame of take row-wide (frame 288), the last picture of take row-wide (frame 359) and 2 more: the pictures lie beside the pieces, or in a folder of drawn frames named with --frames')
    expect(got.rows[8].said).toBe('no picture could be measured')
    expect(code).toBe(1)
    expect(said.at(-1)).toMatch(/^the proof FAILS for .*film-60\.mp4$/)
    const half = await run({ proof: true, film: at('film-60.mp4'), pieces: at('p60') })
    expect(failed(half.got)).toEqual([ROWS[7], ROWS[9]])
    expect(half.got.rows[7].said).toMatch(/^for 2 of 8 places, and none for the first frame of take low \(frame 216\), /)
  }, 120_000)

  it('fails on a piece whose first frame was swapped for the last frame before the cut, though its record was made to fit: the first frame of its take is not its source picture, and the cut lies a picture late', async () => {
    const dir = copy(at('p60b'), at('p60b-swapped'))
    const file = path.join(dir, 'piece-000216-000287.mp4')
    const files = range(216, 287).map((i) => at('b', frameName(i)))
    files[0] = at('a', frameName(215))
    await encodeFrames({ files, settings: videoSettings({ format: config.formats.preview, fps: 60 }), out: file })
    const r = record(file)
    fs.writeFileSync(`${file}.json`, JSON.stringify({ ...r, sha256: sha256(fs.readFileSync(file)), decodedSha256: sha256(decodedHashes(file).frames.map((f: Any) => f.hash).join('\n')) }))
    await run({ join: true, fps: '60', pieces: `${at('p60')},${dir}`, sound: at('film.wav'), out: at('film-swapped.mp4') })
    const { said, got, code } = await run({ proof: true, film: at('film-swapped.mp4'), pieces: `${at('p60')},${dir}` })
    expect(got.ok).toBe(false)
    expect(code).toBe(1)
    expect(failed(got)).toEqual([ROWS[8], ROWS[9]])
    expect(got.rows[8].said).toMatch(/^under the floor: the first frame of take low, frame 216, \d+(\.\d+)? dB$/)
    expect(got.rows[9].said).toMatch(/^not so at the cut to low at frame 216 \(after it \d+(\.\d+)? dB from its own and \d+(\.\d+)? dB from the other side, before it \d+(\.\d+)? and \d+(\.\d+)?\)$/)
    expect(got.measured.find((m: Any) => m.frame === 216).db).toBeLessThan(FLOOR_DB)
    expect(got.measured.find((m: Any) => m.frame === 287).db).toBeGreaterThanOrEqual(FLOOR_DB)
    expect(said.at(-1)).toMatch(/^the proof FAILS for .*film-swapped\.mp4$/)
    const drawn = await run({ proof: true, film: at('film-swapped.mp4'), pieces: at('no-pieces'), frames: `${at('a')},${at('b')}` })
    expect(failed(drawn.got)).toEqual([ROWS[8], ROWS[9]])
  }, 180_000)

  it('fails on a piece that was put in place of another after its machine measured it', async () => {
    const dir = copy(at('p60b'), at('p60b-put'))
    const file = path.join(dir, 'piece-000216-000287.mp4')
    const files = range(216, 287).map((i) => at('b', frameName(i)))
    files[0] = at('a', frameName(0))
    await encodeFrames({ files, settings: videoSettings({ format: config.formats.preview, fps: 60 }), out: file })
    fs.writeFileSync(`${file}.json`, JSON.stringify({ ...record(file), sha256: sha256(fs.readFileSync(file)) }))
    await run({ join: true, fps: '60', pieces: `${at('p60')},${dir}`, silent: true, out: at('film-put.mp4') })
    const { got } = await run({ proof: true, film: at('film-put.mp4'), pieces: `${at('p60')},${dir}` })
    expect(failed(got)).toEqual([ROWS[5], ROWS[8]])
    expect(got.rows[5].said).toBe('not so for piece-000216-000287.mp4')
    expect(got.rows[9].said).toBe(`2 of the film's 3 cuts by ${CUT_MARGIN_DB} dB or more, and 1 is not told apart by it (low at frame 216)`)
  }, 180_000)

  it('fails on a film that was joined without the mend of order 568 where a piece has a sequence set of its own, and on that line alone', async () => {
    const files = [at('p60', 'piece-000000-000215.mp4'), ...names(at('p60b')).map((n) => at('p60b', n))]
    const other = at('piece-of-another-level.mp4')
    const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', files[1]!, '-map', '0', '-c', 'copy', '-bsf:v', 'h264_metadata=level=5.1', other], { encoding: 'utf8' })
    expect(made.status, made.stderr).toBe(0)
    expect(decodedHashes(other).frames.map((f: Any) => f.hash)).toEqual(decodedHashes(files[1]!).frames.map((f: Any) => f.hash))
    const mended = record(at('film-60.mp4'))
    const film = at('film-not-mended.mp4')
    const plain = at('film-as-it-was-joined.mp4')
    await join({ parts: files.map((file, k) => ({ file: k === 1 ? other : file, frames: mended.pieces[k].frames })), out: plain, container: 'mp4', fps: 60, sound: { file: at('film.wav'), offsetSeconds: 0 } as never })
    const named = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', plain, '-map', '0', '-c', 'copy', '-bsf:v', 'h264_metadata=colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', ...EXACT, film], { encoding: 'utf8' })
    expect(named.status, named.stderr).toBe(0)
    fs.writeFileSync(`${film}.json`, JSON.stringify({ ...mended, sha256: sha256(fs.readFileSync(film)) }))
    const { said, got, code } = await run({ proof: true, film, pieces: `${at('p60')},${at('p60b')}` })
    expect(failed(got)).toEqual([ROWS[10]])
    expect(got.rows[10].said).toMatch(/^2 sequence sets and \d+ picture sets? in the file, 1 and 1 of them in the header, and [1-9]\d* of \d+ key frames carry a set that is not the header's$/)
    expect(said.at(-1)).toMatch(/^the proof FAILS for .*film-not-mended\.mp4$/)
    expect(code).toBe(1)
  }, 120_000)

  it('fails on a film whose join did not name the primaries and the transfer of its colours, and on that line alone', async () => {
    const film = at('film-not-named.mp4')
    const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', at('film-60.mp4'), '-map', '0', '-c', 'copy', '-bsf:v', 'h264_metadata=colour_primaries=2:transfer_characteristics=2:matrix_coefficients=1', '-color_primaries', 'unknown', '-color_trc', 'unknown', ...EXACT, film], { encoding: 'utf8' })
    expect(made.status, made.stderr).toBe(0)
    fs.writeFileSync(`${film}.json`, JSON.stringify({ ...record(at('film-60.mp4')), sha256: sha256(fs.readFileSync(film)) }))
    const { said, got, code } = await run({ proof: true, film, pieces: `${at('p60')},${at('p60b')}` })
    expect(failed(got)).toEqual([ROWS[13]])
    expect(got.rows[13].said).toBe('the file has no colour box, the sequence header names bt709 / unknown / unknown / tv and the first decoded picture bt709 / unknown / unknown / tv')
    expect(said.at(-1)).toMatch(/^the proof FAILS for .*film-not-named\.mp4$/)
    expect(code).toBe(1)
  }, 120_000)

  it('fails on a film whose index stands behind its pictures, and on that line alone', async () => {
    const film = at('film-index-last.mp4')
    const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', at('film-60.mp4'), '-map', '0', '-c', 'copy', ...EXACT.slice(2), film], { encoding: 'utf8' })
    expect(made.status, made.stderr).toBe(0)
    fs.writeFileSync(`${film}.json`, JSON.stringify({ ...record(at('film-60.mp4')), sha256: sha256(fs.readFileSync(film)) }))
    const { said, got, code } = await run({ proof: true, film, pieces: `${at('p60')},${at('p60b')}` })
    expect(failed(got)).toEqual([ROWS[14]])
    expect(got.rows[14].said).toMatch(/^the top boxes of the file are ftyp, .*mdat, moov$/)
    expect(said.at(-1)).toMatch(/^the proof FAILS for .*film-index-last\.mp4$/)
    expect(code).toBe(1)
  }, 120_000)

  it('fails on a film whose bytes were changed after it was joined, and on a plan that is not the film\'s', async () => {
    const film = at('film-touched.mp4')
    fs.copyFileSync(at('film-60.mp4'), film)
    fs.copyFileSync(at('film-60.mp4.json'), `${film}.json`)
    fs.appendFileSync(film, Buffer.from([0]))
    const { got } = await run({ proof: true, film, pieces: `${at('p60')},${at('p60b')}` })
    expect(failed(got)).toEqual([ROWS[0]])
    const otherPlan = at('other-plan.json')
    fs.writeFileSync(otherPlan, JSON.stringify({ ...plan, id: 'test-other', shots: [plan.shots[0]] }))
    const other = await run({ proof: true, plan: otherPlan, film: at('film-60.mp4'), pieces: `${at('p60')},${at('p60b')}` })
    expect(failed(other.got)).toEqual([ROWS[2]])
    expect(await refusal({ proof: true, film: at('nowhere.mp4') })).toMatch(/^there is no film with its record at .*nowhere\.mp4$/)
  }, 120_000)
})

describe('the tracks of a joined film: where the picture and the sound start, how long they last and where they end (order 574, must 3)', () => {
  const PICTURE = 'its picture track starts with the file, steps evenly in decode time and ends with its last picture on the length of its pictures'
  const SOUND = 'its sound track is there, starts with the picture and ends with it'
  const SILENT = 'it holds no sound track, as its record names no sound'
  const EXACT = ['-movflags', '+faststart', '-map_metadata', '-1', '-fflags', '+bitexact']
  const NAMED = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv']
  const failed = (got: Any): string[] => got.rows.filter((x: Any) => !x.ok).map((x: Any) => x.what)
  const said = (got: Any, what: string): string => got.rows.find((x: Any) => x.what === what)?.said ?? 'no such line'
  const ffmpeg = (...args: string[]): void => {
    const made = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' })
    expect(made.status, made.stderr).toBe(0)
  }
  const whole = (): string[] => [at('p60', 'piece-000000-000215.mp4'), ...names(at('p60b')).map((n) => at('p60b', n))]
  const named = (file: string, kind: 'v' | 'a'): string[] => spawnSync('ffprobe', ['-v', 'error', '-select_streams', `${kind}:0`, '-show_entries', 'stream=start_time,duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout.trim().split(',')
  const withRecordOf = (film: string, of: string): string => {
    fs.writeFileSync(`${film}.json`, JSON.stringify({ ...record(of), sha256: sha256(fs.readFileSync(film)) }))
    return film
  }

  beforeAll(async () => {
    await run({ join: true, fps: '60', pieces: `${at('p60')},${at('p60b')}`, sound: at('film.wav'), out: at('film-574.mp4') })
  }, 120_000)

  it('joins a film whose first piece is one picture to its full length, and the proof holds for it', async () => {
    const dir = at('p-tiny')
    await run({ piece: true, fps: '60', frames: at('a'), first: '0', last: '0', out: dir })
    await run({ piece: true, fps: '60', frames: at('a'), first: '1', last: '215', out: dir })
    expect(names(dir)).toEqual(['piece-000000-000000.mp4', 'piece-000001-000215.mp4'])
    const film = at('film-tiny.mp4')
    const { got } = await run({ join: true, fps: '60', pieces: `${dir},${at('p60b')}`, sound: at('film.wav'), out: film })
    expect(got.record.pieces.map((p: Any) => p.frames)).toEqual([1, 215, 72, 72, 72])
    expect(named(film, 'v'), 'the start and the length of the picture track, as the file names them').toEqual(['0.000000', '7.200000'])
    expect(named(film, 'a'), 'the start and the length of the sound track, as the file names them').toEqual(['0.000000', '7.200000'])
    const parts = [...names(dir).map((n) => path.join(dir, n)), ...names(at('p60b')).map((n) => at('p60b', n))]
    expect(decodedHashes(film).frames.map((f: Any) => f.hash)).toEqual(parts.flatMap((f) => decodedHashes(f).frames.map((x: Any) => x.hash)))
    const proof = await run({ proof: true, film, pieces: `${dir},${at('p60b')}` })
    expect(failed(proof.got)).toEqual([])
    expect(said(proof.got, PICTURE)).toBe('432 pictures from 0.000000 s to 7.200000 s, 7.200000 s as the file names it from 0.000000 s, the last picture at 7.183333 s, decode times 16.666 ms to 16.667 ms apart, where a picture lasts 16.667 ms')
  }, 240_000)

  it('fails, on the line of the picture track alone, on that film as the join laid it before: the two pictures behind the one picture a tick apart in decode time, and the picture track two pictures short', async () => {
    const dir = at('p-tiny')
    const parts = [...names(dir).map((n) => path.join(dir, n)), ...names(at('p60b')).map((n) => at('p60b', n))]
    const listed = at('as-it-was.txt')
    fs.writeFileSync(listed, `${parts.map((file) => `file '${file}'\nduration ${(record(file).frames / 60).toFixed(6)}`).join('\n')}\n`)
    const laid = at('film-tiny-laid.mp4')
    ffmpeg('-f', 'concat', '-safe', '0', '-i', listed, '-i', at('film.wav'), '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-af', 'apad=whole_dur=7.200000,atrim=duration=7.200000', '-c:a', 'aac', '-b:a', `${config.export.audioKbps}k`, '-ar', String(rate), ...EXACT, '-f', 'mp4', laid)
    const film = at('film-tiny-as-it-was.mp4')
    ffmpeg('-i', laid, '-map', '0', '-c', 'copy', '-bsf:v', 'h264_redundant_pps,h264_metadata=sample_aspect_ratio=1/1:colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1', ...NAMED, ...EXACT, '-f', 'mp4', film)
    withRecordOf(film, at('film-tiny.mp4'))
    expect(decodedHashes(film).frames.map((f: Any) => f.hash)).toEqual(decodedHashes(at('film-tiny.mp4')).frames.map((f: Any) => f.hash))
    const { got, code } = await run({ proof: true, film, pieces: `${dir},${at('p60b')}` })
    expect(failed(got)).toEqual([PICTURE])
    expect(said(got, PICTURE)).toBe('its picture track lasts 7.166667 s as the file names it, where 432 pictures at 60 a second last 7.200000 s; its decode times step by 0.065 ms at the least and 16.667 ms at the most, where a picture lasts 16.667 ms')
    expect(code).toBe(1)
  }, 240_000)

  it('refuses a sound file whose own sound track starts late or is not there, though the file is as long as the film, and fails on the line of the sound alone on a film that such a sound was laid under', async () => {
    const late = at('late.mov')
    ffmpeg('-f', 'lavfi', '-i', 'color=c=black:s=16x16:r=10:d=7.2', '-itsoffset', '0.978', '-f', 'lavfi', '-i', `sine=frequency=330:sample_rate=${rate}:duration=2`, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'pcm_s16le', late)
    expect(probe(late).seconds).toBeCloseTo(7.2, 3)
    const pieces = `${at('p60')},${at('p60b')}`
    expect(await refusal({ join: true, fps: '60', pieces, sound: late, out: at('no-film.mp4') })).toMatch(/^the film is not joined: the sound track of .*late\.mov starts 0\.9780 s after the start of its file, and the sound of a film starts with its first picture: it would lie that much behind the picture$/)
    expect(await refusal({ join: true, fps: '60', pieces, sound: at('p60', 'piece-000000-000215.mp4'), out: at('no-film.mp4') })).toMatch(/^the film is not joined: .*piece-000000-000215\.mp4 holds no sound track$/)
    expect(fs.existsSync(at('no-film.mp4'))).toBe(false)
    const film = at('film-late.mp4')
    await join({ parts: whole().map((file) => ({ file, frames: record(file).frames })), out: film, container: 'mp4', fps: 60, sound: { file: late, offsetSeconds: 0 } as never, oneSet: true })
    withRecordOf(film, at('film-574.mp4'))
    const { got, code } = await run({ proof: true, film, pieces })
    expect(failed(got)).toEqual([SOUND])
    expect(said(got, SOUND)).toMatch(/^its sound track starts at 0\.9\d{5} s as the file names it and its first packet of sound stands at 0\.9\d{5} s, where the sound starts with the picture at 0; its sound track lasts 7\.2\d{5} s as the file names it, where the picture lasts 7\.200000 s; its last packet of sound ends at 8\.1\d{5} s, where the picture ends at 7\.200000 s; its record names the sound .*film\.wav$/)
    expect(code).toBe(1)
  }, 240_000)

  it('fails, on the line of the sound alone, on a film whose sound was taken out and whose record was given the new checksum, and holds for a silent film, whose record names no sound', async () => {
    const pieces = `${at('p60')},${at('p60b')}`
    const film = at('film-sound-out.mp4')
    ffmpeg('-i', at('film-574.mp4'), '-map', '0:v:0', '-c', 'copy', '-an', ...NAMED, ...EXACT, '-f', 'mp4', film)
    withRecordOf(film, at('film-574.mp4'))
    const { got, code } = await run({ proof: true, film, pieces })
    expect(failed(got)).toEqual([SOUND])
    expect(said(got, SOUND)).toMatch(/^it holds no sound track; its record names the sound .*film\.wav$/)
    expect(code).toBe(1)
    const silent = at('film-silent.mp4')
    await run({ join: true, fps: '60', pieces, silent: true, out: silent })
    const quiet = await run({ proof: true, film: silent, pieces })
    expect(failed(quiet.got)).toEqual([])
    expect(said(quiet.got, SILENT)).toBe('none')
    const loud = at('film-silent-with-sound.mp4')
    fs.copyFileSync(at('film-574.mp4'), loud)
    withRecordOf(loud, silent)
    const other = await run({ proof: true, film: loud, pieces })
    expect(failed(other.got)).toEqual([SILENT])
    expect(said(other.got, SILENT)).toBe('it holds 1 sound track, where the film is silent')
  }, 240_000)
})

describe('a piece that does not fit the others is refused before a film is written (order 574, must 4)', () => {
  it('refuses the join of a film one of whose pieces was encoded again to another level with two reference pictures, names the piece, and leaves no file', async () => {
    const dir = copy(at('p60b'), at('p60b-level'))
    const file = path.join(dir, 'piece-000288-000359.mp4')
    const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', at('p60b', 'piece-000288-000359.mp4'), '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-bf', '2', '-crf', '18', '-level', '4.2', '-refs', '2', file], { encoding: 'utf8' })
    expect(made.status, made.stderr).toBe(0)
    expect(probe(file).frames).toBe(72)
    fs.writeFileSync(`${file}.json`, JSON.stringify({ ...record(file), sha256: sha256(fs.readFileSync(file)) }))
    const said = await refusal({ join: true, fps: '60', pieces: `${at('p60')},${dir}`, sound: at('film.wav'), out: at('no-film.mp4') })
    expect(said).toMatch(/^the join is not written: its parts do not come to one set of parameters\. Joined, the file carries 2 sequence sets and \d picture sets?, 1 and 1 of them in its header, and a player that takes the header's alone shows other pictures\. Sets that are not the header's stand in piece-000288-000359\.mp4\. /)
    expect(fs.readdirSync(root).filter((n) => n.startsWith('no-film'))).toEqual([])
  }, 120_000)
})

describe('the colours of a film, read in its colour box and in its sequence header, each by itself (order 574, must 5)', () => {
  const COLOURS = 'the file names its colours bt709 / bt709 / bt709 / tv (matrix, primaries, transfer, range) in the colour box of its container and in its H.264 sequence header, each read by itself, and on its first decoded picture'
  const NAMED = 'bt709 / bt709 / bt709 / tv'
  const box = Buffer.from('colrnclx', 'latin1')
  const pieces = (): string => `${at('p60')},${at('p60b')}`
  const failed = (got: Any): string[] => got.rows.filter((x: Any) => !x.ok).map((x: Any) => x.what)
  const said = (got: Any): string => got.rows.find((x: Any) => x.what === COLOURS)?.said ?? 'no such line'
  const changed = (name: string, change: (bytes: Buffer, where: number) => void): string => {
    const bytes = fs.readFileSync(at('film-575.mp4'))
    const where = bytes.indexOf(box)
    expect([where > 0, bytes.indexOf(box, where + 1)]).toEqual([true, -1])
    change(bytes, where)
    fs.writeFileSync(at(name), bytes)
    fs.writeFileSync(`${at(name)}.json`, JSON.stringify({ ...record(at('film-575.mp4')), sha256: sha256(bytes) }))
    return at(name)
  }

  beforeAll(async () => {
    await run({ join: true, fps: '60', pieces: pieces(), sound: at('film.wav'), out: at('film-575.mp4') })
  }, 120_000)

  it('holds for the film as it was joined, and names the three places it read', async () => {
    const { got } = await run({ proof: true, film: at('film-575.mp4'), pieces: pieces() })
    expect(failed(got)).toEqual([])
    expect(said(got)).toBe('the colour box, the sequence header and the first decoded picture name them so')
  }, 120_000)

  it('fails, on the line of the colours alone, on a film whose colour box is gone, though its sequence header and a decoder still name the colours', async () => {
    const film = changed('film-no-box.mp4', (bytes, where) => void bytes.write('free', where, 'latin1'))
    const { got, code } = await run({ proof: true, film, pieces: pieces() })
    expect(failed(got)).toEqual([COLOURS])
    expect(said(got)).toBe(`the file has no colour box, the sequence header names ${NAMED} and the first decoded picture ${NAMED}`)
    expect(code).toBe(1)
  }, 120_000)

  it('fails, on the line of the colours alone, on a film whose colour box names other primaries, though its sequence header and a decoder still name the colours', async () => {
    const film = changed('film-other-box.mp4', (bytes, where) => void bytes.writeUInt16BE(6, where + 8))
    const { got, code } = await run({ proof: true, film, pieces: pieces() })
    expect(failed(got)).toEqual([COLOURS])
    expect(said(got)).toBe(`the colour box names bt709 / smpte170m / bt709 / tv, the sequence header names ${NAMED} and the first decoded picture ${NAMED}`)
    expect(code).toBe(1)
  }, 120_000)
})

describe('a film of one take with no opening before it has no cut, and the proof asks none of it (order 574, a should of the tools review)', () => {
  const CUTS = 'at every cut the picture after it is nearer to the first source picture of its take than to the last one before the cut, and the picture before it the other way round'
  const one: Plan = { id: 'test-one-take', shots: [{ id: 'open', kind: 'hold', season: 'winter', bars: 2, takes: [{ id: 'pull', beats: 8, shows: 'the pull back from the macro camera', from: 'macro', to: 'hero', ease: 'pull' }] }] }
  const mine = (...parts: string[]): string => at('one-take', ...parts)
  const failed = (got: Any): string[] => got.rows.filter((x: Any) => !x.ok).map((x: Any) => x.what)
  const said = (got: Any): string => got.rows.find((x: Any) => x.what === CUTS)?.said ?? 'no such line'
  let cut: Any = {}

  beforeAll(async () => {
    fs.mkdirSync(mine(), { recursive: true })
    fs.writeFileSync(mine('plan.json'), JSON.stringify(one))
    cut = await planCut(one)
    await machine(mine('frames'), range(0, cut.frameCount - 1), { plan: one.id, planSha256: readPlan(mine('plan.json')).sha, fps: cut.fps, frameCount: cut.frameCount, list: cut })
    wavFile(mine('film.wav'), cut.frameCount / cut.fps)
    await run({ plan: mine('plan.json'), piece: true, fps: '60', frames: mine('frames'), first: '0', last: String(cut.frameCount - 1), out: mine('pieces') })
    await run({ plan: mine('plan.json'), join: true, fps: '60', pieces: mine('pieces'), sound: mine('film.wav'), out: mine('film.mp4') })
  }, 120_000)

  it('holds on every line for such a film, and the line of the cuts says that it has none', async () => {
    const { got, code } = await run({ plan: mine('plan.json'), proof: true, film: mine('film.mp4'), pieces: mine('pieces') })
    expect([cut.takes.length, record(mine('film.mp4')).takes.length, record(mine('film.mp4')).withOpening, names(mine('pieces')).length]).toEqual([1, 1, false, 1])
    expect(failed(got)).toEqual([])
    expect(said(got)).toBe('the film is one take with no opening before it, so it has no cut and none is asked of it')
    expect(got.cuts).toEqual([])
    expect(got.ok).toBe(true)
    expect(code).toBeUndefined()
  }, 120_000)

  it('still fails on the lines of the source pictures where none is at hand, and on those alone', async () => {
    const { got, code } = await run({ plan: mine('plan.json'), proof: true, film: mine('film.mp4') })
    expect(failed(got)).toEqual(['a source picture is at hand for the first and the last picture of every take and of every piece', `the film's decoded pictures on those places are their source pictures, ${FLOOR_DB} dB or more`])
    expect(code).toBe(1)
  }, 120_000)
})
