import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { config } from '../src/config'
import type { Plan } from '../src/film/cut'

// The film with the prompt (order 531, mend two): the opening's frames come from a page that stands in for the browser,
// as in tests/drawn-draw.test.ts, and from a small pack of this test's own, shown one to one at the preview's size.
const box = vi.hoisted(() => ({ session: null as unknown }))

vi.mock('../tools/lib/page.mjs', async (original) => ({ ...(await original<Record<string, unknown>>()), Session: { open: async () => box.session } }))

const { planCut, readPlan } = await import('../tools/lib/drawn.mjs')
const { keyFrames, probe } = await import('../tools/lib/encode.mjs')
const { PACK_FILES, buildPack } = await import('../tools/lib/openingpack.mjs')
const { drawOpening, finalFilm, handoverProblems } = await import('../tools/lib/pieces.mjs')

type Any = Record<string, any>
const W = config.formats.preview.width
const H = config.formats.preview.height
const rate = config.audio.sampleRate
const sha256 = (data: Buffer | string): string => crypto.createHash('sha256').update(data).digest('hex')
const frameName = (i: number): string => `frame-${String(i).padStart(6, '0')}.png`
const ENGINE = 'aaaaaaaaaaaaaaaa'
const HOLD = 18

const plan: Plan = {
  id: 'test-prompt',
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
  ],
}
const elsewhere: Plan = { id: 'test-elsewhere', shots: [{ id: 'open', kind: 'hold', season: 'winter', bars: 1, takes: [{ id: 'far', beats: 4, shows: 'the globe from the hero camera', camera: 'hero' }] }] }

let root = ''
let planFile = ''
let sha = ''
let list: Any = {}
let COUNT = 0
const at = (...parts: string[]): string => path.join(root, ...parts)
const packs = (): { hosted: string; master: string } => ({ hosted: at('pack'), master: at('no-master') })

const boards = new Map<number, Buffer>()
/** A picture of the opening as a pack holds it: a pale ground and a bar that moves once in HOLD frames, and stands still at the end. */
async function board(i: number): Promise<Buffer> {
  const state = Math.floor(Math.min(i, COUNT - HOLD) / HOLD)
  if (!boards.has(state)) {
    const bar = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="${40 + ((state * 16) % (W - 240))}" y="${120 + (state % 5) * 40}" width="160" height="48" fill="#282c34"/></svg>`)
    boards.set(state, await sharp({ create: { width: W, height: H, channels: 3, background: { r: 251, g: 251, b: 251 } } }).composite([{ input: bar }]).removeAlpha().raw().toBuffer())
  }
  return boards.get(state)!
}
const png = (raw: Buffer): Promise<Buffer> => sharp(raw, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer()

/** A picture of the cut that is its frame's own. */
async function picture(i: number): Promise<Buffer> {
  const take = list.takes.findIndex((t: Any) => i >= t.first && i <= t.last)
  const bar = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect x="${(i * 7) % (W - 120)}" y="${(i * 3) % (H - 80)}" width="120" height="80" fill="#f0f0f0"/></svg>`)
  return sharp({ create: { width: W, height: H, channels: 3, background: { r: take ? 40 : 150, g: (take ? 140 : 50) + (i % 24) * 2, b: 60 } } }).composite([{ input: bar }]).png().toBuffer()
}

