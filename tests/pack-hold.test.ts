import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { openingPlan } from '../src/film/opening'
import { readManifest } from '../src/film/openingPack'
import { holdPackTiming } from '../tools/lib/packcheck.mjs'
import { openingPack } from '../tools/lib/master.mjs'

// Order 352, M2 a, in the tools. The master of the opening takes the frames of the 3840 pack with the tools' own reader
// (tools/lib/openingpack.mjs), which knows no plan, so `npm run master -- --what opening` first puts the pack's manifest
// through the page's own reader (tools/lib/packcheck.mjs). These tests hold that: the committed pack passes, and a pack
// of the same count and rate with one key one frame off is refused in the page's own words, before a frame is taken.
type State = { typed: number }
type Manifest = { frameCount: number; fps: number; states?: State[] }

describe("a tool's hold of a pack's timing (order 352, M2 a)", () => {
  const committed = path.join(process.cwd(), 'public', 'opening')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-hold-'))
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))
  const reader = { readManifest, plan: openingPlan() }
  const pack = (name: string, change: (m: Manifest) => void): string => {
    const d = path.join(dir, name)
    fs.mkdirSync(d, { recursive: true })
    const m = JSON.parse(fs.readFileSync(path.join(committed, 'manifest.json'), 'utf8')) as Manifest
    change(m)
    fs.writeFileSync(path.join(d, 'manifest.json'), JSON.stringify(m))
    fs.copyFileSync(path.join(committed, 'opening.bin'), path.join(d, 'opening.bin'))
    return d
  }

  it('passes the committed pack, with the reader handed in and with the one it loads from the source', async () => {
    await expect(holdPackTiming(committed, reader)).resolves.toBeUndefined()
    await expect(holdPackTiming(committed)).resolves.toBeUndefined()
  }, 120_000)

  it("refuses a pack of the film's count and rate with one key one frame off, in the page's own words", async () => {
    const plan = openingPlan()
    const key = plan.keyTaps[11]!
    const late = pack('late', (m) => {
      // Key 12 one frame late: on its frame the pack still shows eleven characters.
      m.states![key]!.typed = 11
    })
    const line = `the opening pack was drawn for another timing: on frame ${key} the pack shows characters typed 11, and the film's opening has characters typed 12 there. Make it again with npm run opening.`
    await expect(holdPackTiming(late, reader)).rejects.toThrow(line)
    await expect(holdPackTiming(late)).rejects.toThrow(line)
    // The count and the rate are the film's, so nothing else would have told.
    const m = JSON.parse(fs.readFileSync(path.join(late, 'manifest.json'), 'utf8')) as Manifest
    expect([m.frameCount, m.fps]).toEqual([plan.frameCount, plan.fps])
  }, 120_000)

  it('refuses a pack that does not say what its frames showed, a pack of another count, and a folder with no pack', async () => {
    const mute = pack('mute', (m) => {
      delete m.states
    })
    await expect(holdPackTiming(mute, reader)).rejects.toThrow(/does not say what each of its \d+ frames showed/)
    const short = pack('short', (m) => {
      m.frameCount -= 1
    })
    await expect(holdPackTiming(short, reader)).rejects.toThrow(/the opening pack holds \d+ frames at 60 a second, and the film's opening is \d+ frames at 60/)
    await expect(holdPackTiming(path.join(dir, 'none'), reader)).rejects.toThrow(/there is no opening pack in/)
    fs.writeFileSync(path.join(mute, 'manifest.json'), '{')
    await expect(holdPackTiming(mute, reader)).rejects.toThrow(/manifest is not JSON/)
  })

  it('is held by the master before it takes a frame of the pack', () => {
    const tool = fs.readFileSync(path.join(process.cwd(), 'tools', 'master.mjs'), 'utf8')
    const opened = tool.indexOf('await openingPack(')
    const heldAt = tool.indexOf('await holdPackTiming(')
    const taken = tool.indexOf("graphics: 'none, the pictures come from the opening pack'")
    expect(opened).toBeGreaterThan(-1)
    expect(heldAt).toBeGreaterThan(opened)
    expect(taken).toBeGreaterThan(heldAt)
  })

  // Order 365, F: the master holds the manifest the pack it opened takes its frames from. A folder whose manifest is
  // put right between the opening and the hold no longer passes for the pack that was opened.
  it('holds the manifest an opened pack takes its frames from, not the file read a second time', async () => {
    const plan = openingPlan()
    const key = plan.keyTaps[11]!
    const swapped = pack('swapped', (m) => {
      m.states![key]!.typed = 11
    })
    const line = `the opening pack was drawn for another timing: on frame ${key} the pack shows characters typed 11, and the film's opening has characters typed 12 there. Make it again with npm run opening.`
    const opened = await openingPack(swapped)
    fs.copyFileSync(path.join(committed, 'manifest.json'), path.join(swapped, 'manifest.json'))
    await expect(holdPackTiming(swapped, reader)).resolves.toBeUndefined()
    await expect(holdPackTiming(opened, reader)).rejects.toThrow(line)
    await expect(holdPackTiming(opened)).rejects.toThrow(line)
    // The committed pack, opened, passes; and what gives no manifest is refused in one line.
    await expect(holdPackTiming(await openingPack(committed), reader)).resolves.toBeUndefined()
    await expect(holdPackTiming({ width: 4, height: 2 }, reader)).rejects.toThrow('the opening pack that was opened does not give its manifest, so its timing cannot be held')
    const tool = fs.readFileSync(path.join(process.cwd(), 'tools', 'master.mjs'), 'utf8')
    expect(tool).toContain('await holdPackTiming(pack)')
    expect(tool).not.toContain('await holdPackTiming(packDir)')
  }, 120_000)
})
