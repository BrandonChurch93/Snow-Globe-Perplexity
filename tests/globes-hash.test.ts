import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { config } from '../src/config'
import { buildCut, cutList, type Plan } from '../src/film/cut'
import { cameraKeys, loopCamera, takeCameras } from '../src/film/moves'

// The drawing has a session and a page that stand in for the browser, as in tests/drawn-draw.test.ts, and a frame of
// several globes is a small picture made here: what is held is the record, not the laying.
const box = vi.hoisted(() => ({ session: null as unknown, lay: null as unknown as (i: number) => Promise<Buffer> }))

vi.mock('../tools/lib/page.mjs', async (original) => ({ ...(await original<Record<string, unknown>>()), Session: { open: async () => box.session } }))
// A chunk's drawing makes room on the disk where it is short (tools/lib/frames.mjs): a test has its own folder and asks nothing of the machine's.
vi.mock('../tools/lib/browser.mjs', async (original) => ({ ...(await original<Record<string, unknown>>()), freeDiskGb: () => 1024 }))
vi.mock('../tools/lib/globes-film.mjs', async (original) => ({ ...(await original<Record<string, unknown>>()), globesFrame: async ({ index }: { index: number }) => ({ png: await box.lay(index), seasons: 'winter, spring' }) }))

const { drawFrames, frameName, gatherFrames, joinDrawn } = await import('../tools/lib/drawn.mjs')
const { Run, chunkFile, chunkRecord, makeTrack, planChunks, short } = await import('../tools/lib/frames.mjs')
const { compositorFiles, compositorHash } = await import('../tools/lib/globes-hash.mjs')
const { engineFiles, engineHash, hashList } = await import('../tools/lib/hashes.mjs')
const { currentSeasonHashes } = await import('../tools/lib/page.mjs')
const { ROOT } = await import('../tools/lib/paths.mjs')

type Any = Record<string, any>
const plan: Plan = {
  id: 'test-two-in-a-row',
  shots: [
    { id: 'open', kind: 'hold', season: 'winter', bars: 1, takes: [{ id: 'low', beats: 4, shows: 'the globe from below', camera: 'low' }] },
    {
      id: 'row',
      kind: 'globes',
      bars: 1,
      shows: 'two globes side by side',
      room: 'winter',
      music: 'winter',
      takes: [{ id: 'row-wide', beats: 4, shows: 'the two from the front', camera: { camera: 'hero', distanceMm: 900, aimHeightMm: 60 } }],
      globes: [
        { id: 'one', season: 'winter', xMm: -150, zMm: 0 },
        { id: 'two', season: 'spring', xMm: 150, zMm: 0 },
      ],
    },
  ],
}
const cut = buildCut(null, config.film.fps, plan)
const list = cutList(cut, cameraKeys(cut), loopCamera(), takeCameras(cut)) as Any
const sha256 = (data: Buffer | string): string => crypto.createHash('sha256').update(data).digest('hex')
const SHA = sha256(JSON.stringify(plan))
const ENGINE = 'eeeeeeeeeeeeeeee'
const INFO = { engineHash: ENGINE, assets: 'web', seasonHashes: { winter: '1111111111111111', spring: '2222222222222222' } }
const MADE = { renderer: 'a renderer of this test', browser: 'A Browser 1.2' }
const OTHER = 'ffffffffffffffff'
const ONE = [0, 12, 24, 36, 48, 60, 72, 84, 96, 108, 120, 132, 143]
const SEVERAL = [144, 156, 168, 180, 192, 204, 216, 228, 240, 252, 264, 276, 287]
const KEYS = ['sha256', 'seconds', 'camera', 'shot', 'season']
const picture = (i: number, tint = 0): Promise<Buffer> => sharp({ create: { width: 16, height: 9, channels: 3, background: { r: i % 256, g: 80 + tint, b: 120 } } }).png().toBuffer()
const place = (f: string): string => path.relative(ROOT, f).split(path.sep).join('/')