async function machine(dir: string, frames: number[]): Promise<void> {
  fs.mkdirSync(dir, { recursive: true })
  const record: Any = { plan: plan.id, planSha256: sha, engineHash: ENGINE, tier: 'draft', format: 'preview', fps: list.fps, frameCount: list.frameCount, renderer: 'a renderer of this test', browser: 'A Browser 1.2', assets: 'cccccccccccccccc', list, frames: {} }
  for (const i of frames) {
    const bytes = await picture(i)
    fs.writeFileSync(path.join(dir, frameName(i)), bytes)
    record.frames[i] = { sha256: sha256(bytes), seconds: 1, camera: [0, 0, 0, 0, 0, 0, 16], shot: 'open', season: 'winter' }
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

/** The page and the session of this test. `other` names frames that come back as another picture than the pack's, `once` those that do so the first time alone. */
function standIn(change: { other?: number[]; once?: number[]; frameCount?: number; shown?: string; engine?: string } = {}): { drawn: number[] } {
  const drawn: number[] = []
  let now = -1
  const showcase = {
    info: () => ({ engineHash: change.engine ?? ENGINE, assets: 'web', seasonHashes: {} }),
    opening: () => ({ frameCount: change.frameCount ?? COUNT }),
    renderOpeningFrame: (i: number) => {
      now = i
      drawn.push(i)
    },
  }
  const page = {
    errors: [] as string[],
    evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => {
      ;(globalThis as Any).window = { showcase }
      ;(globalThis as Any).document = { getElementById: () => ({ dataset: { pack: change.shown ?? 'hd' } }) }
      return fn(arg)
    },
  }
  const grabStage = async (): Promise<Buffer> => {
    const again = drawn.filter((i) => i === now).length > 1
    const off = change.other?.includes(now) || (change.once?.includes(now) && !again)
    return png(await board(off ? (now + 3 * HOLD) % (COUNT - HOLD) : now))
  }
  box.session = { page: async () => page, grabStage, record: () => ({ renderer: 'a renderer of this test', browser: 'A Browser 1.2' }), close: async () => undefined }
  return { drawn }
}

const range = (a: number, b: number): number[] => Array.from({ length: b - a + 1 }, (_, k) => a + k)
const names = (dir: string): string[] => fs.readdirSync(dir).filter((f) => f.endsWith('.mp4')).sort()
const record = (file: string): Any => JSON.parse(fs.readFileSync(`${file}.json`, 'utf8'))
const copy = (from: string, to: string): string => {
  fs.cpSync(from, to, { recursive: true })
  return to
}

async function run(args: Any): Promise<{ said: string[]; got: Any; code: number | undefined }> {
  const said: string[] = []
  const before = process.exitCode
  process.exitCode = undefined
  try {
    const got = await finalFilm({ plan: planFile, tier: 'draft', format: 'preview', engine: ENGINE, ...args }, (line: string) => said.push(line), { packs: packs() })
    return { said, got, code: process.exitCode as number | undefined }
  } finally {
    process.exitCode = before
  }
}
const refusal = async (args: Any): Promise<string> => {
  const before = process.exitCode
  try {
    await finalFilm({ plan: planFile, tier: 'draft', format: 'preview', engine: ENGINE, ...args }, () => {}, { packs: packs() })
  } catch (err) {
    return String((err as Error).message)
  } finally {
    process.exitCode = before
  }
  return 'it was not refused'
}

let first: { said: string[]; got: Any; code: number | undefined; drawn: number[] }

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'opening-pieces-'))
  planFile = at('plan.json')
  fs.writeFileSync(planFile, JSON.stringify(plan))
  fs.writeFileSync(at('elsewhere.json'), JSON.stringify(elsewhere))
  sha = readPlan(planFile).sha
  list = await planCut(plan)
  COUNT = list.opening.frameCount
  const pack = buildPack({ width: W, height: H, fps: list.fps })
  for (let i = 0; i < COUNT; i++) await pack.add(await board(i))
  const made = await pack.finish([], '#fbfbfb')
  fs.mkdirSync(at('pack'), { recursive: true })
  fs.writeFileSync(at('pack', PACK_FILES.manifest), made.manifest)
  fs.writeFileSync(at('pack', PACK_FILES.bin), made.bin)
  await machine(at('cut'), range(0, list.frameCount - 1))
  wavFile(at('film-b.wav'), list.frameCount / list.fps)
  wavFile(at('film-a.wav'), (COUNT + list.frameCount) / list.fps)
  const { drawn } = standIn()
  first = { ...(await run({ opening: true, fps: '60', frames: at('opening'), out: at('o60') })), drawn }
  standIn()
  await run({ opening: true, fps: '30', frames: at('opening'), out: at('o30') })
  await run({ piece: true, fps: '60', frames: at('cut'), out: at('p60') })
  await run({ piece: true, fps: '30', frames: at('cut'), out: at('p30') })
}, 600000)

afterAll(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true })
  delete (globalThis as Any).window
  delete (globalThis as Any).document
})

