import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { config } from '../src/config'
import { buildCut, cutList, type Plan } from '../src/film/cut'
import { cameraKeys, cutProblems, loopCamera, takeCameras } from '../src/film/moves'
import { planProblems } from '../src/film/shots'
import { cutDifference, drawnAnimatic, gatherFrames, headOf, joinDrawn, joinedFile, planCut, platesIn, readPlan, standsInFor, stripWords, wantedFrames } from '../tools/lib/drawn.mjs'
import { compositorHash } from '../tools/lib/globes-hash.mjs'
import { engineHash } from '../tools/lib/hashes.mjs'

type Any = Record<string, any>
const W = config.formats.preview.width
const H = config.formats.preview.height
const fps = config.film.fps
const per = fps / config.film.previewFps
const rate = config.audio.sampleRate
const sha256 = (data: Buffer | string): string => crypto.createHash('sha256').update(data).digest('hex')
const frameName = (i: number): string => `frame-${String(i).padStart(6, '0')}.png`

const plan: Plan = {
  id: 'test-join',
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
const cut = buildCut(null, fps, plan)
const list = cutList(cut, cameraKeys(cut), loopCamera(), takeCameras(cut)) as Any
const ENGINE = 'aaaaaaaaaaaaaaaa'
const DREW = { renderer: 'a renderer of this test', browser: 'A Browser 1.2', assets: 'cccccccccccccccc' }
const PALETTE = [
  [210, 60, 60],
  [60, 200, 70],
  [60, 80, 210],
  [210, 190, 60],
  [200, 70, 200],
  [60, 200, 200],
]
const colourOf = (i: number): number[] => PALETTE[Math.floor(i / 12) % PALETTE.length]!
const PLATES: Record<number, number[]> = { 288: [230, 230, 230], 324: [30, 30, 30], 360: [230, 120, 30] }

let root = ''
let planFile = ''
let sha = ''
const at = (...parts: string[]): string => path.join(root, ...parts)
const picture = (rgb: number[], w = W, h = H): Promise<Buffer> => sharp({ create: { width: w, height: h, channels: 3, background: { r: rgb[0]!, g: rgb[1]!, b: rgb[2]! } } }).png().toBuffer()

async function machine(dir: string, frames: number[], change: Any = {}, tint = 0): Promise<Any> {
  fs.mkdirSync(dir, { recursive: true })
  const record: Any = { plan: plan.id, planSha256: sha, engineHash: ENGINE, tier: 'draft', format: 'preview', fps: list.fps, frameCount: list.frameCount, ...DREW, list, ...change, frames: {} }
  for (const i of frames) {
    const bytes = await picture(colourOf(i).map((v) => v + tint))
    fs.writeFileSync(path.join(dir, frameName(i)), bytes)
    const several = list.shots.some((t: Any) => t.kind === 'globes' && i >= t.first && i <= t.last)
    record.frames[i] = { sha256: sha256(bytes), seconds: 1, camera: [0, 0, 0, 0, 0, 0, 16], shot: 'open', season: 'winter', ...(several ? { compositor: compositorHash() } : {}) }
  }
  fs.writeFileSync(path.join(dir, 'frames.json'), `${JSON.stringify(record, null, 2)}\n`)
  return record
}

async function platesFolder(dir: string, files: Record<string, number[]>, w = W, h = H): Promise<string> {
  fs.mkdirSync(dir, { recursive: true })
  for (const [file, rgb] of Object.entries(files)) fs.writeFileSync(path.join(dir, file), file.endsWith('.png') ? await picture(rgb, w, h) : await sharp(await picture(rgb, w, h)).jpeg({ quality: 95 }).toBuffer())
  return dir
}

function wavFile(file: string, seconds: number, toneFrom: number): string {
  const n = Math.round(seconds * rate)
  const data = Buffer.alloc(n * 2)
  for (let i = Math.round(toneFrom * rate); i < n; i++) data.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * (i - toneFrom * rate)) / rate)), i * 2)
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

function colourIn(file: string, n: number, part: 'middle' | 'strip'): number[] {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-an', '-vf', `select=eq(n\\,${n}),scale=in_range=tv:out_range=full:in_color_matrix=bt709,format=rgb24`, '-frames:v', '1', '-f', 'rawvideo', 'pipe:1'], { maxBuffer: W * H * 3 + 4096 })
  expect(r.status, String(r.stderr)).toBe(0)
  expect(r.stdout.length).toBe(W * H * 3)
  const [x0, x1, y0, y1] = part === 'middle' ? [W * 0.4, W * 0.6, H * 0.4, H * 0.6].map(Math.round) : [Math.round(W * 0.3), Math.round(W * 0.38), H - 18, H - 6]
  const sum = [0, 0, 0]
  let count = 0
  for (let y = y0!; y < y1!; y++) {
    for (let x = x0!; x < x1!; x++) {
      for (let c = 0; c < 3; c++) sum[c]! += r.stdout[(y * W + x) * 3 + c]!
      count++
    }
  }
  return sum.map((v) => v / count)
}
const far = (a: number[], b: number[]): number => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)))
function toneIn(file: string): { seconds: number; first: number; last: number; loudestAfter: (t: number) => number } {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-c:a', 'pcm_s16le', '-f', 's16le', 'pipe:1'], { maxBuffer: 64 * 1024 * 1024 })
  expect(r.status, String(r.stderr)).toBe(0)
  const n = r.stdout.length >> 1
  const loud = (i: number): number => Math.abs(r.stdout.readInt16LE(i * 2))
  let first = -1
  let last = -1
  for (let i = 0; i < n; i++) {
    if (loud(i) <= 1000) continue
    if (first < 0) first = i
    last = i
  }
  const loudestAfter = (t: number): number => {
    let most = 0
    for (let i = Math.round(t * rate); i < n; i++) most = Math.max(most, loud(i))
    return most
  }
  return { seconds: n / rate, first: first / rate, last: last / rate, loudestAfter }
}
const pictureMd5 = (file: string): string => {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-map', '0:v:0', '-c', 'copy', '-f', 'md5', 'pipe:1'], { encoding: 'utf8' })
  expect(r.status, r.stderr).toBe(0)
  return r.stdout.trim()
}
const streamsOf = (file: string): Any[] => JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,sample_rate,duration,nb_frames:format=duration', '-of', 'json', file], { encoding: 'utf8' }).stdout).streams
const quiet = (): { say: (line: string) => void; said: string[] } => {
  const said: string[] = []
  return { say: (line) => void said.push(line), said }
}
const every12 = (first: number, last: number): number[] => Array.from({ length: (last - first) / 12 + 1 }, (_, k) => first + k * 12)
const A = every12(0, 132)
const B = [...every12(144, 276), 215, 287, 132]
const ALL = [...A, ...B.filter((i) => i !== 132)].sort((x, y) => x - y)
const TOLERANCE = 30

beforeAll(async () => {
  const absent = ['ffmpeg', 'ffprobe'].filter((bin) => spawnSync(bin, ['-version'], { stdio: 'ignore' }).error)
  if (absent.length) throw new Error(`tests/drawn-join.test.ts needs ffmpeg and ffprobe on the path: ${absent.join(' and ')} ${absent.length === 1 ? 'was' : 'were'} not found`)
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'drawn-join-'))
  planFile = at('plan.json')
  fs.writeFileSync(planFile, `${JSON.stringify(plan, null, 2)}\n`)
  sha = readPlan(planFile).sha
  await machine(at('a'), A)
  await machine(at('b'), B)
  fs.writeFileSync(at('b', 'notes.txt'), 'a file that is not a frame\n')
  fs.writeFileSync(at('b', frameName(999)), await picture([1, 2, 3]))
  await machine(at('c'), [0], {}, 1)
  const again = await machine(at('c2'), [36])
  const c = JSON.parse(fs.readFileSync(at('c', 'frames.json'), 'utf8'))
  c.frames[36] = again.frames[36]
  fs.copyFileSync(at('c2', frameName(36)), at('c', frameName(36)))
  fs.writeFileSync(at('c', 'frames.json'), `${JSON.stringify(c, null, 2)}\n`)
  await machine(at('all'), ALL)
  await platesFolder(at('plates'), { [frameName(288)]: PLATES[288]!, '324.png': PLATES[324]!, 'frame-000360.jpg': PLATES[360]!, 'readme.txt': [0, 0, 0] })
  wavFile(at('long.wav'), 9, 1)
  wavFile(at('short.wav'), 2, 1)
})

afterAll(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true })
})

describe('a plan drawn on several machines: the test plan', () => {
  it('is a valid plan of two bars on the one globe and one bar of several globes', () => {
    const rules = { seasons: config.seasons, cameras: Object.keys(config.cameras), beatsPerBar: config.film.beatsPerBar, globeMm: Math.max(config.globe.sphereDiameterMm, config.globe.baseDiameterMm) }
    expect(planProblems(plan, rules)).toEqual([])
    expect(cutProblems(cut)).toEqual([])
    expect(list.takes.map((t: Any) => [t.id, t.kind, t.first, t.last])).toEqual([
      ['pull', 'take', 0, 215],
      ['low', 'take', 216, 287],
      ['row-wide', 'globes', 288, 359],
      ['row-near', 'globes', 360, 431],
    ])
    expect(list.frameCount).toBe(432)
  })
})