let root = ''
const at = (...parts: string[]): string => path.join(root, ...parts)
const read = (file: string): Any => JSON.parse(fs.readFileSync(file, 'utf8'))
const write = (file: string, value: Any): void => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)

function standIn(): { drawn: number[] } {
  const drawn: number[] = []
  let now = -1
  const showcase = {
    dev: { usePlan: () => undefined, cut: () => ({ list, problems: [] }) },
    info: () => INFO,
    renderFilmFrame: (i: number) => {
      now = i
      drawn.push(i)
    },
    filmState: (i: number) => ({ camera: [0, 0, 0, 0, 0, 0, 16], shot: i < 144 ? 'open' : 'row', season: 'winter' }),
  }
  const page = {
    errors: [] as string[],
    evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => {
      ;(globalThis as Any).window = { showcase }
      return fn(arg)
    },
  }
  box.session = { page: async () => page, grab: async () => picture(now), record: () => MADE, close: async () => undefined }
  box.lay = (i) => {
    drawn.push(i)
    return picture(i, 40)
  }
  return { drawn }
}

const draw = (dir: string, say: (line: string) => void = () => {}): Promise<Any> => drawFrames({ plan, sha: SHA, tier: 'draft', format: 'preview', step: 12, coarse: 72, dir, say })

/** A folder as a machine sends it. `by` gives what the entry of a frame of several globes names: a fingerprint, or undefined for none. */
async function machine(dir: string, frames: number[], by: (i: number) => string | undefined = () => compositorHash()): Promise<Any> {
  fs.mkdirSync(dir, { recursive: true })
  const record: Any = { plan: plan.id, planSha256: SHA, engineHash: ENGINE, tier: 'draft', format: 'preview', fps: list.fps, frameCount: list.frameCount, ...MADE, assets: 'cccccccccccccccc', list, frames: {} }
  for (const i of frames) {
    const bytes = await picture(i, i < 144 ? 0 : 40)
    fs.writeFileSync(path.join(dir, frameName(i)), bytes)
    record.frames[i] = { sha256: sha256(bytes), seconds: 1, camera: [0, 0, 0, 0, 0, 0, 16], shot: i < 144 ? 'open' : 'row', season: i < 144 ? 'winter' : 'winter, spring', ...(i >= 144 && by(i) !== undefined ? { compositor: by(i) } : {}) }
  }
  write(path.join(dir, 'frames.json'), record)
  return record
}

const OF = { plan: plan.id, planSha256: SHA, engineHash: ENGINE, tier: 'draft', format: 'preview' }
const join = (dir: string, more: Any = {}): Promise<Any> => joinDrawn({ dir, out: at(`${path.basename(dir)}.mp4`), list, of: OF, step: 12, say: () => {}, ...more })
const refusal = (run: Promise<unknown>): Promise<string> => run.then(() => 'it was done', (err: Error) => err.message)

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'globes-hash-'))
})

afterAll(() => {
  if (root) fs.rmSync(root, { recursive: true, force: true })
  delete (globalThis as Any).window
})

describe('the compositor has a fingerprint of its own, and the engine hash keeps its inputs (order 490, B3)', () => {
  it('is of the three files that lay several globes into one picture, each of which counts, and of no file the engine hash holds', () => {
    const files = compositorFiles()
    expect(files.map(place)).toEqual(['tools/lib/globes.mjs', 'tools/lib/globes-film.mjs', 'tools/lib/globes-shot.mjs'])
    expect(compositorHash()).toMatch(/^[0-9a-f]{16}$/)
    expect(compositorHash()).toBe(hashList(files))
    for (const f of files) expect(hashList(files.filter((g: string) => g !== f))).not.toBe(compositorHash())
    const engine = engineFiles().map(place)
    expect(engine.filter((f: string) => !/^(src|config)\/|^package-lock\.json$|^cut\/AUDIO-MAP\.json$/.test(f))).toEqual([])
    expect(engineHash()).toBe(hashList(engineFiles()))
    expect(engineHash()).not.toBe(compositorHash())
  })

  it('leaves out no file of the tools that the three read: beside one another they read the page and the paths, which every one-globe frame is drawn with too, and sharp', () => {
    const read = new Set<string>()
    for (const f of compositorFiles()) for (const m of fs.readFileSync(f, 'utf8').matchAll(/^import .* from '([^']+)'$/gm)) read.add(m[1]!)
    expect([...read].sort()).toEqual(['./globes-shot.mjs', './globes.mjs', './page.mjs', './paths.mjs', 'sharp'])
  })
})