describe('the opening drawn for the film with the prompt (order 531, mend two)', () => {
  it('has an opening of 738 frames in the cut list of a plan, and a cut whose first take begins on the macro camera', () => {
    expect(COUNT).toBe(738)
    expect(list.opening.fps).toBe(list.fps)
    expect(list.takes.map((t: Any) => [t.id, t.first, t.last])).toEqual([['pull', 0, 215], ['low', 216, 287]])
    expect(handoverProblems(list)).toEqual([])
  })

  it('draws every frame of the opening through the page, each the pack\'s own picture, and writes a record that names the engine, the tier, the format, the count, the pack and what drew it', () => {
    expect(first.code).toBeUndefined()
    expect(first.drawn).toEqual(range(0, COUNT - 1))
    const r = JSON.parse(fs.readFileSync(at('opening', 'frames.json'), 'utf8'))
    expect({ ...r, frames: Object.keys(r.frames).length }).toEqual({ track: 'opening', engineHash: ENGINE, tier: 'draft', format: 'preview', fps: 60, frameCount: COUNT, pack: 'hd', packSha256: expect.stringMatching(/^[0-9a-f]{64}$/), renderer: 'a renderer of this test', browser: 'A Browser 1.2', packExact: true, frames: COUNT })
    expect(r.frames[737].sha256).toBe(sha256(fs.readFileSync(at('opening', frameName(737)))))
    expect(first.said.some((s) => s.includes(`${COUNT} frames of the opening drawn`) && s.includes("each is the pack's own picture to the pixel"))).toBe(true)
  })

  it('draws no frame again that is in the folder, and at 30 pictures a second asks for the even frames alone', async () => {
    const again = standIn()
    const got = await run({ opening: true, fps: '60', frames: at('opening'), out: at('o60') })
    expect(again.drawn).toEqual([])
    expect(got.said.some((s) => s.includes(`0 frames of the opening drawn`) && s.includes(`${COUNT} of the ${COUNT} asked were there already`))).toBe(true)
    const even = standIn()
    await drawOpening({ tier: 'draft', format: 'preview', dir: at('even'), step: 2, first: 700, last: 737, packs: packs(), say: () => {} })
    expect(even.drawn).toEqual(range(700, 736).filter((i) => i % 2 === 0))
  })

  it('draws a frame again that came back as another picture than the pack\'s, and does not keep one that came back so twice: it is named, and no piece is made over it', async () => {
    const page = standIn({ once: [704], other: [731] })
    const got = await run({ opening: true, fps: '60', frames: at('garbled'), out: at('garbled-pieces') })
    expect(page.drawn.filter((i) => i === 704)).toHaveLength(2)
    expect(page.drawn.filter((i) => i === 731)).toHaveLength(2)
    expect(fs.existsSync(at('garbled', frameName(704)))).toBe(true)
    expect(fs.existsSync(at('garbled', frameName(731)))).toBe(false)
    expect(got.said.some((s) => s.includes('1 frame came back twice as another picture than the pack\'s and is not kept: 731'))).toBe(true)
    expect(got.said.some((s) => s.startsWith('refused opening-000720-000737.mp4') && s.includes('1 of its 18 frames is not in the folder (731)'))).toBe(true)
    expect(names(at('garbled-pieces'))).toEqual(['opening-000000-000719.mp4'])
    expect(got.code).toBe(1)
  })

  it('does not draw into a folder of another opening, nor from a page whose opening is not the pack\'s or not the plan\'s', async () => {
    standIn({ engine: 'bbbbbbbbbbbbbbbb' })
    expect(await refusal({ opening: true, fps: '60', frames: at('opening'), out: at('o-none') })).toMatch(/is not drawn into: its frames are of another opening, by engineHash \(aaaaaaaaaaaaaaaa in its record, bbbbbbbbbbbbbbbb now\)/)
    standIn({ frameCount: COUNT - 1 })
    expect(await refusal({ opening: true, fps: '60', frames: at('short'), out: at('o-none') })).toMatch(/the pack of the opening holds 738 frames and the page's opening has 737/)
    standIn({ shown: 'hd, enlarged' })
    expect(await refusal({ opening: true, fps: '60', frames: at('enlarged'), out: at('o-none') })).toMatch(/the page drew the opening from the hd, enlarged pack, and the tools expected the hd pack/)
    expect(fs.existsSync(at('o-none'))).toBe(false)
    expect(await refusal({ opening: true, piece: true, fps: '60', frames: at('opening') })).toMatch(/--opening goes with --join, or stands by itself/)
  })

  it('makes the pieces of the opening at 60 from every frame and at 30 from the even ones, each beginning with a key frame, and their records name the pack', () => {
    expect(names(at('o60'))).toEqual(['opening-000000-000719.mp4', 'opening-000720-000737.mp4'])
    expect(names(at('o30'))).toEqual(['opening-000000-000718.mp4', 'opening-000720-000736.mp4'])
    expect(names(at('o60')).map((n) => probe(at('o60', n)).frames)).toEqual([720, 18])
    expect(names(at('o30')).map((n) => probe(at('o30', n)).frames)).toEqual([360, 9])
    for (const dir of ['o60', 'o30']) for (const n of names(at(dir))) expect(keyFrames(at(dir, n))[0]).toBe(0)
    const r = record(at('o60', 'opening-000720-000737.mp4'))
    const folder = JSON.parse(fs.readFileSync(at('opening', 'frames.json'), 'utf8'))
    expect(r).toMatchObject({ kind: 'piece', track: 'opening', pack: 'hd', packSha256: folder.packSha256, engineHash: ENGINE, tier: 'draft', format: 'preview', fps: 60, filmFps: 60, frameCount: COUNT, step: 1, first: 720, last: 737, frames: 18 })
    expect(r.source.packExact).toBe(true)
    expect(r.psnr.leastDb).toBeGreaterThanOrEqual(36)
    expect(fs.existsSync(at('o60', 'opening-000720-000737.last.png'))).toBe(true)
  })
})

describe('the film with the prompt and the film without it, from the same pieces of the cut (order 531, mend two)', () => {
  let withPrompt: Any
  let without: Any

  beforeAll(async () => {
    withPrompt = await run({ join: true, opening: at('o60'), fps: '60', pieces: at('p60'), sound: at('film-a.wav'), out: at('films', 'snow-globe-with-prompt.mp4') })
    without = await run({ join: true, fps: '60', pieces: at('p60'), sound: at('film-b.wav'), out: at('films', 'snow-globe.mp4') })
  }, 300000)

  it('joins the opening\'s pieces and then the cut\'s, with the sound of the film with the prompt, and the record names both', () => {
    const r = withPrompt.got.record
    expect(r).toMatchObject({ kind: 'film', name: 'snow-globe-with-prompt.mp4', withOpening: true, plan: 'test-prompt', fps: 60, frames: COUNT + list.frameCount, seconds: (COUNT + list.frameCount) / 60 })
    expect(r.tracks).toEqual([
      { track: 'opening', at: 0, pictures: COUNT, filmFrames: COUNT, step: 1, pieces: 2 },
      { track: 'cut', at: COUNT, pictures: list.frameCount, filmFrames: list.frameCount, step: 1, pieces: 2 },
    ])
    expect(r.pieces.map((p: Any) => [p.track, p.file, p.at])).toEqual([
      ['opening', 'opening-000000-000719.mp4', 0],
      ['opening', 'opening-000720-000737.mp4', 720],
      ['cut', 'piece-000000-000215.mp4', COUNT],
      ['cut', 'piece-000216-000287.mp4', COUNT + 216],
    ])
    expect(r.takes.map((t: Any) => [t.id, t.at])).toEqual([['pull', COUNT], ['low', COUNT + 216]])
    expect(r.openingPack).toEqual({ name: 'hd', sha256: record(at('o60', 'opening-000000-000719.mp4')).packSha256 })
    expect(r.sound.sha256).toBe(sha256(fs.readFileSync(at('film-a.wav'))))
    const seen = probe(at('films', 'snow-globe-with-prompt.mp4'))
    expect(seen.frames).toBe(COUNT + list.frameCount)
    const keys = keyFrames(at('films', 'snow-globe-with-prompt.mp4'))
    for (const p of r.pieces) expect(keys).toContain(p.at)
  })

  it('makes both films from the same pieces of the cut: no piece is encoded a second time, and the two records name the same bytes', () => {
    const cutOf = (r: Any): string[] => r.pieces.filter((p: Any) => p.track === 'cut').map((p: Any) => `${p.file} ${p.sha256}`)
    expect(without.got.record).toMatchObject({ name: 'snow-globe.mp4', withOpening: false, frames: list.frameCount })
    expect(cutOf(withPrompt.got.record)).toEqual(cutOf(without.got.record))
    expect(cutOf(without.got.record)).toEqual(names(at('p60')).map((n) => `${n} ${sha256(fs.readFileSync(at('p60', n)))}`))
    expect(withPrompt.said.concat(without.said).some((s: string) => /encod/.test(s))).toBe(false)
  })

  it('names the two films as export.files does, in the folder of their plan, format, tier and rate', async () => {
    const said = await refusal({ join: true, opening: true, fps: '60', sound: at('film-a.wav') })
    expect(said).toMatch(/the folder of pieces is not there: out\/work\/final\/opening-preview-draft-60/)
    expect(said).toMatch(/the folder of pieces is not there: out\/work\/final\/test-prompt-preview-draft-60/)
    const { filmFile } = await import('../tools/lib/pieces.mjs')
    const tail = (f: string): string => f.split(path.sep).slice(-5).join('/')
    expect(tail(filmFile('cine-4', 'hd', 'final', 60, true))).toBe('out/work/final/film-cine-4-hd-final-60/snow-globe-with-prompt.mp4')
    expect(tail(filmFile('cine-4', 'hd', 'final', 60, false))).toBe('out/work/final/film-cine-4-hd-final-60/snow-globe.mp4')
    expect(tail(filmFile('cine-4', 'hd', 'final', 30, true))).toBe('out/work/final/film-cine-4-hd-final-30/snow-globe-with-prompt.mp4')
  })

  it('refuses the sound of the film without the prompt under the film with it, and the other way round', async () => {
    expect(await refusal({ join: true, opening: at('o60'), fps: '60', pieces: at('p60'), sound: at('film-b.wav'), out: at('films', 'no.mp4') })).toMatch(/the sound .*film-b\.wav is 4\.8000 s long and the film 17\.1000 s, 12300\.0 ms apart/)
    expect(await refusal({ join: true, fps: '60', pieces: at('p60'), sound: at('film-a.wav'), out: at('films', 'no.mp4') })).toMatch(/is 17\.1000 s long and the film 4\.8000 s/)
    expect(fs.existsSync(at('films', 'no.mp4'))).toBe(false)
  })

  it('refuses a film with the prompt whose opening lacks a piece, has pieces of the cut in its folder, or is of another pack', async () => {
    const lacking = copy(at('o60'), at('o60-lacking'))
    for (const f of fs.readdirSync(lacking)) if (f.startsWith('opening-000720-000737')) fs.rmSync(path.join(lacking, f))
    expect(await refusal({ join: true, opening: lacking, fps: '60', pieces: at('p60'), sound: at('film-a.wav'), out: at('films', 'no.mp4') })).toMatch(/no piece holds the frames 720 to 737/)
    expect(await refusal({ join: true, opening: at('p60'), fps: '60', pieces: at('p60'), sound: at('film-a.wav'), out: at('films', 'no.mp4') })).toMatch(/piece-000000-000215\.mp4 is a piece of the cut, in a folder given for the opening/)
    const other = copy(at('o60'), at('o60-other-pack'))
    const file = path.join(other, 'opening-000720-000737.mp4.json')
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), packSha256: 'f'.repeat(64) }))
    expect(await refusal({ join: true, opening: other, fps: '60', pieces: at('p60'), sound: at('film-a.wav'), out: at('films', 'no.mp4') })).toMatch(/the pieces of the opening were drawn from 2 packs of the opening's pictures/)
    expect(await refusal({ join: true, opening: at('o30'), fps: '60', pieces: at('p60'), sound: at('film-a.wav'), out: at('films', 'no.mp4') })).toMatch(/is a piece of another film or rate: fps is 30, where 60 is asked/)
  })

  it('refuses a film with the prompt for a cut that does not begin on the macro camera: the plan is refused for it, and the join holds the same of the cut list it is given', async () => {
    const said = await refusal({ plan: at('elsewhere.json'), join: true, opening: at('o60'), fps: '60', pieces: at('p60'), sound: at('film-a.wav'), out: at('films', 'no.mp4') })
    expect(said).toMatch(/the plan's cut is not valid:\n- frame 0 is not drawn from the macro camera/)
    const pull = list.takes[0]
    const macro = config.cameras.macro
    expect(pull.cameras.from).toMatchObject({ fovDeg: macro.fovDeg, distanceMm: macro.distanceMm, yawDeg: macro.yawDeg, pitchDeg: macro.pitchDeg, aimHeightMm: macro.aimHeightMm })
    const moved = { ...list, takes: [{ ...pull, cameras: { ...pull.cameras, from: { ...pull.cameras.from, distanceMm: macro.distanceMm + 30 } } }, ...list.takes.slice(1)] }
    expect(handoverProblems(moved)).toEqual([`the first take, pull, does not begin on the macro camera: its distanceMm is ${macro.distanceMm + 30}, and the macro camera's is ${macro.distanceMm}`])
    expect(handoverProblems({ ...list, opening: undefined })).toEqual(["the plan's cut carries no opening"])
    expect(handoverProblems({ ...list, opening: { ...list.opening, fps: 30 } })).toEqual([`the opening of the plan's cut is at 30 frames a second and the cut at ${list.fps}`])
    expect(handoverProblems({ ...list, shots: [{ ...list.shots[0], kind: 'shake' }, ...list.shots.slice(1)] })).toEqual(['the cut does not begin with a take of a hold on frame 0'])
    expect(handoverProblems({ ...list, takes: [{ ...pull, first: 2 }, ...list.takes.slice(1)] })).toEqual(['the cut does not begin with a take of a hold on frame 0'])
  })

  it('joins the film with the prompt at 30 pictures a second from the even frames, with the same sound', async () => {
    const got = await run({ join: true, opening: at('o30'), fps: '30', pieces: at('p30'), sound: at('film-a.wav'), out: at('films30', 'snow-globe-with-prompt.mp4') })
    expect(got.got.record).toMatchObject({ fps: 30, frames: COUNT / 2 + list.frameCount / 2, seconds: (COUNT + list.frameCount) / 60 })
    expect(got.got.record.tracks.map((t: Any) => [t.track, t.at, t.pictures, t.step])).toEqual([['opening', 0, 369, 2], ['cut', 369, 144, 2]])
  })

  it('proves the film with the prompt, whose source pictures are PNGs of two kinds as the real ones are (the opening\'s RGB, the cut\'s RGBA): the thirteen lines hold, the first frame of the cut stands on picture 738, and the cut from the opening to it is among the cuts that are told apart', async () => {
    const colourType = (file: string): number => fs.readFileSync(file)[25]!
    expect([colourType(at('opening', frameName(0))), colourType(at('cut', frameName(0)))]).toEqual([2, 6])
    const got = await run({ proof: true, film: at('films', 'snow-globe-with-prompt.mp4'), pieces: `${at('o60')},${at('p60')}` })
    expect(got.got.rows.map((r: Any) => r.ok)).toEqual(Array(13).fill(true))
    expect(got.got.measured.every((m: Any) => m.db >= 36)).toBe(true)
    expect(got.code).toBeUndefined()
    expect(got.got.cuts.map((c: Any) => [c.take, c.frame, c.picture])).toEqual([['pull', 0, COUNT], ['low', 216, COUNT + 216]])
    for (const c of got.got.cuts) expect(c.afterDb - c.afterOtherDb).toBeGreaterThan(10)
    expect(got.got.measured.filter((m: Any) => m.track === 'opening').map((m: Any) => m.frame)).toEqual([0, 719, 720, 737])
    expect(got.said.at(-1)).toMatch(/^the proof holds for /)
  })

  it('fails the proof of a film with the prompt whose opening lost its last frames to a piece of other pictures', async () => {
    const dir = copy(at('o60'), at('o60-swapped'))
    const one = path.join(dir, 'opening-000720-000737.mp4')
    const r = record(one)
    const other = record(at('o60', 'opening-000000-000719.mp4'))
    const { encodeFrames, videoSettings, decodedHashes } = await import('../tools/lib/encode.mjs')
    await encodeFrames({ files: range(0, 17).map((i) => at('opening', frameName(i * HOLD))), settings: videoSettings({ format: config.formats.preview, fps: 60 }), out: one })
    expect(other.frames).toBe(720)
    fs.writeFileSync(`${one}.json`, JSON.stringify({ ...r, sha256: sha256(fs.readFileSync(one)), decodedSha256: sha256(decodedHashes(one).frames.map((f: Any) => f.hash).join('\n')) }))
    await run({ join: true, opening: dir, fps: '60', pieces: at('p60'), sound: at('film-a.wav'), out: at('swapped', 'snow-globe-with-prompt.mp4') })
    const got = await run({ proof: true, film: at('swapped', 'snow-globe-with-prompt.mp4'), pieces: `${dir},${at('p60')}` })
    expect(got.code).toBe(1)
    expect(got.got.rows[8].ok).toBe(false)
    expect(got.got.rows[8].said).toMatch(/the last picture of opening-000720-000737\.mp4, frame 737/)
  })
})
