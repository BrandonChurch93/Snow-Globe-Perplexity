import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, describe, expect, it } from 'vitest'
import { engineHash } from '../tools/lib/hashes.mjs'
import { currentSeasonHashes } from '../tools/lib/page.mjs'
import { softwareRenderer } from '../tools/lib/browser.mjs'
import { framesNeeded, keepSheets, layoutsEqualTo } from '../tools/lib/sheetkept.mjs'

// A finished sheet with its matching record on disk and its frames gone: the line has nothing to draw.
// No page is opened and no frame is drawn here: the sheets are small made pictures in a folder of the system's.
type Spec = { kind: string; source: string; frames: number[]; shot?: string; motion?: string; stride?: number }
type Job = { file: string; frames: number[]; spec: Spec; done?: boolean }
type Record = { [k: string]: unknown }

describe('a finished sheet kept without its frames', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-kept-'))
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
  const LAYOUT = 'aaaaaaaaaaaaaaaa'
  const want = { format: 'preview', tier: 'review', assets: 'full', diagnostic: '', layoutHash: LAYOUT }
  const record = (spec: Spec): Record => ({ engineHash: engineHash(), seasonHashes: currentSeasonHashes(), renderer: softwareRenderer().name, format: 'preview', tier: 'review', assets: 'full', diagnostic: '', layoutHash: LAYOUT, spec, width: 40, height: 20, layout: { cols: 4 } })
  let n = 0
  const sheet = async (spec: Spec, change: (r: Record) => void = () => {}, size = { width: 40, height: 20 }): Promise<Job> => {
    const file = path.join(dir, `sheet-${++n}.jpg`)
    await sharp({ create: { ...size, channels: 3, background: '#202020' } }).jpeg().toFile(file)
    const r = record(spec)
    change(r)
    fs.writeFileSync(`${file}.json`, JSON.stringify(r))
    return { file, frames: spec.frames, spec: JSON.parse(JSON.stringify(spec)) as Spec }
  }
  const missing = (spec: Spec): Job => ({ file: path.join(dir, `none-${++n}.jpg`), frames: spec.frames, spec })
  const kinds: Spec[] = [
    { kind: 'film-overview', source: 'film', frames: [0, 300, 600] },
    { kind: 'shot', source: 'film', shot: 'spring', frames: [10, 20, 30] },
    { kind: 'motion', motion: 'move', source: 'film', shot: 'open', stride: 1, frames: [2, 4, 6] },
    { kind: 'loop', source: 'loop', frames: [0, 40, 80] },
    { kind: 'loop-seam', source: 'loop', frames: [118, 119, 0, 1] },
  ]

  it('asks for no frame of a line whose sheets are all there with matching records, for every sheet kind of the film R4 list', async () => {
    for (const spec of kinds) {
      const jobs = [await sheet(spec)]
      const before = fs.readdirSync(dir).sort()
      const kept = await keepSheets(jobs, want)
      expect(framesNeeded(jobs), spec.kind).toEqual([])
      expect(kept.map((k) => [k.file, k.reused, k.width, k.height, k.count])).toEqual([[jobs[0]!.file, true, 40, 20, spec.frames.length]])
      expect(fs.readdirSync(dir).sort()).toEqual(before)
    }
  })

  it('draws again a sheet whose record is of another engine, renderer, season, format, tier, assets, diagnostic, layout or spec', async () => {
    const spec = kinds[2]!
    const seasons = currentSeasonHashes() as { [s: string]: string }
    const first = Object.keys(seasons)[0]!
    const changes: [string, (r: Record) => void][] = [
      ['engine', (r) => (r.engineHash = '0000000000000000')],
      ['renderer', (r) => (r.renderer = softwareRenderer().name === 'lavapipe' ? 'swiftshader' : 'lavapipe')],
      ['season', (r) => (r.seasonHashes = { ...seasons, [first]: 'other' })],
      ['format', (r) => (r.format = 'hd')],
      ['tier', (r) => (r.tier = 'draft')],
      ['assets', (r) => (r.assets = 'web')],
      ['diagnostic', (r) => (r.diagnostic = 'depth')],
      ['layout', (r) => (r.layoutHash = 'bbbbbbbbbbbbbbbb')],
      ['spec', (r) => (r.spec = { ...spec, frames: [2, 4, 8] })],
    ]
    for (const [what, change] of changes) {
      const jobs = [await sheet(spec, change)]
      expect(await keepSheets(jobs, want), what).toEqual([])
      expect(framesNeeded(jobs), what).toEqual(spec.frames)
    }
  })

  it('draws again a sheet whose picture is not as wide or as high as its record says, or has other columns than asked', async () => {
    for (const size of [{ width: 41, height: 20 }, { width: 40, height: 21 }]) {
      const jobs = [await sheet(kinds[1]!, () => {}, size)]
      await keepSheets(jobs, want)
      expect(framesNeeded(jobs)).toEqual(kinds[1]!.frames)
    }
    const jobs = [await sheet(kinds[1]!)]
    await keepSheets(jobs, want, { cols: 6 })
    expect(framesNeeded(jobs)).toEqual(kinds[1]!.frames)
    expect((await keepSheets(jobs, want, { cols: 4 })).length).toBe(1)
  })

  it('keeps nothing under --force', async () => {
    const jobs = [await sheet(kinds[0]!), await sheet(kinds[1]!)]
    expect(await keepSheets(jobs, want, { force: true })).toEqual([])
    expect(framesNeeded(jobs)).toEqual([...kinds[0]!.frames, ...kinds[1]!.frames])
  })

  it('asks, in a line with kept and missing sheets, for the frames of the missing sheets and no more', async () => {
    const jobs = [await sheet(kinds[2]!), missing({ ...kinds[2]!, frames: [8, 10, 12] }), await sheet({ ...kinds[2]!, frames: [14, 16] }), missing({ ...kinds[2]!, frames: [18] })]
    const kept = await keepSheets(jobs, want)
    expect(kept.map((k) => k.order)).toEqual([0, 2])
    expect(framesNeeded(jobs)).toEqual([8, 10, 12, 18])
  })

  it('keeps a sheet of the app as before: no tier is asked of a source that has none', async () => {
    const spec: Spec = { kind: 'app', source: 'app-shake-winter-spring-high', frames: [0, 1, 2] }
    const jobs = [await sheet(spec, (r) => (r.tier = ''))]
    expect((await keepSheets(jobs, { ...want, tier: undefined })).length).toBe(1)
    expect(framesNeeded(jobs)).toEqual([])
    const other = [await sheet(spec, (r) => ((r.tier = ''), (r.layoutHash = 'bbbbbbbbbbbbbbbb')))]
    expect(await keepSheets(other, { ...want, tier: undefined })).toEqual([])
  })

  it('takes a sheet of an earlier layout hash only where the table names it as equal to the one of today', async () => {
    const table = { [LAYOUT]: ['cccccccccccccccc'] }
    expect(layoutsEqualTo(LAYOUT, table)).toEqual([LAYOUT, 'cccccccccccccccc'])
    expect(layoutsEqualTo('dddddddddddddddd', table)).toEqual(['dddddddddddddddd'])
    const named = [await sheet(kinds[3]!, (r) => (r.layoutHash = 'cccccccccccccccc'))]
    expect((await keepSheets(named, want, { table })).length).toBe(1)
    const unnamed = [await sheet(kinds[3]!, (r) => (r.layoutHash = 'bbbbbbbbbbbbbbbb'))]
    expect(await keepSheets(unnamed, want, { table })).toEqual([])
    const later = [await sheet(kinds[3]!, (r) => (r.layoutHash = 'cccccccccccccccc'))]
    expect(await keepSheets(later, { ...want, layoutHash: 'dddddddddddddddd' }, { table })).toEqual([])
  })
})