describe('a folder of drawn frames: the entry of a frame of several globes names the compositor, and no other entry does (order 490, B3)', () => {
  it('writes the fingerprint into the entry of every frame that is laid together, and leaves the head of the record and the entry of every one-globe frame with the keys they had', async () => {
    const { drawn } = standIn()
    const { record } = await draw(at('names'))
    expect([...drawn].sort((a, b) => a - b)).toEqual([...ONE, ...SEVERAL])
    const { frames, list: _list, ...head } = read(at('names', 'frames.json'))
    expect(Object.keys(head)).toEqual(['plan', 'planSha256', 'engineHash', 'tier', 'format', 'fps', 'frameCount', 'renderer', 'browser', 'assets'])
    expect(head.engineHash).toBe(ENGINE)
    for (const i of ONE) expect(Object.keys(frames[i])).toEqual(KEYS)
    for (const i of SEVERAL) {
      expect(Object.keys(frames[i])).toEqual([...KEYS, 'compositor'])
      expect(frames[i].compositor).toBe(compositorHash())
    }
    expect(record.frames[144].sha256).toBe(sha256(await picture(144, 40)))
  })

  it('takes the entries that name another compositor, or none, out of the record on a resumed draw, says which, and draws those frames again and no other', async () => {
    const dir = at('resume')
    standIn()
    await draw(dir)
    const file = path.join(dir, 'frames.json')
    const before = read(file)
    const old = JSON.parse(JSON.stringify(before))
    old.frames[156].compositor = OTHER
    delete old.frames[216].compositor
    old.frames[24].compositor = OTHER
    write(file, old)
    const said: string[] = []
    const { drawn } = standIn()
    await draw(dir, (line) => said.push(line))
    expect(drawn).toEqual([216, 156])
    expect(said[0]).toBe(`2 frames hold several globes, and their record names another compositor than this checkout's ${compositorHash()}, or none (156, 216): they are out of the record, and drawn again where they are asked`)
    const after = read(file)
    for (const i of SEVERAL) expect(after.frames[i].compositor).toBe(compositorHash())
    for (const i of [...ONE, ...SEVERAL].filter((i) => ![24, 156, 216].includes(i))) expect(after.frames[i]).toEqual(before.frames[i])
    expect(after.frames[24]).toEqual(old.frames[24])
    const again = standIn()
    await draw(dir, (line) => said.push(line))
    expect(again.drawn).toEqual([])
    expect(said.filter((line) => line.includes('compositor'))).toHaveLength(1)
  })

  it('says one such frame in the singular, and draws it again only where it is asked: outside the range it stays out of the record', async () => {
    const dir = at('range')
    standIn()
    await draw(dir)
    const file = path.join(dir, 'frames.json')
    const old = read(file)
    old.frames[287].compositor = OTHER
    write(file, old)
    const said: string[] = []
    const { drawn } = standIn()
    await drawFrames({ plan, sha: SHA, tier: 'draft', format: 'preview', step: 12, coarse: 72, first: 0, last: 143, dir, say: (line: string) => said.push(line) })
    expect(drawn).toEqual([])
    expect(said).toEqual([`frame 287 holds several globes, and its record names another compositor than this checkout's ${compositorHash()}, or none: it is out of the record, and drawn again where it is asked`])
    expect(Object.keys(read(file).frames).map(Number)).toEqual([...ONE, ...SEVERAL.slice(0, -1)])
  })
})

