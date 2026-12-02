import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../src/config'

// Every folder that the tools name under out/ is this test's own here (`rel`, tools/lib/paths.mjs), and the free disk is
// what the test says. A guard that clears a folder, as the guards did before order 574, then clears nothing of the checkout's.
const box = await vi.hoisted(async () => {
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  return { root: fs.mkdtempSync(path.join(os.tmpdir(), 'disk-guard-')), free: 1024 }
})

vi.mock('../tools/lib/paths.mjs', async (original) => {
  const real = await original<Record<string, any>>()
  const path = await import('node:path')
  return { ...real, rel: (...parts: string[]) => (parts[0] === 'out' ? path.join(box.root, ...parts) : real.rel(...parts)) }
})
vi.mock('../tools/lib/browser.mjs', async (original) => ({ ...(await original<Record<string, unknown>>()), freeDiskGb: () => box.free }))

const { tmpDir } = await import('../tools/lib/encode.mjs')
const { Run, chunkFile, chunkRecord, makeTrack, planChunks } = await import('../tools/lib/frames.mjs')
const { engineHash } = await import('../tools/lib/hashes.mjs')
const { checkDisk, currentSeasonHashes, renderBusy } = await import('../tools/lib/page.mjs')
const { rel } = await import('../tools/lib/paths.mjs')

type Any = Record<string, any>
const WORK = path.join(box.root, 'out', 'work')
const SHARED = path.join(WORK, 'frames')
const FOREIGN = path.join(SHARED, 'film-b-hd-final-0-449')
const TEMP = path.join(WORK, 'tmp')
const CACHE = path.join(WORK, 'simcache')
const CAP = config.sandbox.maxFramesOnDisk
const FLOOR = config.sandbox.minFreeDiskGb
const SHORT = FLOOR - 0.6
const MADE = { renderer: 'a renderer of this test', browser: 'A Browser 1.2' }
const size = config.formats.preview

// Nothing below runs unless the tools' own work folders are this test's: the lock of the page tool, the temporary folder
// of the encoder and the shared root of frames are each asked where they lie.
fs.mkdirSync(WORK, { recursive: true })
fs.writeFileSync(path.join(WORK, 'render.lock'), JSON.stringify({ pid: process.ppid, what: 'the guard of this test', since: '' }))
const own = rel('out', 'work') === WORK && tmpDir() === TEMP && renderBusy()?.what === 'the guard of this test' && new Run(null).framesRoot === SHARED
fs.rmSync(path.join(WORK, 'render.lock'), { force: true })
if (!own) throw new Error('the work folders that the tools name are not the folders of this test, so nothing of it is run')

/** A picture of the format's own size that is not one flat value: a chunk's drawing refuses any other. */
const wide = (i: number): Promise<Buffer> =>
  sharp({ create: { width: size.width, height: size.height, channels: 3, background: { r: i % 256, g: 80, b: 120 } } })
    .composite([{ input: { create: { width: 64, height: 64, channels: 3, background: { r: 250, g: 250, b: 250 } } }, left: 32 + (i % 200), top: 32 }])
    .png()
    .toBuffer()

/** Every file under a folder with the sha256 of its bytes: what a run left of it is held against what lay there before. */
function listing(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name)
      if (e.isDirectory()) walk(f)
      else out.push(`${path.relative(dir, f).split(path.sep).join('/')} ${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')}`)
    }
  }
  if (fs.existsSync(dir)) walk(dir)
  return out.sort()
}

/** A folder of chunk frames as another run left it: so many pictures, each a picture of its own, and the key of its run. */
async function framesOf(dir: string, count: number): Promise<void> {
  fs.mkdirSync(dir, { recursive: true })
  const small = (i: number): Promise<Buffer> => sharp({ create: { width: 16, height: 9, channels: 3, background: { r: i % 256, g: (i >> 8) % 256, b: 90 } } }).png().toBuffer()
  for (let i = 0; i < count; i++) fs.writeFileSync(path.join(dir, `${String(i).padStart(6, '0')}.png`), await small(i))
  fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify({ engineHash: 'the engine of another run' }))
}

const others = (): Record<string, string[]> => ({ frames: listing(SHARED), temp: listing(TEMP), cache: listing(CACHE) })

/** A session on a page that draws nothing, as a run takes one. `seen` is called as each frame is grabbed, with what then lies on the disk to look at. */
function standIn(seen: (index: number) => void = () => {}): { session: Any; drawn: number[] } {
  const drawn: number[] = []
  let now = -1
  const info = { engineHash: engineHash(), seasonHashes: currentSeasonHashes(), format: 'preview', tier: 'draft', assets: 'full', standIns: [], counts: {} }
  const draw = (i: number): void => {
    now = i
    drawn.push(i)
  }
  const showcase = { info: () => info, film: () => ({ shots: [{ id: 'open', kind: 'hold', first: 0, last: 100000 }] }), renderFilmFrame: draw, renderLoopFrame: draw, dev: { sanity: () => ({ invalid: 0 }) } }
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
    grab: async () => {
      seen(now)
      return wide(now)
    },
    record: (i: Any, extra: Any) => ({ engineHash: i.engineHash, seasonHashes: i.seasonHashes, format: i.format, tier: i.tier, assets: i.assets, diagnostic: '', ...MADE, ...extra }),
  }
  return { session, drawn }
}

/** The card loop's track as tools/loop.mjs makes it, in the preview format, and one range of it: two frames. */
function loopTrack(): { track: Any; chunks: Any[] } {
  const track = makeTrack({ kind: 'loop', name: 'loop', dir: rel('out', 'work', 'loop', 'preview-draft'), format: 'preview', tier: 'draft', fps: config.deliver.cardLoop.fps, keep: [0] as never[] })
  return { track, chunks: planChunks(track, [{ id: 'range', first: 0, last: 3 }]) }
}