describe('gather: the folders of several machines into one (order 458, 3a)', () => {
  it('takes the frames of three machines, counts a frame that is there twice with the same bytes, names one that is there twice with other bytes, and keeps the first', () => {
    const into = at('three', 'into')
    const { say, said } = quiet()
    const got = gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('a'), at('b'), at('c')], dir: into, say })
    expect(Object.keys(got.record.frames).map(Number)).toEqual(ALL)
    expect(fs.readdirSync(into).sort()).toEqual([...ALL.map(frameName), 'frames.json', 'twice.json'].sort())
    for (const i of ALL) expect(sha256(fs.readFileSync(path.join(into, frameName(i)))), `frame ${i}`).toBe(got.record.frames[i].sha256)
    expect(got.record.gathered.from.map((s: Any) => [path.basename(s.dir), s.listed, s.taken, s.sameBytesTwice, s.otherBytesTwice])).toEqual([
      ['a', 12, 12, 0, 0],
      ['b', 15, 14, 1, 0],
      ['c', 2, 0, 1, 1],
    ])
    const first = sha256(fs.readFileSync(at('a', frameName(0))))
    const other = sha256(fs.readFileSync(at('c', frameName(0))))
    expect(other).not.toBe(first)
    expect(got.twice).toEqual([{ frame: 0, kept: { from: at('a'), sha256: first }, other: [{ from: at('c'), sha256: other }] }])
    expect(got.record.gathered.twice).toEqual(got.twice)
    expect(sha256(fs.readFileSync(path.join(into, frameName(0))))).toBe(first)
    expect(said.join('\n')).toContain(`frame 0 is there twice with other bytes: kept ${first.slice(0, 16)} of ${at('a')}, left ${other.slice(0, 16)} of ${at('c')}`)
    expect(said.at(-1)).toBe(`gathered 26 frames, 0 to 287, of the 432 of the plan test-join into ${into}`)
    expect(got.refused).toEqual([])
    expect(got.faults).toBe(true)
  })

  it("leaves a folder that can be drawn into further and joined: its head is a machine's own, with what was gathered beside it", () => {
    const { record } = gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('a'), at('b'), at('c')], dir: at('head', 'into'), say: () => {} })
    expect(JSON.parse(fs.readFileSync(at('head', 'into', 'frames.json'), 'utf8'))).toEqual(JSON.parse(JSON.stringify(record)))
    const one = JSON.parse(fs.readFileSync(at('a', 'frames.json'), 'utf8'))
    expect(JSON.stringify(headOf(record))).toBe(JSON.stringify(headOf(one)))
    expect(JSON.stringify(headOf(one))).toBe(JSON.stringify({ ...one, list: undefined, frames: undefined }))
    expect(Object.keys(record)).toEqual([...Object.keys(headOf(one)), 'list', 'frames', 'gathered'])
    expect(record.list).toEqual(one.list)
  })

  it('refuses by name a folder of another engine, plan, tier or format and one without a record, and gathers the others', async () => {
    await machine(at('engine'), [1], { engineHash: 'bbbbbbbbbbbbbbbb' })
    await machine(at('plan'), [2], { planSha256: 'c'.repeat(64) })
    await machine(at('tier'), [3], { tier: 'review' })
    await machine(at('format'), [4], { format: 'hd' })
    await machine(at('both'), [5], { engineHash: 'bbbbbbbbbbbbbbbb', tier: 'review' })
    fs.mkdirSync(at('bare'), { recursive: true })
    fs.writeFileSync(at('bare', frameName(6)), await picture([9, 9, 9]))
    await machine(at('cut'), [7], { list: { ...list, frameCount: 300 } })
    const { say, said } = quiet()
    const got = gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: ENGINE, from: ['engine', 'plan', 'tier', 'a', 'format', 'both', 'bare', 'cut'].map((d) => at(d)), dir: at('some'), say })
    expect(got.refused.map((r: Any) => [path.basename(r.dir), r.why])).toEqual([
      ['engine', 'it is of another engine (bbbbbbbbbbbbbbbb, where aaaaaaaaaaaaaaaa is asked)'],
      ['plan', `it is of another plan (test-join cccccccccccccccc, where test-join ${sha.slice(0, 16)} is asked)`],
      ['tier', 'it is of another tier (review, where draft is asked)'],
      ['format', 'it is of another format (hd, where preview is asked)'],
      ['both', 'it is of another engine (bbbbbbbbbbbbbbbb, where aaaaaaaaaaaaaaaa is asked) and another tier (review, where draft is asked)'],
      ['bare', 'it holds no frames.json, the record of its frames'],
      ['cut', "its cut list is not the plan's own: frameCount is 300 in the record and 432 in the plan's cut"],
    ])
    expect(said).toContain(`refused ${at('tier')}: it is of another tier (review, where draft is asked). None of its frames is taken.`)
    expect(Object.keys(got.record.frames).map(Number)).toEqual(A)
    expect(fs.readdirSync(at('some')).sort()).toEqual([...A.map(frameName), 'frames.json'].sort())
    expect(got.record.gathered.refused).toEqual(got.refused)
    expect(got.faults).toBe(true)
  })

  it('asks for the engine of this checkout where none is named', async () => {
    await machine(at('here'), [8], { engineHash: engineHash() })
    const { say } = quiet()
    const got = gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', from: [at('here'), at('a')], dir: at('mine'), say })
    expect(Object.keys(got.record.frames).map(Number)).toEqual([8])
    expect(got.refused.map((r: Any) => r.why)).toEqual([`it is of another engine (${ENGINE}, where ${engineHash()} is asked)`])
  })

  it('leaves out a frame whose bytes are not the ones its record names and one that was not sent, and says so', async () => {
    await machine(at('hurt'), [10, 20, 30])
    fs.writeFileSync(at('hurt', frameName(10)), await picture([5, 5, 5]))
    fs.rmSync(at('hurt', frameName(20)))
    const { say, said } = quiet()
    const got = gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('hurt')], dir: at('healed'), say })
    expect(Object.keys(got.record.frames).map(Number)).toEqual([30])
    expect(got.record.gathered.from[0].otherBytesThanRecorded).toEqual([10])
    expect(got.record.gathered.from[0].notInTheFolder).toEqual(['20'])
    expect(said[0]).toBe(`${at('hurt')}: 3 frames in its record, 1 taken, 1 named in its record and not in the folder, 1 whose bytes are not the ones its record names, left out`)
    expect(said.join('\n')).toContain('not there yet, the first frame of the takes pull (frame 0), low (frame 216)')
    expect(got.faults).toBe(true)
  })

  it('gathers again into the same folder, where what is there stays, and not into a folder of another engine', async () => {
    const into = at('again', 'into')
    const { say } = quiet()
    gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('a'), at('b'), at('c')], dir: into, say })
    await machine(at('again', 'd'), [6, 0], {}, 2)
    const got = gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('again', 'd'), into], dir: into, say })
    expect(Object.keys(got.record.frames).map(Number)).toEqual([...ALL, 6].sort((x, y) => x - y))
    expect(got.record.gathered.from.map((s: Any) => [path.basename(s.dir), s.taken, s.otherBytesTwice])).toEqual([
      ['into', 26, 0],
      ['d', 1, 1],
    ])
    expect(got.record.gathered.twice.map((t: Any) => [t.frame, path.basename(t.kept.from), t.other.map((o: Any) => path.basename(o.from))])).toEqual([[0, 'a', ['c', 'd']]])
    expect(sha256(fs.readFileSync(path.join(into, frameName(0))))).toBe(sha256(fs.readFileSync(at('a', frameName(0)))))
    expect(() => gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: 'bbbbbbbbbbbbbbbb', from: [at('a')], dir: into, say })).toThrow(/the folder to gather into, cannot be gathered into: it is of another engine \(aaaaaaaaaaaaaaaa, where bbbbbbbbbbbbbbbb is asked\)/)
  })

  it('is one command: --gather with the folders one after another or with commas, and --engine', async () => {
    const code = process.exitCode
    try {
      process.exitCode = 0
      const got = (await drawnAnimatic({ plan: planFile, gather: at('a'), _: [`${at('b')},${at('c')}`], frames: at('by-command'), engine: ENGINE }, () => {})) as Any
      expect(Object.keys(got.record.frames).length).toBe(26)
      expect(got.twice.map((t: Any) => t.frame)).toEqual([0])
      expect(process.exitCode, 'a frame that two folders hold with other bytes is a fault').toBe(1)
    } finally {
      process.exitCode = code
    }
    expect(fs.existsSync(at('by-command', 'frames.json'))).toBe(true)
    await expect(drawnAnimatic({ plan: planFile, gather: true, frames: at('nowhere') }, () => {})).rejects.toThrow(/--gather needs the folders of the machines/)
    await expect(drawnAnimatic({ plan: planFile, join: 'yes', frames: at('all') }, () => {})).rejects.toThrow(/--join stands alone, to join what is drawn, or is --join no/)
    await expect(drawnAnimatic({ plan: planFile, join: true, step: 12, strip: 'off', frames: at('all') }, () => {})).rejects.toThrow(/--strip is yes or no: off/)
  })
})