describe('the gather and the join take no frame of several globes that another compositor laid together (order 490, B3)', () => {
  it('leaves such frames of a folder out of the gathered one, says how many, names them in the record and counts them as a fault, and takes every other frame', async () => {
    await machine(at('a'), [...ONE, ...SEVERAL.slice(0, 7)])
    await machine(at('b'), [132, 143, ...SEVERAL.slice(6)], (i) => (i === 228 ? undefined : i === 287 ? compositorHash() : OTHER))
    const said: string[] = []
    const got = gatherFrames({ plan, sha: SHA, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('a'), at('b')], dir: at('gathered'), say: (line: string) => said.push(line) })
    expect(Object.keys(got.record.frames).map(Number)).toEqual([...ONE, ...SEVERAL.slice(0, 7), 287])
    for (const i of [...SEVERAL.slice(0, 7), 287]) expect(got.record.frames[i].compositor).toBe(compositorHash())
    expect(got.record.gathered.from.map((st: Any) => st.otherCompositor)).toEqual([undefined, [216, 228, 240, 252, 264, 276]])
    expect(got.record.gathered.from[1]).toMatchObject({ listed: 9, taken: 1, sameBytesTwice: 2, otherBytesTwice: 0 })
    expect(got.twice).toEqual([])
    expect(got.faults).toBe(true)
    expect(got.faultWords).toEqual(["left out 6 frames of several globes whose record names another compositor than this checkout's, or none"])
    expect(said.some((line) => line.endsWith("9 frames in its record, 1 taken, 2 there already with the same bytes, 6 of several globes whose record names another compositor than this checkout's, or none, left out"))).toBe(true)
    expect(fs.existsSync(at('gathered', frameName(228)))).toBe(false)
    const again = gatherFrames({ plan, sha: SHA, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('a')], dir: at('gathered'), say: () => {} })
    expect(again.faults).toBe(false)
    expect(JSON.stringify(again.record.gathered)).not.toContain('otherCompositor')
  })

  it('holds the frames of the folder it gathers into in the same way, and writes nothing of the compositor into the record of a folder of one-globe frames', async () => {
    await machine(at('own'), [...ONE, ...SEVERAL], (i) => (i < 200 ? OTHER : compositorHash()))
    const got = gatherFrames({ plan, sha: SHA, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [], dir: at('own'), say: () => {} })
    expect(Object.keys(got.record.frames).map(Number)).toEqual([...ONE, ...SEVERAL.filter((i) => i >= 200)])
    expect(got.record.gathered.from[0].otherCompositor).toEqual(SEVERAL.filter((i) => i < 200))
    const before = await machine(at('one-globe'), ONE)
    const plain = gatherFrames({ plan, sha: SHA, list, tier: 'draft', format: 'preview', engine: ENGINE, from: [at('one-globe')], dir: at('one-globe-gathered'), say: () => {} })
    expect(plain.faults).toBe(false)
    expect(plain.record.frames).toEqual(before.frames)
    expect(fs.readFileSync(at('one-globe-gathered', 'frames.json'), 'utf8')).not.toContain('ompositor')
  })

  it('joins no such frame: a whole film is refused for them as for missing pictures, with their numbers in missing.json, and their take is not taken for one that is shown from plates', async () => {
    await machine(at('stale'), [...ONE, ...SEVERAL], () => OTHER)
    const words = await refusal(join(at('stale')))
    expect(words).toContain(`the join writes no film: ${at('stale')} is short of 13 of the 26 pictures that a film of this plan at a step of 12 frames is made of`)
    expect(words).toContain(`13 frames hold several globes, and their record names another compositor than this checkout's ${compositorHash()}, or none (${SEVERAL.join(', ')}): they are not joined.`)
    expect(words).not.toContain('--plates')
    expect(read(at('stale', 'missing.json'))).toMatchObject({ missing: 13, frames: SEVERAL, plates: [], otherBytes: [], otherCompositor: SEVERAL })
    expect(fs.existsSync(at('stale.mp4'))).toBe(false)
  })

  it('writes a part of a film without them where that is asked, names them in the record of the film and counts them as a fault, and joins a folder of this compositor whole without a word of it', async () => {
    await machine(at('part'), [...ONE, ...SEVERAL], (i) => (i === 156 ? OTHER : i === 168 ? undefined : compositorHash()))
    const said: string[] = []
    const got = await join(at('part'), { partial: true, say: (line: string) => said.push(line) })
    const words = `2 frames hold several globes, and their record names another compositor than this checkout's ${compositorHash()}, or none (156, 168): they are not joined`
    expect(said[0]).toBe(words)
    expect(got.otherCompositor).toEqual([156, 168])
    expect(got.missing).toMatchObject({ count: 2, frames: [156, 168], plates: [] })
    expect(got.drawnFrames).toBe(24)
    expect(got.partial).toBe(true)
    expect(got.faults).toContain(words)
    expect(read(at('part.json')).otherCompositor).toEqual([156, 168])
    await machine(at('whole'), [...ONE, ...SEVERAL])
    const whole = await join(at('whole'))
    expect(whole.faults).toEqual([])
    expect(whole.drawnFrames).toBe(26)
    expect(fs.existsSync(at('whole', 'missing.json'))).toBe(false)
    expect(fs.readFileSync(at('whole.json'), 'utf8')).not.toContain('ompositor')
  }, 120000)
})