function filmTrack(): { track: Any; chunks: Any[] } {
  const track = makeTrack({ kind: 'film', name: 'film-b', dir: rel('out', 'work', 'film', 'b-preview-draft'), format: 'preview', tier: 'draft', fps: config.film.previewFps })
  return { track, chunks: planChunks(track, [{ id: 'open', first: 0, last: 3 }]) }
}

const refusal = (run: Promise<unknown>): Promise<string> => run.then(() => 'it was done', (err: Error) => err.message)
const line = (folder: string): string => `only ${SHORT.toFixed(1)} GB of disk is free for ${folder}, under the ${FLOOR} GB of sandbox.minFreeDiskGb. This run is refused and nothing was cleared to make room: clear by hand what can be spared, and start it again.`

beforeEach(async () => {
  box.free = 1024
  for (const d of [SHARED, TEMP, CACHE, rel('out', 'work', 'loop'), rel('out', 'work', 'film')]) fs.rmSync(d, { recursive: true, force: true })
  await framesOf(FOREIGN, CAP)
  fs.mkdirSync(TEMP, { recursive: true })
  fs.writeFileSync(path.join(TEMP, 'a-join-of-another-run.mp4.new'), 'the half of a join')
  fs.mkdirSync(path.join(CACHE, 'film'), { recursive: true })
  fs.writeFileSync(path.join(CACHE, 'film', 'checkpoint-000.bin'), 'a checkpoint of the storm')
})

afterAll(() => {
  fs.rmSync(box.root, { recursive: true, force: true })
  delete (globalThis as Any).window
})

describe('a run clears no shared folder to make room: the card loop keeps to a root of its own, and a short disk is refused (order 574, must 6)', () => {
  it('lays the frames of a loop chunk in a root of the loop alone, and the frames another run left under the shared root outlive it, though they fill the cap', async () => {
    const { track, chunks } = loopTrack()
    const mine = path.join(track.dir, 'frames')
    const older = path.join(mine, 'loop-preview-draft-900-1349')
    await framesOf(older, CAP)
    const before = others()
    expect(before.frames.length).toBe(CAP + 1)
    const where: string[][] = []
    const { session, drawn } = standIn(() => where.push([fs.readdirSync(SHARED).join(', '), fs.readdirSync(mine).join(', ')]))
    const said: string[] = []
    const made = await new Run(session, { looks: false, say: (l: string) => said.push(l) }).renderChunks(track, chunks, 480)
    expect(chunks.map((c) => c.frames)).toEqual([[0, 2]])
    expect(drawn).toEqual([0, 2])
    expect(where).toEqual([
      ['film-b-hd-final-0-449', 'loop-preview-draft-0-2'],
      ['film-b-hd-final-0-449', 'loop-preview-draft-0-2'],
    ])
    expect(others()).toEqual(before)
    expect(fs.readdirSync(SHARED)).toEqual(['film-b-hd-final-0-449'])
    expect(said.filter((l) => l.startsWith('dropped'))).toEqual([`dropped frames left by other chunks to stay under sandbox.maxFramesOnDisk: ${older}`])
    expect(fs.existsSync(older)).toBe(false)
    expect(made.length).toBe(1)
    expect(chunkRecord(chunkFile(track, chunks[0]), track)).toMatchObject({ kind: 'loop', first: 0, last: 2, frames: 2 })
    expect(fs.readdirSync(mine)).toEqual([])
  }, 120000)

  it("refuses on a short disk with one line that names the folder and the free space, by the page tool's guard, and clears neither the shared frames nor the temporary files nor the checkpoints", () => {
    const before = others()
    box.free = SHORT
    let said = 'it was let through'
    try {
      checkDisk()
    } catch (err) {
      said = (err as Error).message
    }
    expect(others()).toEqual(before)
    expect(said).toBe(line(WORK))
    expect(said.split('\n').length).toBe(1)
    box.free = FLOOR
    expect(checkDisk()).toBe(FLOOR)
  })

  it('refuses a chunk on a short disk before its first frame, by the same line, and drops nothing: a chunk of a film in the shared root and a chunk of the loop in its own', async () => {
    const before = others()
    box.free = SHORT
    const film = filmTrack()
    const a = standIn()
    const ofFilm = await refusal(new Run(a.session, { looks: false, say: () => {} }).renderChunks(film.track, film.chunks, 480))
    const loop = loopTrack()
    const b = standIn()
    const ofLoop = await refusal(new Run(b.session, { looks: false, say: () => {} }).renderChunks(loop.track, loop.chunks, 480))
    expect(others()).toEqual(before)
    expect([ofFilm, ofLoop]).toEqual([line(SHARED), line(path.join(loop.track.dir, 'frames'))])
    expect([a.drawn, b.drawn]).toEqual([[], []])
    expect([fs.existsSync(chunkFile(film.track, film.chunks[0])), fs.existsSync(chunkFile(loop.track, loop.chunks[0]))]).toEqual([false, false])
  })

  it('still holds the shared root to the cap for a chunk of a film, which drops the frames that older chunks left there and says which', async () => {
    const { track, chunks } = filmTrack()
    const { session, drawn } = standIn()
    const said: string[] = []
    await new Run(session, { looks: false, say: (l: string) => said.push(l) }).renderChunks(track, chunks, 480)
    expect(drawn).toEqual([0, 2])
    expect(said.filter((l) => l.startsWith('dropped'))).toEqual([`dropped frames left by other chunks to stay under sandbox.maxFramesOnDisk: ${FOREIGN}`])
    expect(fs.readdirSync(SHARED)).toEqual([])
    expect([listing(TEMP).length, listing(CACHE).length]).toEqual([1, 1])
  }, 120000)
})