describe('the record names what drew it, and the gather holds it equal (order 466 should 1, with order 461 point 5-1)', () => {
  const gather = (dir: string, from: string[], say: (line: string) => void): Any => gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: ENGINE, from: from.map((d) => at(dir, d)), dir: at(dir, 'into'), say })

  it('refuses by name a folder of another renderer, browser or set of assets, with the reason, and the gathered record names the three', async () => {
    await machine(at('s1', 'one'), [0, 12])
    await machine(at('s1', 'renderer'), [24], { renderer: 'another renderer' })
    await machine(at('s1', 'browser'), [36], { browser: 'A Browser 9.9' })
    await machine(at('s1', 'assets'), [48], { assets: 'dddddddddddddddd' })
    const { say, said } = quiet()
    const got = gather('s1', ['one', 'renderer', 'browser', 'assets'], say)
    expect(got.refused).toEqual([
      { dir: at('s1', 'renderer'), why: 'it is of another renderer (another renderer, where a renderer of this test is asked)' },
      { dir: at('s1', 'browser'), why: 'it is of another browser (A Browser 9.9, where A Browser 1.2 is asked)' },
      { dir: at('s1', 'assets'), why: 'it is of another set of assets (dddddddddddddddd, where cccccccccccccccc is asked)' },
    ])
    expect(Object.keys(got.record.frames).map(Number)).toEqual([0, 12])
    expect([got.record.renderer, got.record.browser, got.record.assets]).toEqual([DREW.renderer, DREW.browser, DREW.assets])
    expect(got.faults).toBe(true)
    expect(said).toContain(`refused ${at('s1', 'renderer')}: it is of another renderer (another renderer, where a renderer of this test is asked). None of its frames is taken.`)
    expect(gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('s1', 'one')], dir: at('s1', 'renderer'), say: () => {} }).refused.map((r: Any) => r.why), 'the folder gathered into is the first').toEqual(['it is of another renderer (a renderer of this test, where another renderer is asked)'])
  })

  it('takes a folder whose record names none of the three, as an earlier tool wrote it, and says so in one line', async () => {
    await machine(at('s1-old', 'old'), [0], { renderer: undefined, browser: undefined, assets: undefined })
    await machine(at('s1-old', 'new'), [12])
    const { say, said } = quiet()
    const got = gather('s1-old', ['old', 'new'], say)
    expect(got.refused).toEqual([])
    expect(said).toContain(`${at('s1-old', 'old')}: its record names no renderer, browser, assets, as an earlier tool wrote it, so those are not held against the other folders`)
    expect(Object.keys(got.record.frames).map(Number)).toEqual([0, 12])
    expect([got.record.renderer, got.record.browser, got.record.assets]).toEqual([DREW.renderer, DREW.browser, DREW.assets])
    expect(got.faults).toBe(false)
  })

  it('counts the frames that two folders hold with other bytes as a fault, names every one of them in twice.json and not only the first 20, and keeps the picture of the folder given first', async () => {
    const frames = every12(0, 276)
    const first = await machine(at('s1-twice', 'first'), frames)
    const second = await machine(at('s1-twice', 'second'), frames, {}, 3)
    const { say, said } = quiet()
    const got = gather('s1-twice', ['first', 'second'], say)
    expect([got.faults, got.faultWords]).toEqual([true, ['found 24 frames that two folders hold with other bytes']])
    const file = JSON.parse(fs.readFileSync(at('s1-twice', 'into', 'twice.json'), 'utf8'))
    expect([file.plan, file.count, file.frames.map((t: Any) => t.frame)]).toEqual(['test-join', 24, frames])
    expect(file.frames[23]).toEqual({ frame: 276, kept: { from: at('s1-twice', 'first'), sha256: first.frames[276].sha256 }, other: [{ from: at('s1-twice', 'second'), sha256: second.frames[276].sha256 }] })
    expect(said.filter((line) => / is there twice with other bytes: kept /.test(line)).length).toBe(20)
    expect(said).toContain(`24 frames are there twice with other bytes, which is a fault: all 24 are named in ${at('s1-twice', 'into', 'twice.json')}, and the picture of the folder given first is kept`)
    for (const i of frames) expect(sha256(fs.readFileSync(at('s1-twice', 'into', frameName(i)))), `frame ${i}`).toBe(first.frames[i].sha256)
    const code = process.exitCode
    try {
      process.exitCode = 0
      await drawnAnimatic({ plan: planFile, gather: at('s1-twice', 'first'), _: [at('s1-twice', 'second')], frames: at('s1-twice', 'by-command'), engine: ENGINE }, () => {})
      expect(process.exitCode).toBe(1)
    } finally {
      process.exitCode = code
    }
    const again = gather('s1-twice', ['first'], () => {})
    expect([again.faults, again.twice.length, fs.existsSync(at('s1-twice', 'into', 'twice.json'))], 'a later gather that finds none is no fault, and the file stays').toEqual([false, 24, true])
  })
})

describe("the cut list is the plan's own: the gather and the join hold every record against the cut of the plan they are given (order 466, a)", () => {
  const clone = (v: Any): Any => JSON.parse(JSON.stringify(v))
  const other = (): Any => ({ ...clone(list), frameCount: 434 })
  const why = "its cut list is not the plan's own: frameCount is 434 in the record and 432 in the plan's cut"

  it("works the cut out of the plan without a page: it is the list the film's own code gives, and for today's film the bytes of cut/CUTLIST.json", async () => {
    expect(JSON.stringify(await planCut(plan))).toBe(JSON.stringify(list))
    expect(`${JSON.stringify(await planCut(null), null, 2)}\n`).toBe(fs.readFileSync(path.resolve(__dirname, '..', 'cut', 'CUTLIST.json'), 'utf8'))
    await expect(planCut({ ...plan, shots: [] })).rejects.toThrow(/the plan is not valid/)
  })

  it('names the first place where a record holds another cut, and takes two numbers that differ in their last digits as one number', () => {
    expect(cutDifference(clone(list), list)).toBe(null)
    expect(cutDifference(other(), list)).toBe("frameCount is 434 in the record and 432 in the plan's cut")
    const moved = clone(list)
    moved.takes[1].first = 218
    expect(cutDifference(moved, list)).toBe("takes[1].first is 218 in the record and 216 in the plan's cut")
    const fewer = clone(list)
    fewer.takes.pop()
    expect(cutDifference(fewer, list)).toBe("takes holds 3 in the record and 4 in the plan's cut")
    const named = clone(list)
    named.takes[0].id = 'push'
    expect(cutDifference(named, list)).toBe('takes[0].id is "push" in the record and "pull" in the plan\'s cut')
    expect(cutDifference(undefined, list)).toMatch(/^the list is null in the record and /)
    expect(list.seconds).toBe(7.2)
    expect(cutDifference({ ...clone(list), seconds: 7.2 + 1e-12 }, list)).toBe(null)
    expect(cutDifference({ ...clone(list), seconds: 7.2001 }, list)).toBe("seconds is 7.2001 in the record and 7.2 in the plan's cut")
    expect(cutDifference({ ...clone(list), fps: fps + 1 }, list)).toBe(`fps is ${fps + 1} in the record and ${fps} in the plan's cut`)
  })

  it('takes two numbers for one only where neither is whole: a frame, a count or a rate with digits after it is another number, on either side (order 476, should 3)', () => {
    expect([Number.isInteger(fps), Number.isInteger(list.takes[1].first), Number.isInteger(list.seconds)]).toEqual([true, true, false])
    expect(cutDifference({ ...clone(list), fps: fps + 1e-9 }, list)).toBe(`fps is ${fps + 1e-9} in the record and ${fps} in the plan's cut`)
    expect(cutDifference(list, { ...clone(list), fps: fps - 1e-9 })).toBe(`fps is ${fps} in the record and ${fps - 1e-9} in the plan's cut`)
    const moved = clone(list)
    moved.takes[1].first = 216 + 1e-7
    expect(cutDifference(moved, list)).toBe(`takes[1].first is ${216 + 1e-7} in the record and 216 in the plan's cut`)
    expect(cutDifference(list, moved)).toBe(`takes[1].first is 216 in the record and ${216 + 1e-7} in the plan's cut`)
    expect(cutDifference({ ...clone(list), seconds: 7.2 + 9e-7 }, list)).toBe(null)
    expect(cutDifference(list, { ...clone(list), seconds: 7.2 - 9e-7 })).toBe(null)
    expect(cutDifference({ ...clone(list), seconds: 7.2 + 2e-6 }, list)).toBe(`seconds is ${7.2 + 2e-6} in the record and 7.2 in the plan's cut`)
    expect(cutDifference({ ...clone(list), seconds: 7 }, { ...clone(list), seconds: 7 + 1e-9 })).toBe(`seconds is 7 in the record and ${7 + 1e-9} in the plan's cut`)
    expect(cutDifference({ ...clone(list), seconds: 7 + 1e-9 }, { ...clone(list), seconds: 7 })).toBe(`seconds is ${7 + 1e-9} in the record and 7 in the plan's cut`)
  })

  it('refuses a folder of another cut by name with the reason where it is given first, and takes the folder of the plan that comes after it', async () => {
    await machine(at('a-first', 'wrong'), [0, 12], { list: other() })
    await machine(at('a-first', 'right'), [0, 24])
    const { say, said } = quiet()
    const got = gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('a-first', 'wrong'), at('a-first', 'right')], dir: at('a-first', 'into'), say })
    expect(got.refused).toEqual([{ dir: at('a-first', 'wrong'), why }])
    expect(said).toContain(`refused ${at('a-first', 'wrong')}: ${why}. None of its frames is taken.`)
    expect(Object.keys(got.record.frames).map(Number)).toEqual([0, 24])
    expect(got.record.gathered.from.map((s: Any) => [path.basename(s.dir), s.taken])).toEqual([['right', 2]])
    expect(JSON.stringify(got.record.list)).toBe(JSON.stringify(list))
    expect(got.record.frameCount).toBe(432)
    expect(got.faults).toBe(true)
  })

  it('refuses it where it is the only folder, and writes nothing', async () => {
    await machine(at('a-only', 'wrong'), [0, 12], { list: other() })
    expect(() => gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('a-only', 'wrong')], dir: at('a-only', 'into'), say: () => {} })).toThrow(`no folder could be gathered: ${at('a-only', 'wrong')}, ${why}`)
    expect(fs.existsSync(at('a-only', 'into'))).toBe(false)
  })

  it('refuses it where it is the folder gathered into, and brings nothing into it', async () => {
    await machine(at('a-into', 'wrong'), [0, 12], { list: other() })
    await machine(at('a-into', 'right'), [24])
    expect(() => gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('a-into', 'right')], dir: at('a-into', 'wrong'), say: () => {} })).toThrow(`${at('a-into', 'wrong')}, the folder to gather into, cannot be gathered into: ${why}. Remove it, or name another folder with --frames.`)
    expect(fs.existsSync(at('a-into', 'wrong', frameName(24)))).toBe(false)
    expect(Object.keys(JSON.parse(fs.readFileSync(at('a-into', 'wrong', 'frames.json'), 'utf8')).frames)).toEqual(['0', '12'])
  })

  it('does not join it: the film of 217 frames that its list asks for is not written, by the join or by the command, which works the cut out of the plan itself', async () => {
    await machine(at('a-join', 'wrong'), ALL, { list: other() })
    const plates = await platesFolder(at('a-join', 'plates'), { '288.png': PLATES[288]!, '360.png': PLATES[360]! })
    const words = `${at('a-join', 'wrong')}, the folder to join, is not joined: ${why}.`
    await expect(joinDrawn({ list, step: 12, dir: at('a-join', 'wrong'), out: at('a-join', 'film.mp4'), plates, say: () => {} })).rejects.toThrow(words)
    await expect(drawnAnimatic({ plan: planFile, join: true, step: 12, engine: ENGINE, frames: at('a-join', 'wrong'), plates, out: at('a-join', 'film.mp4') }, () => {})).rejects.toThrow(words)
    expect(fs.readdirSync(at('a-join')).sort()).toEqual(['plates', 'wrong'])
  }, 120_000)
})