describe('a chunk of the film: its record is held against the compositor where it names one (order 490, B3)', () => {
  it('takes the record of a chunk that names this compositor and one that names none, which is of one-globe frames, and not one that names another', () => {
    const dir = at('chunks')
    fs.mkdirSync(dir, { recursive: true })
    const track = makeTrack({ kind: 'film', name: 'film-b', dir, format: 'preview', tier: 'draft', fps: config.film.previewFps })
    const file = path.join(dir, `chunk-0-142.${track.settings.container}`)
    fs.writeFileSync(file, 'a chunk of this test')
    const record = { engineHash: engineHash(), seasonHashes: currentSeasonHashes(), format: 'preview', tier: 'draft', assets: 'full', kind: 'film', fps: config.film.previewFps, codec: track.settings.codec, mbps: track.settings.mbps, card: false }
    write(`${file}.json`, record)
    expect(chunkRecord(file, track)).toEqual(record)
    write(`${file}.json`, { ...record, compositor: compositorHash() })
    expect(chunkRecord(file, track)).toEqual({ ...record, compositor: compositorHash() })
    write(`${file}.json`, { ...record, compositor: OTHER })
    expect(chunkRecord(file, track)).toBe(null)
    write(`${file}.json`, { ...record, engineHash: OTHER })
    expect(chunkRecord(file, track)).toBe(null)
  })

  /** A picture of the film's own size that is not one flat value: a chunk's drawing refuses any other. */
  const wide = (i: number, tint = 0): Promise<Buffer> =>
    sharp({ create: { width: config.formats.preview.width, height: config.formats.preview.height, channels: 3, background: { r: i % 256, g: 80 + tint, b: 120 } } })
      .composite([{ input: { create: { width: 64, height: 64, channels: 3, background: { r: 250, g: 250, b: 250 } } }, left: 32 + (i % 200), top: 32 }])
      .png()
      .toBuffer()

  /** A run on a page that draws nothing, as `standIn` gives it, of this source's build: what it draws is written down, a one-globe frame as its number, a frame of several globes as `laid` and its number. */
  function chunkRun(name: string): { run: Any; track: Any; drawn: string[]; said: string[] } {
    const drawn: string[] = []
    const said: string[] = []
    let now = -1
    const info = { engineHash: engineHash(), seasonHashes: currentSeasonHashes(), format: 'preview', tier: 'draft', assets: 'full', standIns: [], counts: {} }
    const showcase = {
      info: () => info,
      film: () => ({ shots: cut.spans.map((s) => ({ id: s.shot.id, kind: s.shot.kind, first: s.first, last: s.last })) }),
      renderFilmFrame: (i: number) => {
        now = i
        drawn.push(String(i))
      },
      dev: { sanity: () => ({ invalid: 0 }) },
    }
    const page = {
      errors: [] as string[],
      evaluate: async (fn: (arg: unknown) => unknown, arg: unknown) => {
        ;(globalThis as Any).window = { showcase }
        return fn(arg)
      },
    }
    const session = {
      browserVersion: MADE.browser,
      page: async () => page,
      grab: async () => wide(now),
      record: (i: Any, extra: Any) => ({ engineHash: i.engineHash, seasonHashes: i.seasonHashes, format: i.format, tier: i.tier, assets: i.assets, diagnostic: '', ...MADE, ...extra }),
    }
    box.lay = (i) => {
      drawn.push(`laid ${i}`)
      return wide(i, 40)
    }
    const dir = at(name)
    fs.mkdirSync(dir, { recursive: true })
    // one frame is kept from each chunk; the tool's own list is empty where none is named, which gives its numbers no kind
    const track = makeTrack({ kind: 'film', name: 'film-b', dir, format: 'preview', tier: 'draft', fps: config.film.previewFps, keep: [142, 144] as never[] })
    return { run: new Run(session, { looks: false, say: (line: string) => said.push(line), frames: at(`${name}-frames`) }), track, drawn, said }
  }

  // The last two frames of the shot of one globe and the first two of the shot of two, at the film's preview rate.
  const chunksOf = (track: Any): Any[] => planChunks(track, [{ id: 'open', first: 140, last: 143 }, { id: 'row', first: 144, last: 147 }])

  it(
    "writes this compositor into the record of a chunk that holds frames of several globes and into the record of a frame kept from it, by the chunk's own drawing, and none into those of a chunk of one-globe frames",
    async () => {
      const { run, track, drawn } = chunkRun('written')
      const [one, several] = chunksOf(track)
      expect([one.frames, several.frames]).toEqual([[140, 142], [144, 146]])
      const made = await run.renderChunks(track, [one, several], list.frameCount)
      expect(drawn).toEqual(['140', '142', 'laid 144', 'laid 146'])
      expect(made.map((m: Any) => m.record.compositor)).toEqual([undefined, compositorHash()])
      expect('compositor' in read(`${chunkFile(track, one)}.json`)).toBe(false)
      expect(read(`${chunkFile(track, several)}.json`).compositor).toBe(compositorHash())
      expect('compositor' in read(path.join(track.dir, 'frame-142.png.json'))).toBe(false)
      expect(read(path.join(track.dir, 'frame-144.png.json')).compositor).toBe(compositorHash())
      expect(chunkRecord(chunkFile(track, one), track)).toMatchObject({ first: 140, last: 142, frames: 2 })
      expect(chunkRecord(chunkFile(track, several), track)).toMatchObject({ first: 144, last: 146, frames: 2, compositor: compositorHash() })
    },
    120000,
  )

  it(
    'draws again a chunk that holds frames of several globes and whose record names no compositor, which is of an earlier tool, and takes as they are a chunk of one-globe frames that names none and a chunk of this compositor',
    async () => {
      const { run, track, drawn, said } = chunkRun('earlier')
      const [one, several] = chunksOf(track)
      await run.renderChunks(track, [one, several], list.frameCount)
      const file = chunkFile(track, several)
      const { compositor, ...earlier } = read(`${file}.json`)
      expect(compositor).toBe(compositorHash())
      drawn.length = 0
      said.length = 0
      await run.renderChunks(track, [one, several], list.frameCount)
      expect(drawn, 'both chunks are of this checkout').toEqual([])
      write(`${file}.json`, earlier)
      expect(chunkRecord(file, track), 'the record by itself does not say which frames it holds').toEqual(earlier)
      said.length = 0
      const made = await run.renderChunks(track, [one, several], list.frameCount)
      expect(drawn).toEqual(['laid 144', 'laid 146'])
      expect(made.length).toBe(1)
      expect(read(`${file}.json`).compositor).toBe(compositorHash())
      expect(said.slice(0, 2)).toEqual([
        'chunk 144-146 (row): it holds frames of several globes and its record names no compositor, so it is drawn again',
        `chunk 140-142 (open): reused ${short(chunkFile(track, one))}`,
      ])
    },
    120000,
  )
})
