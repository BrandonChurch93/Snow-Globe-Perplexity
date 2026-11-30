import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { joinCovers } from '../tools/lib/frames.mjs'
import { sameRenderer } from '../tools/lib/browser.mjs'
import { cfg, currentSeasonHashes, recordMatches } from '../tools/lib/page.mjs'
import { engineHash, fileSha } from '../tools/lib/hashes.mjs'
import { haveFfmpeg } from '../tools/lib/encode.mjs'
import { readJson } from '../tools/lib/paths.mjs'

// Order 441. The record of a joined film names the renderer that drew its chunks. Before, the join took `graphics`
// over from the first chunk and not `renderer`, so a film joined from lavapipe chunks was read as SwiftShader's and
// `npm run film -- --from-hd` refused it on a lavapipe machine as not from the current build.
// Nothing is drawn here: the chunks are stand-ins of a few frames made by ffmpeg, with records as a drawn chunk has them.
const FPS = 30
const FRAMES = 3
const CARD = 'installed browser, graphics card on'
// What tools/film.mjs asks of the 1080p film before it scales it down.
const want = { seasons: cfg.seasons, format: 'hd', tier: 'final' }

type Named = string | undefined
type Verdict = { sameRenderer: boolean; recordMatches?: boolean }

describe.skipIf(!haveFfmpeg())("the renderer's name in the record of a joined film (order 441)", () => {
  let dir = ''
  let files: string[] = []
  let seasons: unknown = null

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'join-record-'))
    seasons = currentSeasonHashes()
    files = [0, 1].map((i) => {
      const file = path.join(dir, `chunk-${i * FRAMES}-${i * FRAMES + FRAMES - 1}.mp4`)
      const made = spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=64x36:rate=${FPS}:duration=${FRAMES / FPS}`, '-frames:v', String(FRAMES), '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-bf', '0', file], { encoding: 'utf8' })
      expect(made.status, `ffmpeg could not make the stand-in chunk: ${made.stderr}`).toBe(0)
      return file
    })
  }, 60_000)

  afterAll(() => {
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  })

  const parts = (names: Named[], graphics = 'software') =>
    names.map((renderer, i) => ({
      file: files[i]!,
      first: i * FRAMES,
      last: i * FRAMES + FRAMES - 1,
      frames: FRAMES,
      record: { engineHash: engineHash(), seasonHashes: seasons, format: 'hd', tier: 'final', assets: 'full', diagnostic: '', browser: 'a stand-in browser', graphics, ...(renderer ? { renderer } : {}), machine: `stand-in ${i}`, kind: 'film', shot: 'stand-in', sha256: fileSha(files[i]!) },
    }))

  async function joined(name: string, names: Named[], graphics?: string) {
    const out = path.join(dir, `${name}.mp4`)
    const r = await joinCovers({ covers: [{ parts: parts(names, graphics) }], out, container: 'mp4', fps: FPS })
    return { out, record: readJson(`${out}.json`), returned: r.record as { renderer?: unknown } }
  }

  // The machine's renderer is named for the length of one question, and put back after it. The driver's file only has
  // to exist for lavapipe to be named, so a stand-in chunk stands for it and no machine needs Mesa for this test.
  function under<T>(renderer: 'lavapipe' | 'swiftshader', ask: () => T): T {
    const before = { SHOWCASE_RENDERER: process.env.SHOWCASE_RENDERER, SHOWCASE_LVP_ICD: process.env.SHOWCASE_LVP_ICD }
    try {
      process.env.SHOWCASE_RENDERER = renderer
      process.env.SHOWCASE_LVP_ICD = files[0]!
      return ask()
    } finally {
      for (const [k, v] of Object.entries(before)) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    }
  }
  const verdicts = (out: string, whole: boolean): { lavapipe: Verdict; swiftshader: Verdict } => {
    const one = (): Verdict => ({ sameRenderer: sameRenderer(readJson(`${out}.json`)), ...(whole ? { recordMatches: recordMatches(out, want) } : {}) })
    return { lavapipe: under('lavapipe', one), swiftshader: under('swiftshader', one) }
  }

  it('names lavapipe when every chunk names lavapipe, in the record on disk and in what the join gives back', async () => {
    const film = await joined('lavapipe', ['lavapipe', 'lavapipe'])
    expect(film.record.renderer).toBe('lavapipe')
    expect(film.returned.renderer).toBe('lavapipe')
    expect(film.record.graphics).toBe('software')
    expect(film.record.frames).toBe(2 * FRAMES)
    expect(film.record.chunks.length).toBe(2)
  })

  it('is then a film of the current build on a lavapipe machine and not on a SwiftShader machine, and the other way round', async () => {
    const lavapipe = await joined('by-lavapipe', ['lavapipe', 'lavapipe'])
    expect(verdicts(lavapipe.out, true)).toEqual({ lavapipe: { sameRenderer: true, recordMatches: true }, swiftshader: { sameRenderer: false, recordMatches: false } })
    const swiftshader = await joined('by-swiftshader', ['swiftshader', 'swiftshader'])
    expect(swiftshader.record.renderer).toBe('swiftshader')
    expect(verdicts(swiftshader.out, false)).toEqual({ lavapipe: { sameRenderer: false }, swiftshader: { sameRenderer: true } })
  })

  it('names both in a list, as machine does, when the chunks name different renderers, and then passes for neither', async () => {
    const mixed = await joined('mixed', ['lavapipe', 'swiftshader'])
    expect(mixed.record.renderer).toEqual(['lavapipe', 'swiftshader'])
    expect(mixed.record.machine).toEqual(['stand-in 0', 'stand-in 1'])
    expect(verdicts(mixed.out, true)).toEqual({ lavapipe: { sameRenderer: false, recordMatches: false }, swiftshader: { sameRenderer: false, recordMatches: false } })
    const turned = await joined('mixed-turned', ['swiftshader', 'lavapipe'])
    expect(turned.record.renderer).toEqual(['swiftshader', 'lavapipe'])
    expect(verdicts(turned.out, false)).toEqual({ lavapipe: { sameRenderer: false }, swiftshader: { sameRenderer: false } })
  })

  it('counts a software chunk from before the name was written as SwiftShader, alone and beside a lavapipe chunk', async () => {
    const old = await joined('old', [undefined, undefined])
    expect(old.record.renderer).toBe('swiftshader')
    expect(verdicts(old.out, false)).toEqual({ lavapipe: { sameRenderer: false }, swiftshader: { sameRenderer: true } })
    const beside = await joined('old-beside', [undefined, 'lavapipe'])
    expect(beside.record.renderer).toEqual(['swiftshader', 'lavapipe'])
    expect(verdicts(beside.out, false)).toEqual({ lavapipe: { sameRenderer: false }, swiftshader: { sameRenderer: false } })
  })

  it('names card for chunks an installed browser drew, which count under either renderer as the chunks themselves do', async () => {
    const card = await joined('card', ['card', 'card'], CARD)
    expect(card.record.renderer).toBe('card')
    expect(card.record.graphics).toBe(CARD)
    expect(verdicts(card.out, false)).toEqual({ lavapipe: { sameRenderer: true }, swiftshader: { sameRenderer: true } })
  })
})