describe('a whole film has every picture that was asked for (order 466, b)', () => {
  const repo = path.resolve(__dirname, '..')
  const made = (dir: string): string[] => fs.readdirSync(dir).filter((f) => f !== 'frames' && f !== 'plates').sort()
  const refusal = async (run: Promise<unknown>): Promise<string> => run.then(() => 'it joined', (err: Error) => err.message)
  const head = (n: number, of: number, step: number): string => `is short of ${n} of the ${of} pictures that a film of this plan at a step of ${step} frames is made of: the frames from 0 on in steps of ${step}, the first and the last frame of every take, and a plate for the first frame of every take that is shown from plates.`

  it('works out what a film at a step is made of: the frames of the step from 0 on, the first and the last frame of every take', () => {
    expect(wantedFrames(list, 12)).toEqual([...every12(0, 420), 215, 287, 359, 431].sort((x, y) => x - y))
    expect(wantedFrames(list, 144)).toEqual([0, 144, 215, 216, 287, 288, 359, 360, 431])
    expect(wantedFrames(list, 2).length).toBe(list.frameCount / 2 + 4)
    expect(wantedFrames(list, 12).filter((f: number) => f < 288)).toEqual(ALL)
  })

  it('writes no film from a folder that holds frames 0 and 12 only: it says how many pictures are not there, names the first 20, and names them all in missing.json beside the record', async () => {
    const dir = at('b-two', 'frames')
    await machine(dir, [0, 12])
    const lack = ALL.filter((i) => i > 12)
    expect(await refusal(joinDrawn({ list, step: 12, dir, out: at('b-two', 'film.mp4'), plates: at('plates'), say: () => {} }))).toBe(
      `the join writes no film: ${dir} ${head(24, 28, 12)}\n` +
        `The first 20, take by take: pull: ${lack.filter((i) => i <= 215).join(', ')}; low: 216, 228, 240.\n` +
        `All of them are named in ${path.join(dir, 'missing.json')}. Draw them, or gather the folders that hold them. A film at another step is asked with --step, and a film of what is there with --partial.`,
    )
    expect(lack.filter((i) => i <= 215).length).toBe(17)
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'missing.json'), 'utf8'))).toEqual({ plan: 'test-join', planSha256: sha, engineHash: ENGINE, tier: 'draft', format: 'preview', step: 12, wanted: 28, missing: 24, frames: lack, plates: [], otherBytes: [] })
    expect(made(at('b-two'))).toEqual([])
  })

  it('ends the command with exit code 1 and the same words, without a stack, and writes no film', async () => {
    const dir = at('b-command', 'frames')
    await machine(dir, [0, 12])
    const r = spawnSync(process.execPath, ['tools/animatic.mjs', '--plan', planFile, '--join', '--step', '12', '--engine', ENGINE, '--frames', dir, '--plates', at('plates'), '--out', at('b-command', 'film.mp4')], { cwd: repo, encoding: 'utf8' })
    expect(r.status).toBe(1)
    expect(r.stderr).toContain(`the join writes no film: ${dir} ${head(24, 28, 12)}`)
    expect(r.stderr).toContain(`All of them are named in ${path.join(dir, 'missing.json')}.`)
    expect(r.stderr).not.toMatch(/\n\s+at /)
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'missing.json'), 'utf8')).missing).toBe(24)
    expect(made(at('b-command'))).toEqual([])
  }, 60_000)

  it('misses the last frame of a take, and one frame of the step, as it misses many', async () => {
    const dir = at('b-one', 'frames')
    await machine(dir, ALL.filter((i) => i !== 132 && i !== 287))
    expect(await refusal(joinDrawn({ list, step: 12, dir, out: at('b-one', 'film.mp4'), plates: at('plates'), say: () => {} }))).toContain(`${head(2, 28, 12)}\nThey are, take by take: pull: 132; low: 287.\n`)
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'missing.json'), 'utf8')).frames).toEqual([132, 287])
    expect(made(at('b-one'))).toEqual([])
  })

  it('holds the folder against the step that is asked, which is every frame of the joined film where none is named', async () => {
    const dir = at('b-step', 'frames')
    await machine(dir, ALL)
    expect(await refusal(joinDrawn({ list, step: 6, dir, out: at('b-step', 'film.mp4'), plates: at('plates'), say: () => {} }))).toContain(head(24, 52, 6))
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'missing.json'), 'utf8')).frames).toEqual(every12(6, 282))
    expect(await refusal(joinDrawn({ list, dir, out: at('b-step', 'film.mp4'), plates: at('plates'), say: () => {} }))).toContain(head(120, 148, per))
    expect(await refusal(joinDrawn({ list, step: 1.5, dir, out: at('b-step', 'film.mp4'), plates: at('plates'), say: () => {} }))).toBe('the step is not a whole number of frames, one or more: 1.5')
    expect(made(at('b-step'))).toEqual([])
  })

  it('names a plate that is not there among the missing pictures, and a folder that misses only plates stops at the first as before', async () => {
    const dir = at('b-plates', 'frames')
    await machine(dir, ALL.filter((i) => i !== 276))
    const late = await platesFolder(at('b-plates', 'plates'), { '324.png': PLATES[324]!, '360.png': PLATES[360]! })
    expect(await refusal(joinDrawn({ list, step: 12, dir, out: at('b-plates', 'film.mp4'), plates: late, say: () => {} }))).toContain(`${head(2, 28, 12)}\nThey are, take by take: low: 276; row-wide: a plate for 288.\n`)
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'missing.json'), 'utf8'))).toMatchObject({ wanted: 28, missing: 2, frames: [276], plates: [288] })
    await machine(dir, ALL)
    expect(await refusal(joinDrawn({ list, step: 12, dir, out: at('b-plates', 'film.mp4'), plates: late, say: () => {} }))).toContain(`frame 288, the first frame of the take row-wide of the globes shot row, has no plate in ${late}`)
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'missing.json'), 'utf8'))).toMatchObject({ wanted: 28, missing: 1, frames: [], plates: [288] })
    expect(made(at('b-plates'))).toEqual([])
  })

  it('joins a folder that holds them all, says so, and takes away the missing.json of an earlier try', async () => {
    const dir = at('b-whole', 'frames')
    await machine(dir, [0, 12])
    await refusal(joinDrawn({ list, step: 12, dir, out: at('b-whole', 'film.mp4'), plates: at('plates'), say: () => {} }))
    expect(fs.existsSync(path.join(dir, 'missing.json'))).toBe(true)
    await machine(dir, ALL)
    const { say, said } = quiet()
    const joined = (await joinDrawn({ list, step: 12, dir, out: at('b-whole', 'film.mp4'), plates: at('plates'), say })) as Any
    expect(joined.faults).toEqual([])
    expect([joined.step, joined.wanted, joined.frames]).toEqual([12, 28, 216])
    expect(said.join('\n')).toContain('26 drawn frames, all 28 pictures of a film at a step of 12 frames')
    expect(fs.existsSync(path.join(dir, 'missing.json'))).toBe(false)
    expect(made(at('b-whole'))).toEqual(['film-takes-1.jpg', 'film.json', 'film.mp4'])
  }, 60_000)

  it('shows a take of a globes shot from its drawn frames where the folder holds one, holds it as any take, and counts a plate given for it as a fault', async () => {
    const dir = at('b-globes', 'frames')
    const wide = [...every12(288, 348), 359]
    await machine(dir, [...ALL, ...wide])
    const plates = await platesFolder(at('b-globes', 'plates'), { '300.png': PLATES[324]!, '360.png': PLATES[360]! })
    const joined = (await joinDrawn({ list, step: 12, dir, out: at('b-globes', 'film.mp4'), strip: false, plates, say: () => {} })) as Any
    expect(joined.faults).toEqual(['the plate of frame 300 is of a take that is shown from its drawn frames, and is not shown'])
    expect([joined.plates.frames, joined.plates.notShown, joined.wanted]).toEqual([[360], [300], 34])
    expect(joined.takes.map((t: Any) => [t.id, t.drawn, t.plates])).toEqual([
      ['pull', 19, undefined],
      ['low', 7, undefined],
      ['row-wide', 7, undefined],
      ['row-near', 0, 1],
    ])
    expect(far(colourIn(at('b-globes', 'film.mp4'), 150, 'middle'), colourOf(300)), 'frame 300 of the film is its drawn frame').toBeLessThan(TOLERANCE)
    expect(far(colourIn(at('b-globes', 'film.mp4'), 150, 'middle'), PLATES[324]!)).toBeGreaterThan(60)
    expect(far(colourIn(at('b-globes', 'film.mp4'), 180, 'middle'), PLATES[360]!), 'frame 360 of the film is the plate').toBeLessThan(TOLERANCE)
    fs.rmSync(path.join(dir, frameName(324)))
    expect(await refusal(joinDrawn({ list, step: 12, dir, out: at('b-globes', 'again.mp4'), plates, say: () => {} }))).toContain(`${head(1, 34, 12)}\nThey are, take by take: row-wide: 324.\n`)
    expect(fs.existsSync(at('b-globes', 'again.mp4'))).toBe(false)
  }, 60_000)

  it('is counted by the gather where it is given the step, which says how many pictures are not there yet', async () => {
    await machine(at('b-gather', 'two'), [0, 12])
    const { say, said } = quiet()
    gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('b-gather', 'two')], dir: at('b-gather', 'into'), step: 12, say })
    expect(said.at(-1)).toBe('of the 26 drawn pictures that a film at a step of 12 frames is made of, 24 are not there yet: --join names them')
    await machine(at('b-gather', 'rest'), ALL)
    gatherFrames({ plan, sha, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('b-gather', 'rest')], dir: at('b-gather', 'into'), step: 12, say })
    expect(said.at(-1)).toBe('all 26 drawn pictures that a film at a step of 12 frames is made of are there')
  })
})

