import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { lazyLoop, type LoopPaths } from '../src/particles/engine/loop'

// Order 355, addition S1. The card loop drew spring over winter's particle paths when the page's maker of paths handed back
// another season's, and no check saw it: every check asked the config or cardSeason() which season the loop draws. Now the
// page says which season its loop's paths were made for, read from the paths themselves, and G14 holds it against the
// season the loop draws.

const root = path.resolve(__dirname, '..')
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')
/** Paths that carry a season, as `LoopPaths` does (`season`, the season of the engine they were made from). */
const paths = (season: string): LoopPaths => ({ season, setTime: () => undefined }) as unknown as LoopPaths

describe("the page says which season its loop's paths were made for (order 355, S1)", () => {
  it('says nothing before paths are made, and then the season the paths themselves carry', () => {
    const made: string[] = []
    const loop = lazyLoop((season) => (made.push(season), paths(season)), { first: 'spring' })
    expect(loop.madeFor).toBeNull()
    expect(made).toEqual([])
    loop.setTime(0)
    expect(loop.madeFor).toBe('spring')
    // Told another season, the paths at hand are still the ones made: the answer changes when new paths are made.
    loop.setSeason?.('fall')
    expect(loop.madeFor).toBe('spring')
    loop.setTime(0.5)
    expect(loop.madeFor).toBe('fall')
    expect(made).toEqual(['spring', 'fall'])
  })

  it('reads the paths, not the season they were asked for: paths made for another season are named', () => {
    // As the reviewer changed src/main.ts: the loop is asked for spring and its maker hands back winter's paths.
    const asked: string[] = []
    const loop = lazyLoop((season) => (asked.push(season), paths('winter')), { first: 'spring' })
    loop.setTime(0)
    expect(asked).toEqual(['spring'])
    expect(loop.madeFor).toBe('winter')
  })

  it("the page's answer is that reading, with no word of the config or of the card's season in it", () => {
    const capture = read('src/capture/showcase.ts')
    const row = capture.slice(capture.indexOf('loopPaths: () =>'), capture.indexOf('openingPlan: () =>'))
    expect(row).toContain('loopPaths: () => ({ season: loop.madeFor ?? null })')
    expect(row).not.toMatch(/cardSeason|config|loopPlan/)
    const engine = read('src/particles/engine/loop.ts')
    const lazy = engine.slice(engine.indexOf('export function lazyLoop('))
    expect(lazy).toMatch(/get madeFor\(\): string \| null \{\s*return made \? made\.paths\.season : null\s*\}/)
    // The paths carry the season of the engine they were made from.
    expect(engine).toMatch(/const season = rest\.seasonNow\b/)
    expect(engine).toMatch(/this\.season = season\b/)
  })

  it('G14 reads it after the loop is drawn, holds it against the season the loop draws and names both', () => {
    const checks = read('tools/lib/checks.mjs')
    const g14 = checks.slice(checks.indexOf('checks.G14 = {'), checks.indexOf('checks.G15 = {'))
    const drawn = g14.indexOf('window.showcase.renderLoopFrame(index, t)')
    const asked = g14.indexOf('window.showcase.dev.loopPaths')
    expect(drawn).toBeGreaterThan(0)
    expect(asked).toBeGreaterThan(drawn)
    expect(g14).toContain('the loop draws ${season} but its particle paths were made for ${made}')
    expect(g14).toMatch(/pass: d\.identical && seam\.pass && made === season\b/)
    // The season the loop draws is still the page's own word, and the tool reads no key of its own.
    expect(g14).toContain(';({ frameCount: n, season } = await page.evaluate(() => window.showcase.loop()))')
    expect(g14).not.toMatch(/cardLoop\.season|defaultSeason/)
  })
})