describe('a part of a film is asked for in words (order 466, c)', () => {
  const repo = path.resolve(__dirname, '..')
  const made = (dir: string): string[] => fs.readdirSync(dir).filter((f) => !['frames', 'plates', 'good', 'other', 'two'].includes(f)).sort()
  const tool = (...args: string[]): { status: number | null; stdout: string; stderr: string } => spawnSync(process.execPath, ['tools/animatic.mjs', '--plan', planFile, ...args], { cwd: repo, encoding: 'utf8' })
  const over = (ground: number[], a: number, under: number[]): number[] => ground.map((v, i) => v * a + under[i]! * (1 - a))
  const STRIP = [10, 12, 17]
  const STAND_IN = [138, 61, 0]
  const CARD = [20, 22, 27]
  const lack = ALL.filter((i) => i > 12)

  it('works out which wanted picture a frame of the film stands in for, and what the strip says of it', () => {
    const wanted = [0, 12, 24, 36]
    expect(standsInFor({ frame: 22, shown: 12, wanted, have: [0, 12] })).toBe(null)
    expect(standsInFor({ frame: 24, shown: 12, wanted, have: [0, 12] })).toBe(24)
    expect(standsInFor({ frame: 34, shown: 12, wanted, have: [0, 12] })).toBe(24)
    expect(standsInFor({ frame: 36, shown: 12, wanted, have: [0, 12] })).toBe(36)
    expect(standsInFor({ frame: 28, shown: 12, wanted, have: [0, 12, 30] })).toBe(24)
    expect(standsInFor({ frame: 30, shown: 30, wanted, have: [0, 12, 30] }), 'a later frame of its own, at or before its time, is no stand-in').toBe(null)
    expect(standsInFor({ frame: 4, shown: 12, wanted, have: [12] }), 'a later frame before its time is one').toBe(0)
    expect(standsInFor({ frame: 216, shown: null, wanted: [216, 228], have: [] })).toBe(216)
    expect(stripWords({ frame: 24, shown: 12, missing: 24 })).toBe('12 stands in for 24')
    expect(stripWords({ frame: 290, shown: 324, plate: true, missing: 288 })).toBe('324 stands in for 288')
    expect(stripWords({ frame: 216, shown: null, missing: 216 })).toBe('card stands in for 216')
    expect(stripWords({ frame: 14, shown: 12 })).toBe('picture of frame 12')
    expect(stripWords({ frame: 12, shown: 12 })).toBe('')
    expect(stripWords({ frame: 290, shown: 288, plate: true })).toBe('plate of frame 288')
  })

  it('writes nothing partial without the switch, and with it a film of what is there: the count is printed, and the count and the missing frames are in the record of the film', async () => {
    const dir = at('c-part', 'frames')
    await machine(dir, [0, 12])
    await expect(joinDrawn({ list, step: 12, dir, out: at('c-part', 'film.mp4'), plates: at('plates'), say: () => {} })).rejects.toThrow('A film at another step is asked with --step, and a film of what is there with --partial.')
    expect(made(at('c-part'))).toEqual([])
    const { say, said } = quiet()
    const joined = (await joinDrawn({ list, step: 12, partial: true, dir, out: at('c-part', 'film.mp4'), plates: at('plates'), say })) as Any
    expect(made(at('c-part'))).toEqual(['film-takes-1.jpg', 'film.json', 'film.mp4'])
    expect(said[0]).toBe(
      `a part of a film, as --partial asks: ${dir} is short of 24 of the 28 pictures that a film of this plan at a step of 12 frames is made of: the frames from 0 on in steps of 12, the first and the last frame of every take, and a plate for the first frame of every take that is shown from plates.\n` +
        `The first 20, take by take: pull: ${lack.filter((i) => i <= 215).join(', ')}; low: 216, 228, 240.\n` +
        `All of them are named in ${path.join(dir, 'missing.json')} and in the film's record.`,
    )
    expect(said.join('\n')).toContain('2 drawn frames, 4 of the 28 pictures of a film at a step of 12 frames, 24 missing, 132 frames of the joined film stand in for a missing one')
    const record = JSON.parse(fs.readFileSync(at('c-part', 'film.json'), 'utf8'))
    expect([record.partial, record.missing]).toEqual([true, { count: 24, frames: lack, plates: [], joinedFrames: 132 }])
    expect(joined.missing).toEqual(record.missing)
    expect([joined.frames, joined.probe.frames, joined.faults]).toEqual([216, 216, []])
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'missing.json'), 'utf8')).frames).toEqual(lack)
  }, 60_000)

  it('says on the strip of each frame that stands in for a missing one that it does, on a ground of its own, and on no other frame', async () => {
    const dir = at('c-strip', 'frames')
    await machine(dir, [0, 12])
    const film = at('c-strip', 'film.mp4')
    await joinDrawn({ list, step: 12, partial: true, dir, out: film, plates: at('plates'), say: () => {} })
    expect(far(colourIn(film, 11, 'middle'), colourOf(12))).toBeLessThan(TOLERANCE)
    expect(far(colourIn(film, 12, 'middle'), colourOf(12)), 'frame 24 is shown by frame 12').toBeLessThan(TOLERANCE)
    expect(far(colourIn(film, 11, 'strip'), over(STRIP, 0.62, colourOf(12))), 'frame 22 is shown by frame 12 as a whole film shows it').toBeLessThan(TOLERANCE)
    expect(far(colourIn(film, 12, 'strip'), over(STAND_IN, 0.92, colourOf(12))), 'frame 24: frame 12 stands in').toBeLessThan(TOLERANCE)
    expect(far(colourIn(film, 107, 'strip'), over(STAND_IN, 0.92, colourOf(12))), 'frame 214: frame 12 stands in').toBeLessThan(TOLERANCE)
    expect(far(colourIn(film, 108, 'middle'), CARD), 'the take low holds no frame, and a card is shown').toBeLessThan(60)
    expect(far(colourIn(film, 108, 'strip'), over(STAND_IN, 0.92, CARD))).toBeLessThan(TOLERANCE)
    expect(far(colourIn(film, 144, 'strip'), over(STRIP, 0.62, PLATES[288]!)), 'a plate that is there stands in for nothing').toBeLessThan(TOLERANCE)
    const bare = at('c-strip', 'bare.mp4')
    await joinDrawn({ list, step: 12, partial: true, strip: false, dir, out: bare, plates: at('plates'), say: () => {} })
    expect(far(colourIn(bare, 12, 'strip'), colourOf(12)), 'without the strip the foot of the picture is the picture').toBeLessThan(TOLERANCE)
    expect(JSON.parse(fs.readFileSync(at('c-strip', 'bare.json'), 'utf8')).missing).toEqual({ count: 24, frames: lack, plates: [], joinedFrames: 132 })
  }, 90_000)

  it('shows a later plate of the take, or a card, where the plate of its first frame is not there, and names that plate in the record', async () => {
    const dir = at('c-plates', 'frames')
    await machine(dir, ALL)
    const late = await platesFolder(at('c-plates', 'plates'), { '324.png': PLATES[324]!, '360.png': PLATES[360]! })
    const film = at('c-plates', 'film.mp4')
    const joined = (await joinDrawn({ list, step: 12, partial: true, dir, out: film, plates: late, say: () => {} })) as Any
    expect([joined.partial, joined.missing]).toEqual([true, { count: 1, frames: [], plates: [288], joinedFrames: 18 }])
    expect(far(colourIn(film, 144, 'middle'), PLATES[324]!), 'frame 288 is shown by the plate of 324').toBeLessThan(TOLERANCE)
    expect(far(colourIn(film, 144, 'strip'), over(STAND_IN, 0.92, PLATES[324]!))).toBeLessThan(TOLERANCE)
    expect(far(colourIn(film, 162, 'strip'), over(STRIP, 0.62, PLATES[324]!)), 'frame 324 is its own plate').toBeLessThan(TOLERANCE)
    const none = (await joinDrawn({ list, step: 12, partial: true, dir, out: at('c-plates', 'none.mp4'), say: () => {} })) as Any
    expect([none.missing, none.plates]).toEqual([{ count: 2, frames: [], plates: [288, 360], joinedFrames: 72 }, null])
    expect(far(colourIn(at('c-plates', 'none.mp4'), 144, 'middle'), CARD)).toBeLessThan(60)
    expect((await joinDrawn({ list, step: 12, partial: true, dir, out: at('c-plates', 'whole.mp4'), plates: at('plates'), say: () => {} })) as Any).toMatchObject({ partial: false, missing: { count: 0, frames: [], plates: [], joinedFrames: 0 } })
  }, 90_000)

  it('is --partial of the command, which stands alone, and a gather that refused a folder goes on to join on the same line only with it', async () => {
    const good = at('c-command', 'good')
    const other = at('c-command', 'other')
    await machine(good, ALL)
    await machine(other, [0], { engineHash: 'bbbbbbbbbbbbbbbb' })
    const line = ['--gather', good, other, '--frames', at('c-command', 'frames'), '--engine', ENGINE, '--join', '--step', '12', '--plates', at('plates'), '--out', at('c-command', 'film.mp4')]
    const stopped = tool(...line)
    expect(stopped.status).toBe(1)
    expect(stopped.stderr).toContain(`the join is not begun: the gather refused the folder ${other}. Join what is gathered with --join by itself, or ask for a film of what is there with --partial.`)
    expect(stopped.stderr).not.toMatch(/\n\s+at /)
    expect(made(at('c-command'))).toEqual([])
    const went = tool(...line, '--partial')
    expect(went.status, 'the fault of the gather stays').toBe(1)
    expect(went.stdout).toContain('all 28 pictures of a film at a step of 12 frames')
    expect(made(at('c-command'))).toEqual(['film-takes-1.jpg', 'film.json', 'film.mp4'])
    const two = at('c-command', 'two')
    await machine(two, [0, 12])
    const part = tool('--join', '--step', '12', '--partial', '--engine', ENGINE, '--frames', two, '--plates', at('plates'), '--out', at('c-command', 'part.mp4'))
    expect(part.status, part.stderr).toBe(0)
    expect(part.stdout).toContain(`a part of a film, as --partial asks: ${two} is short of 24 of the 28 pictures`)
    expect(JSON.parse(fs.readFileSync(at('c-command', 'part.json'), 'utf8'))).toMatchObject({ partial: true, missing: { count: 24, joinedFrames: 132 } })
    const word = tool('--join', '--partial', 'yes', '--frames', two)
    expect(word.status).toBe(1)
    expect(word.stderr).toContain('--partial stands alone and asks for a film of what is there: yes')
  }, 180_000)
})

describe('the join by itself holds the folder: its engine, tier, format and plan, and every picture against its record (order 466 should 3, with order 461 point 5-1)', () => {
  const made = (dir: string): string[] => fs.readdirSync(dir).filter((f) => !['frames', 'engine', 'tier', 'format', 'plan', 'bare'].includes(f)).sort()
  const refusal = async (run: Promise<unknown>): Promise<string> => run.then(() => 'it joined', (err: Error) => err.message)
  const tail = "Its frames are another film's. Draw the plan into another folder, or gather the folders that hold this plan's frames."

  it('does not join a folder of another engine, tier, format or plan, or one without a record, by the command or by the join, and says which', async () => {
    const join = (dir: string, more: Any = {}): Promise<string> => refusal(drawnAnimatic({ plan: planFile, join: true, step: 12, engine: ENGINE, frames: dir, plates: at('plates'), out: at('s3', 'film.mp4'), ...more }, () => {}))
    await machine(at('s3', 'engine'), ALL, { engineHash: 'bbbbbbbbbbbbbbbb' })
    await machine(at('s3', 'tier'), ALL, { tier: 'final' })
    await machine(at('s3', 'format'), ALL, { format: 'hd' })
    await machine(at('s3', 'plan'), ALL, { planSha256: 'f'.repeat(64) })
    fs.mkdirSync(at('s3', 'bare'))
    expect(await join(at('s3', 'engine'))).toBe(`${at('s3', 'engine')}, the folder to join, is not joined: it is of another engine (bbbbbbbbbbbbbbbb, where aaaaaaaaaaaaaaaa is asked). ${tail}`)
    expect(await join(at('s3', 'engine'), { engine: undefined })).toContain(`it is of another engine (bbbbbbbbbbbbbbbb, where ${engineHash()} is asked)`)
    expect(await join(at('s3', 'tier'))).toContain(`${at('s3', 'tier')}, the folder to join, is not joined: it is of another tier (final, where draft is asked).`)
    expect(await join(at('s3', 'tier'), { tier: 'final', format: 'hd' })).toContain('is not joined: it is of another format (preview, where hd is asked).')
    expect(await join(at('s3', 'format'))).toContain('is not joined: it is of another format (hd, where preview is asked).')
    expect(await join(at('s3', 'plan'))).toContain(`is not joined: it is of another plan (test-join ffffffffffffffff, where test-join ${sha.slice(0, 16)} is asked).`)
    expect(await join(at('s3', 'bare'))).toContain(`${at('s3', 'bare')}, the folder to join, is not joined: it holds no frames.json, the record of its frames.`)
    expect(await refusal(joinDrawn({ list, of: { engineHash: ENGINE, tier: 'draft', format: 'preview' }, step: 12, dir: at('s3', 'engine'), out: at('s3', 'film.mp4'), plates: at('plates'), say: () => {} }))).toContain('it is of another engine (bbbbbbbbbbbbbbbb, where aaaaaaaaaaaaaaaa is asked)')
    expect(made(at('s3'))).toEqual([])
  })

  it('holds every picture against the sha256 its record names: one with other bytes is not joined, counts as missing where it is wanted, and is a fault where it is not', async () => {
    const dir = at('s3-bytes', 'frames')
    await machine(dir, [...ALL, 6])
    fs.writeFileSync(path.join(dir, frameName(24)), await picture([0, 0, 0]))
    const { say, said } = quiet()
    expect(await refusal(joinDrawn({ list, step: 12, dir, out: at('s3-bytes', 'film.mp4'), plates: at('plates'), say }))).toContain(
      'They are, take by take: pull: 24.\nThe picture of frame 24 does not have the bytes that the record names, and is not joined.\nAll of them are named in',
    )
    expect(said).toEqual(['the picture of frame 24 does not have the bytes that the record names, and is not joined'])
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'missing.json'), 'utf8'))).toMatchObject({ missing: 1, frames: [24], otherBytes: [24] })
    expect(made(at('s3-bytes'))).toEqual([])
    await machine(dir, [...ALL, 6])
    fs.writeFileSync(path.join(dir, frameName(6)), await picture([0, 0, 0]))
    const joined = (await joinDrawn({ list, step: 12, dir, out: at('s3-bytes', 'film.mp4'), strip: false, plates: at('plates'), say: () => {} })) as Any
    expect([joined.otherBytes, joined.drawnFrames, joined.faults]).toEqual([[6], 26, ['the picture of frame 6 does not have the bytes that the record names, and is not joined']])
    expect(far(colourIn(at('s3-bytes', 'film.mp4'), 3, 'middle'), colourOf(0)), 'frame 6 of the film is shown by frame 0').toBeLessThan(TOLERANCE)
  }, 60_000)
})

describe('the file looks for ffmpeg and ffprobe first, and so does the join (order 466 should 4)', () => {
  const repo = path.resolve(__dirname, '..')
  const without = (dir: string): NodeJS.ProcessEnv => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('VITEST'))), PATH: dir, TMPDIR: dir })

  it('fails in one plain line where they are not on the path, before it writes a folder and without waiting', () => {
    const nothing = at('s4', 'nothing')
    fs.mkdirSync(nothing, { recursive: true })
    const r = spawnSync(process.execPath, ['node_modules/vitest/vitest.mjs', 'run', 'tests/drawn-join.test.ts', '-t', 'is a valid plan of two bars'], { cwd: repo, encoding: 'utf8', env: without(nothing), timeout: 50_000 })
    expect(`${r.stdout}${r.stderr}`.replace(/\u001b\[[0-9;]*m/g, '')).toContain('Error: tests/drawn-join.test.ts needs ffmpeg and ffprobe on the path: ffmpeg and ffprobe were not found\n')
    expect(r.status).toBe(1)
    expect(fs.readdirSync(nothing)).toEqual([])
  })

  it('ends the join in one plain line with exit code 1 where they are not found, and writes no film', async () => {
    const nothing = at('s4-join', 'nothing')
    fs.mkdirSync(nothing, { recursive: true })
    await machine(at('s4-join', 'frames'), ALL)
    const r = spawnSync(process.execPath, ['tools/animatic.mjs', '--plan', planFile, '--join', '--step', '12', '--engine', ENGINE, '--frames', at('s4-join', 'frames'), '--plates', at('plates'), '--out', at('s4-join', 'film.mp4')], { cwd: repo, encoding: 'utf8', env: without(nothing), timeout: 50_000 })
    expect(r.stderr).toBe('ffmpeg and ffprobe were not found on this machine: the join needs ffmpeg to write the film and ffprobe to read it back\n')
    expect(r.status).toBe(1)
    expect(fs.readdirSync(at('s4-join')).sort()).toEqual(['frames', 'nothing'])
  })
})

describe('the frames of a globes shot come from plates (order 458, 3d)', () => {
  it('stops the join at the first such frame and names it where no plates are given, and writes no film', async () => {
    await expect(joinDrawn({ list, step: 12, dir: at('all'), out: at('none.mp4'), say: () => {} })).rejects.toThrow(
      `the join stops at frame 288, the first frame of the take row-wide of the globes shot row: the folder holds no drawn frame of that take. Draw it, or give its frames in a folder with --plates <dir>, files named by the film's frame number (frame-000288.png or 288.png), ${W} x ${H} as the format preview is.`,
    )
    expect(fs.existsSync(at('none.mp4'))).toBe(false)
  })

  it('asks a plate for the first frame of every take of the shot, and names the frame that has none, a plate of another size, and a frame that is there twice', async () => {
    const late = await platesFolder(at('late'), { '324.png': PLATES[324]!, '360.png': PLATES[360]! })
    await expect(joinDrawn({ list, step: 12, dir: at('all'), out: at('none.mp4'), plates: late, say: () => {} })).rejects.toThrow(`frame 288, the first frame of the take row-wide of the globes shot row, has no plate in ${late}: files named by the film's frame number`)
    const one = await platesFolder(at('one-take'), { '288.png': PLATES[288]!, '324.png': PLATES[324]! })
    await expect(joinDrawn({ list, step: 12, dir: at('all'), out: at('none.mp4'), plates: one, say: () => {} })).rejects.toThrow(`frame 360, the first frame of the take row-near of the globes shot row, has no plate in ${one}: files named by the film's frame number (frame-000360.png or 360.png), ${W} x ${H} as the format preview is`)
    const small = await platesFolder(at('small'), { '288.png': PLATES[288]!, '360.png': PLATES[360]! }, W / 2, H / 2)
    await expect(joinDrawn({ list, step: 12, dir: at('all'), out: at('none.mp4'), plates: small, say: () => {} })).rejects.toThrow(`the plate ${path.join(small, '288.png')} is ${W / 2} x ${H / 2}, not the ${W} x ${H} of the format preview`)
    const twice = await platesFolder(at('twice'), { '288.png': PLATES[288]!, [frameName(288)]: PLATES[288]! })
    expect(() => platesIn(twice)).toThrow('the folder of plates holds frame 288 twice: 288.png and frame-000288.png')
    expect(() => platesIn(at('not-there'))).toThrow(/the folder of plates is not there/)
    expect([...platesIn(at('plates')).entries()].map(([i, f]) => [i, path.basename(f)])).toEqual([
      [288, 'frame-000288.png'],
      [324, '324.png'],
      [360, 'frame-000360.jpg'],
    ])
    expect(fs.existsSync(at('none.mp4'))).toBe(false)
  })
})

describe("a take's count of plates is the count of plates shown (order 466 should 5, report 460 point 10)", () => {
  it('counts the plates that a frame of the joined film is shown by: one off its frames that is shown counts, and one that lies between two of them does not', async () => {
    const plates = await platesFolder(at('count', 'plates'), { '288.png': PLATES[288]!, '289.png': PLATES[324]!, '290.png': PLATES[360]!, '301.png': PLATES[324]!, '360.png': PLATES[360]! })
    const joined = (await joinDrawn({ list, step: 12, dir: at('all'), out: at('count', 'film.mp4'), strip: false, plates, say: () => {} })) as Any
    expect([joined.plates.frames, joined.plates.notShown]).toEqual([[288, 290, 301, 360], [289]])
    const take = (id: string): Any => joined.takes.find((t: Any) => t.id === id)
    expect([take('row-wide').plates, take('row-wide').shown, take('row-wide').longestHeldFrames], 'given are 288, 289, 290 and 301: shown are 288, 290 and 301').toEqual([3, 3, 59])
    expect([take('row-near').plates, take('row-near').shown, take('row-near').longestHeldFrames]).toEqual([1, 1, 72])
    expect([take('pull').drawn, take('pull').shown, take('pull').plates], 'the last frame of a take is on the sheet and in no frame of the film').toEqual([19, 18, undefined])
    expect(far(colourIn(at('count', 'film.mp4'), 151, 'middle'), PLATES[324]!), 'frame 302 of the film is shown by the plate of frame 301').toBeLessThan(TOLERANCE)
  })
})

describe('the join: with the strip or without, with a wav under it, with plates (order 458, 3b to 3d)', () => {
  let withStrip: Any
  let bare: Any
  let short: Any

  beforeAll(async () => {
    withStrip = await joinDrawn({ list, step: 12, dir: at('all'), out: at('strip.mp4'), plates: at('plates'), say: () => {} })
    const loud = quiet()
    bare = await joinDrawn({ list, step: 12, dir: at('all'), out: at('bare.mp4'), plates: at('plates'), strip: false, sound: at('long.wav'), say: loud.say })
    bare.said = loud.said
    short = await joinDrawn({ list, step: 12, dir: at('all'), out: at('short.mp4'), plates: at('plates'), sound: at('short.wav'), say: () => {} })
  }, 240_000)

  it('joins with the strip by default, without sound, one picture stream', () => {
    expect(withStrip.faults).toEqual([])
    expect(withStrip.strip).toBe(true)
    expect(withStrip.sound).toBe(null)
    expect(withStrip.frames).toBe(list.frameCount / per)
    expect(withStrip.probe.streams).toBe(1)
    expect(streamsOf(at('strip.mp4')).map((s) => s.codec_type)).toEqual(['video'])
    expect(JSON.parse(fs.readFileSync(at('strip.json'), 'utf8')).strip).toBe(true)
  })

  it('leaves the strip off with strip: false: the foot of the picture is the picture, where the strip darkens it', () => {
    expect(bare.strip).toBe(false)
    expect(bare.frames).toBe(withStrip.frames)
    for (const n of [0, 30, 120]) {
      const want = colourOf(n * per - ((n * per) % 12))
      expect(far(colourIn(at('bare.mp4'), n, 'middle'), want), `the middle of frame ${n}`).toBeLessThan(TOLERANCE)
      expect(far(colourIn(at('bare.mp4'), n, 'strip'), want), `the foot of frame ${n} without the strip`).toBeLessThan(TOLERANCE)
      expect(far(colourIn(at('strip.mp4'), n, 'middle'), want), `the middle of frame ${n} with the strip`).toBeLessThan(TOLERANCE)
      expect(far(colourIn(at('strip.mp4'), n, 'strip'), want), `the foot of frame ${n} with the strip`).toBeGreaterThan(60)
    }
  })

  it("lays a wav under the film, the film's length ruling: a longer wav is cut at the film's end, and both lengths are said", () => {
    const seconds = list.frameCount / fps
    expect(bare.faults).toEqual([])
    expect(bare.seconds).toBe(seconds)
    expect(bare.sound.seconds).toBeCloseTo(9, 3)
    expect(bare.sound.filmSeconds).toBe(seconds)
    expect(seconds).toBe(7.2)
    expect(bare.sound.laid).toBe('the sound is cut at the end of the film, 1.800 s before its own end')
    expect(bare.sound.sha256).toBe(sha256(fs.readFileSync(at('long.wav'))))
    expect(bare.probe.streams).toBe(2)
    expect(bare.probe.frames).toBe(list.frameCount / per)
    expect(Math.abs(bare.sound.inTheFilm.seconds - seconds)).toBeLessThan(0.05)
    expect(bare.sound.inTheFilm.codec).toBe(config.export.audioCodec)
    expect(bare.sound.inTheFilm.sampleRate).toBe(config.audio.sampleRate)
    const streams = streamsOf(at('bare.mp4'))
    expect(streams.map((s) => s.codec_type)).toEqual(['video', 'audio'])
    expect(Math.abs(Number(streams[0]!.duration) - seconds)).toBeLessThan(1e-3)
    const tone = toneIn(at('bare.mp4'))
    expect(Math.abs(tone.first - 1), `the tone begins at ${tone.first} s in the film`).toBeLessThan(0.005)
    expect(tone.last).toBeGreaterThan(seconds - 0.005)
    expect(tone.last).toBeLessThan(seconds + 0.03)
    expect(bare.said.join('\n')).toContain(`sound: ${at('long.wav')} is 9.000 s and the film is 7.200 s. The film's length rules: the sound is cut at the end of the film, 1.800 s before its own end. In the film the sound is `)
  })

  it("fills a shorter wav with silence to the film's end at the film's own time, and the picture is the same bytes with the sound as without", () => {
    const seconds = list.frameCount / fps
    expect(short.faults).toEqual([])
    expect(short.sound.seconds).toBeCloseTo(2, 3)
    expect(short.sound.laid).toBe('the sound ends 5.200 s before the film, and silence goes on to the end')
    expect(Math.abs(short.sound.inTheFilm.seconds - seconds)).toBeLessThan(0.05)
    expect(short.probe.streams).toBe(2)
    const tone = toneIn(at('short.mp4'))
    expect(Math.abs(tone.first - 1), `the tone begins at ${tone.first} s in the film`).toBeLessThan(0.005)
    expect(Math.abs(tone.last - 2), `the tone ends at ${tone.last} s in the film`).toBeLessThan(0.005)
    expect(tone.loudestAfter(2.05)).toBeLessThan(100)
    expect(tone.seconds).toBeGreaterThan(seconds - 0.03)
    expect(pictureMd5(at('short.mp4'))).toBe(pictureMd5(at('strip.mp4')))
    expect(pictureMd5(at('bare.mp4'))).not.toBe(pictureMd5(at('strip.mp4')))
  })

  it('takes the frames of the globes shot from the plates, holds each to the next one, and says in the record which frames came from there', () => {
    const plateSha = (f: string): string => sha256(fs.readFileSync(at('plates', f)))
    expect(withStrip.plates).toEqual({
      dir: at('plates'),
      frames: [288, 324, 360],
      shown: [
        { frame: 288, file: 'frame-000288.png', sha256: plateSha('frame-000288.png'), take: 'row-wide', first: 288, last: 322, joinedFrames: 18 },
        { frame: 324, file: '324.png', sha256: plateSha('324.png'), take: 'row-wide', first: 324, last: 358, joinedFrames: 18 },
        { frame: 360, file: 'frame-000360.jpg', sha256: plateSha('frame-000360.jpg'), take: 'row-near', first: 360, last: 430, joinedFrames: 36 },
      ],
      joinedFrames: 72,
      notShown: [],
    })
    expect(JSON.parse(fs.readFileSync(at('strip.json'), 'utf8')).plates).toEqual(withStrip.plates)
    expect(bare.plates.frames).toEqual([288, 324, 360])
    expect(withStrip.takes.map((t: Any) => [t.id, t.drawn, t.plates])).toEqual([
      ['pull', 19, undefined],
      ['low', 7, undefined],
      ['row-wide', 0, 2],
      ['row-near', 0, 1],
    ])
    for (const [n, plate] of [
      [144, 288],
      [160, 288],
      [162, 324],
      [179, 324],
      [180, 360],
      [215, 360],
    ] as const) expect(far(colourIn(at('bare.mp4'), n, 'middle'), PLATES[plate]!), `frame ${n * per} of the film is the plate of frame ${plate}`).toBeLessThan(TOLERANCE)
    expect(far(colourIn(at('bare.mp4'), 143, 'middle'), colourOf(276))).toBeLessThan(TOLERANCE)
    expect(withStrip.sheets.length).toBe(1)
    expect(fs.existsSync(at('strip-takes-1.jpg'))).toBe(true)
  })

  it('is asked by --strip no, --sound and --plates of the command, names the film without the strip apart, and counts a plate that is of no globes shot as a fault', async () => {
    const stray = await platesFolder(at('stray'), { '288.png': PLATES[288]!, '12.png': PLATES[324]!, '289.png': PLATES[324]!, '290.png': PLATES[360]!, '360.png': PLATES[360]! })
    const code = process.exitCode
    const said: string[] = []
    let joined: Any
    try {
      joined = (await drawnAnimatic({ plan: planFile, join: true, step: 12, engine: ENGINE, frames: at('all'), strip: 'no', sound: at('short.wav'), plates: stray, out: at('asked.mp4') }, (line: string) => void said.push(line))) as Any
      expect(process.exitCode).toBe(1)
    } finally {
      process.exitCode = code
    }
    expect(joined.strip).toBe(false)
    expect(joined.sound.file).toBe(at('short.wav'))
    expect(joined.plates.frames).toEqual([288, 290, 360])
    expect(joined.plates.notShown).toEqual([12, 289])
    expect(said).toContain('the plate of frame 289 lies between two frames of the joined film, which is at 30 frames a second, and is not shown')
    expect(joined.faults).toEqual(['the plate of frame 12 is not of a globes shot, and is not shown'])
    expect(said.join('\n')).toContain('without the strip, with sound')
    expect([joinedFile(plan), joinedFile(plan, false)].map((f) => path.basename(f))).toEqual(['animatic-test-join.mp4', 'animatic-test-join-nostrip.mp4'])
    await expect(drawnAnimatic({ plan: planFile, join: true, step: 12, engine: ENGINE, frames: at('all'), sound: at('no-such.wav'), plates: at('plates'), out: at('asked2.mp4') }, () => {})).rejects.toThrow(/the sound is not there/)
    await expect(drawnAnimatic({ plan: planFile, join: true, step: 12, frames: at('all'), sound: true, plates: at('plates') }, () => {})).rejects.toThrow(/--sound is given without the wav/)
  }, 120_000)
})

describe("the film's name and its record: a part of a film has a name of its own, the record never lies beside another film, and never over its own (order 476, should 1)", () => {
  const repo = path.resolve(__dirname, '..')
  const tool = (args: string[], env: NodeJS.ProcessEnv = {}): { status: number | null; stdout: string; stderr: string } =>
    spawnSync(process.execPath, ['tools/animatic.mjs', '--plan', planFile, '--join', '--step', '12', '--engine', ENGINE, '--plates', at('plates'), ...args], { cwd: repo, encoding: 'utf8', env: { ...process.env, ...env } })
  const isFilm = (file: string): boolean => fs.readFileSync(file).subarray(4, 8).toString('latin1') === 'ftyp'
  const shaOf = (file: string): string => sha256(fs.readFileSync(file))
  const recordOf = (file: string): Any => JSON.parse(fs.readFileSync(file, 'utf8'))

  it('names a film that is short of pictures apart where no file is named, with the strip and without it', () => {
    expect([joinedFile(plan), joinedFile(plan, false), joinedFile(plan, true, true), joinedFile(plan, false, true)].map((f) => path.basename(f))).toEqual([
      'animatic-test-join.mp4',
      'animatic-test-join-nostrip.mp4',
      'animatic-test-join-partial.mp4',
      'animatic-test-join-nostrip-partial.mp4',
    ])
  })

  it('asks for the name once it knows whether pictures are missing: a part of a film is not written where the whole film lies, and a film asked with --partial that misses nothing is a whole film', async () => {
    const part = at('n1', 'part')
    await machine(part, [0, 12])
    const named = (partial: boolean): string => at('n1', partial ? 'film-partial.mp4' : 'film.mp4')
    const whole = (await joinDrawn({ list, step: 12, partial: true, dir: at('all'), out: named, plates: at('plates'), say: () => {} })) as Any
    expect([whole.partial, path.basename(whole.file)]).toEqual([false, 'film.mp4'])
    const before = [shaOf(at('n1', 'film.mp4')), fs.readFileSync(at('n1', 'film.json'), 'utf8'), shaOf(at('n1', 'film-takes-1.jpg'))]
    const short = (await joinDrawn({ list, step: 12, partial: true, dir: part, out: named, plates: at('plates'), say: () => {} })) as Any
    expect([short.partial, path.basename(short.file)]).toEqual([true, 'film-partial.mp4'])
    expect([shaOf(at('n1', 'film.mp4')), fs.readFileSync(at('n1', 'film.json'), 'utf8'), shaOf(at('n1', 'film-takes-1.jpg'))]).toEqual(before)
    expect(recordOf(at('n1', 'film-partial.json'))).toMatchObject({ partial: true, sha256: shaOf(at('n1', 'film-partial.mp4')) })
    expect(fs.readdirSync(at('n1')).sort()).toEqual(['film-partial-takes-1.jpg', 'film-partial.json', 'film-partial.mp4', 'film-takes-1.jpg', 'film.json', 'film.mp4', 'part'])
    await expect(joinDrawn({ list, step: 12, dir: part, out: named, plates: at('plates'), say: () => {} })).rejects.toThrow('the join writes no film')
  }, 120_000)

  it.skipIf(process.platform === 'win32')('takes the record of the film that lay there away before the new film is put in its place: a join that is stopped in between leaves no film beside the record of another', async () => {
    const film = at('n2', 'film.mp4')
    const first = tool(['--frames', at('all'), '--out', film])
    expect(first.status, first.stderr).toBe(0)
    const was = shaOf(film)
    expect(recordOf(at('n2', 'film.json')).sha256).toBe(was)
    const stand = at('n2', 'bin')
    fs.mkdirSync(stand, { recursive: true })
    fs.writeFileSync(path.join(stand, 'ffprobe'), '#!/bin/sh\nif [ "$1" = "-version" ]; then exit 0; fi\necho "the ffprobe of this test stops the join here" >&2\nexit 1\n', { mode: 0o755 })
    const stopped = tool(['--frames', at('all'), '--out', film, '--strip', 'no'], { PATH: `${stand}${path.delimiter}${process.env.PATH}` })
    expect(stopped.status).toBe(1)
    expect(stopped.stderr).toContain('the ffprobe of this test stops the join here')
    expect(isFilm(film)).toBe(true)
    expect(shaOf(film), 'the new film lies in its place').not.toBe(was)
    expect(fs.existsSync(at('n2', 'film.json')), 'and the record of the film that lay there is gone').toBe(false)
    const again = tool(['--frames', at('all'), '--out', film, '--strip', 'no'])
    expect(again.status, again.stderr).toBe(0)
    expect(recordOf(at('n2', 'film.json'))).toMatchObject({ sha256: shaOf(film), strip: false })
  }, 180_000)

  it("writes the record beside the film whatever the letters of the film's ending are, and where it has none, and refuses a film that is named as a record", async () => {
    for (const [file, record, sheet] of [
      ['bare', 'bare.json', 'bare-takes-1.jpg'],
      ['LOUD.MP4', 'LOUD.json', 'LOUD-takes-1.jpg'],
    ]) {
      const out = at('n3', file!)
      const joined = (await joinDrawn({ list, step: 12, dir: at('all'), out, plates: at('plates'), say: () => {} })) as Any
      expect([file, isFilm(out)]).toEqual([file, true])
      expect([file, recordOf(at('n3', record!)).sha256]).toEqual([file, shaOf(out)])
      expect(joined.sheets.map((f: string) => path.basename(f))).toEqual([sheet])
    }
    expect(fs.readdirSync(at('n3')).sort()).toEqual(['LOUD-takes-1.jpg', 'LOUD.MP4', 'LOUD.json', 'bare', 'bare-takes-1.jpg', 'bare.json'])
    await expect(joinDrawn({ list, step: 12, dir: at('all'), out: at('n3', 'named.json'), plates: at('plates'), say: () => {} })).rejects.toThrow(`the film cannot be named ${at('n3', 'named.json')}: a name that ends in .json is the name of a film's record, which is written beside the film`)
    const asked = tool(['--frames', at('all'), '--out', at('n3', 'asked.JSON')])
    expect(asked.status).toBe(1)
    expect(asked.stderr).toBe(`the film cannot be named ${at('n3', 'asked.JSON')}: a name that ends in .json is the name of a film's record, which is written beside the film\n`)
    expect(fs.readdirSync(at('n3')).sort()).toEqual(['LOUD-takes-1.jpg', 'LOUD.MP4', 'LOUD.json', 'bare', 'bare-takes-1.jpg', 'bare.json'])
  }, 120_000)
})

describe('a folder that holds every frame: the gather counts at a step of 1, and the film at film.previewFps is what it was (order 531, mend three)', () => {
  const EVERY = Array.from({ length: list.frameCount }, (_, i) => i)
  const EVEN = wantedFrames(list, per)
  const BETWEEN = EVERY.filter((i) => !EVEN.includes(i))
  const record = (file: string): Any => JSON.parse(fs.readFileSync(file, 'utf8'))

  async function filled(dir: string): Promise<void> {
    const made = await machine(dir, EVEN)
    for (const i of BETWEEN) {
      const bytes = await picture(colourOf(i).map((v) => 255 - v))
      fs.writeFileSync(path.join(dir, frameName(i)), bytes)
      const several = list.shots.some((t: Any) => t.kind === 'globes' && i >= t.first && i <= t.last)
      made.frames[i] = { sha256: sha256(bytes), seconds: 1, camera: [0, 0, 0, 0, 0, 0, 16], shot: 'open', season: 'winter', ...(several ? { compositor: compositorHash() } : {}) }
    }
    fs.writeFileSync(path.join(dir, 'frames.json'), `${JSON.stringify(made, null, 2)}\n`)
  }

  it('has a plan of 432 frames for it: 220 pictures at the step of 2, the even frames and the four last frames of takes, and 212 between them', () => {
    expect([list.frameCount, EVEN.length, BETWEEN.length, EVEN.filter((i) => i % 2 === 1)]).toEqual([432, 220, 212, list.takes.map((t: Any) => t.last)])
  })

  it('gathers with --step 1 and says how many of all the frames are not there yet, then that all are there', async () => {
    await machine(at('s1-even'), EVEN)
    await machine(at('s1-between'), BETWEEN)
    const code = process.exitCode
    try {
      process.exitCode = 0
      const first = quiet()
      await drawnAnimatic({ plan: planFile, gather: at('s1-even'), frames: at('s1-into'), engine: ENGINE, step: '1' }, first.say)
      expect(first.said).toContain('of the 432 drawn pictures that a film at a step of 1 frames is made of, 212 are not there yet: --join names them')
      const second = quiet()
      const got = (await drawnAnimatic({ plan: planFile, gather: at('s1-between'), frames: at('s1-into'), engine: ENGINE, step: '1', join: 'no' }, second.say)) as Any
      expect(second.said).toContain('all 432 drawn pictures that a film at a step of 1 frames is made of are there')
      expect(Object.keys(got.record.frames).length).toBe(432)
      expect(process.exitCode).toBe(0)
    } finally {
      process.exitCode = code
    }
  })

  it('joins the folder with every frame into the film that the folder with the even frames gives, to the byte, with the cuts on their beat lines: the record counts more drawn pictures, and the sheet shows the drawn picture nearest the middle of a take, which is now a frame between', async () => {
    await machine(at('s1-join', 'even'), EVEN)
    await filled(at('s1-join', 'every'))
    const even = (await joinDrawn({ list, dir: at('s1-join', 'even'), out: at('s1-join', 'even.mp4'), say: () => {} })) as Any
    const every = (await joinDrawn({ list, dir: at('s1-join', 'every'), out: at('s1-join', 'every.mp4'), say: () => {} })) as Any
    expect([even.faults, every.faults]).toEqual([[], []])
    expect([every.step, every.wanted, every.frames]).toEqual([per, 220, 216])
    expect([even.step, even.wanted, even.frames]).toEqual([per, 220, 216])
    expect(sha256(fs.readFileSync(at('s1-join', 'every.mp4')))).toBe(sha256(fs.readFileSync(at('s1-join', 'even.mp4'))))
    const a = record(at('s1-join', 'even.json'))
    const b = record(at('s1-join', 'every.json'))
    expect(b.cuts.length).toBe(list.cuts.length)
    expect(b.cuts.every((c: Any) => c.onBeatLine)).toBe(true)
    expect(b.cuts).toEqual(a.cuts)
    expect(Object.keys(b).filter((k) => JSON.stringify(b[k]) !== JSON.stringify(a[k]))).toEqual(['file', 'drawnFrames', 'takes'])
    expect([a.drawnFrames, b.drawnFrames]).toEqual([220, 432])
    expect(b.takes.map((t: Any) => ({ ...t, drawn: 0 }))).toEqual(a.takes.map((t: Any) => ({ ...t, drawn: 0 })))
    expect([a.takes.map((t: Any) => t.drawn), b.takes.map((t: Any) => t.drawn)]).toEqual([[109, 37, 37, 37], [216, 72, 72, 72]])
    expect(fs.readdirSync(at('s1-join')).filter((f) => f.startsWith('every')).sort()).toEqual(['every', 'every-takes-1.jpg', 'every.json', 'every.mp4'])
    expect(sha256(fs.readFileSync(at('s1-join', 'every-takes-1.jpg')))).not.toBe(sha256(fs.readFileSync(at('s1-join', 'even-takes-1.jpg'))))
    expect(far(colourIn(at('s1-join', 'every.mp4'), 6, 'middle'), colourOf(12))).toBeLessThan(TOLERANCE)
  }, 120_000)
})
