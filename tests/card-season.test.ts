import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import raw from '../config/showcase.json'
import { LoopPlayer } from '../src/app/players'
import { config } from '../src/config'
import { configProblems } from '../src/configCheck'
import { readParams } from '../src/core/params'
import type { ParticleSource } from '../src/core/stage'
import { loopPlan } from '../src/film/judged'
import { cardSeason, SourceSwitch, type LoopParticles } from '../src/film/loop'
import { cardMoment, loopMoment } from '../src/film/moments'
import { lazyLoop, LoopPaths } from '../src/particles/engine/loop'

// Order 351. The pick chose spring for the card (kit/01-FILM.md, "The card"). One function says which season the card
// shows, and everything that draws, plans, records or checks the card loop asks it.

const root = path.resolve(__dirname, '..')
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')
const walk = (dir: string, end: string): string[] =>
  fs
    .readdirSync(path.join(root, dir), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), end) : e.name.endsWith(end) ? [path.join(dir, e.name)] : []))
    .sort()

const source = (n: number): ParticleSource => ({
  count: n,
  step: 0,
  pos: new Float32Array(n * 3),
  prev: new Float32Array(n * 3),
  sizes: new Float32Array(n),
  kindOf: new Uint8Array(n),
  kinds: ['one'],
  state: new Uint8Array(n),
  liquid: new Float64Array(8),
})

const HERE = 'snow.example'

describe("the card's season (order 351)", () => {
  it('the key names the season the pick chose, and a usual visit still opens on the default season', () => {
    expect(config.deliver.cardLoop.season).toBe('spring')
    expect(config.defaultSeason).toBe('winter')
    expect(readParams('', HERE).season).toBe(config.defaultSeason)
  })

  it('one function reads the key: auto gives the default season and a name gives that name', () => {
    const of = (season: string, defaultSeason = 'winter') => ({ defaultSeason, deliver: { cardLoop: { season } } })
    expect(cardSeason(of('auto'))).toBe('winter')
    expect(cardSeason(of('auto', 'fall'))).toBe('fall')
    for (const s of config.seasons) expect(cardSeason(of(s))).toBe(s)
    expect(cardSeason()).toBe(config.deliver.cardLoop.season === 'auto' ? config.defaultSeason : config.deliver.cardLoop.season)
    expect(cardSeason()).toBe('spring')
  })

  it('the config check refuses a season that does not exist and takes auto and every season, as before', () => {
    const present = raw.keys.map((k) => k.image)
    const withSeason = (season: string): string[] => {
      const c = JSON.parse(JSON.stringify(raw)) as { deliver: { cardLoop: { season: string } } }
      c.deliver.cardLoop.season = season
      return configProblems(c, present)
    }
    expect(withSeason('autumn').join('\n')).toMatch(/deliver\.cardLoop names a season that does not exist: autumn/)
    for (const s of ['auto', ...config.seasons]) expect(withSeason(s), s).toEqual([])
  })

  it("the loop's moment carries the card's season from end to end", () => {
    for (const t of [0, 0.8, 2.4, 7.99]) {
      const m = cardMoment(t, 7)
      expect([m.season, m.from, m.to, m.change], `at ${t}`).toEqual([cardSeason(), cardSeason(), cardSeason(), 0])
      expect(m).toEqual(loopMoment(cardSeason(), t, 7))
    }
  })

  it("the loop's plan names the card's season", () => {
    expect(loopPlan().season).toBe(cardSeason())
    expect(loopPlan(30).season).toBe(cardSeason())
  })

  it("the loop's paths are made from the card's season at rest when no season is named", () => {
    const made = LoopPaths.fromRest(undefined, { fraction: 0.02 })
    expect(made.season).toBe(cardSeason())
    expect(made.timeline.startSeason).toBe(cardSeason())
    expect(LoopPaths.fromRest('fall', { fraction: 0.02 }).season).toBe('fall')
  })

  it('the live page plays the card when ?mode=loop names no season, the named season when it names one, and the default season on a usual visit', () => {
    expect(readParams('?mode=loop', HERE).season).toBe(cardSeason())
    expect(readParams('?mode=loop&season=nowhere', HERE).season).toBe(cardSeason())
    for (const s of config.seasons) expect(readParams(`?mode=loop&season=${s}`, HERE).season).toBe(s)
    for (const address of ['', '?mode=live', '?mode=autopilot', '?mode=autopilot&which=a', '?mode=probe', '?season=nowhere']) expect(readParams(address, HERE).season, address).toBe(config.defaultSeason)
    expect(readParams('?season=summer', HERE).season).toBe('summer')
  })

  it('the loop player plays the card unless it is given a season, and asks the loop for the paths of the season it plays', () => {
    const base = source(12)
    const particles = new SourceSwitch(base)
    const asked: string[] = []
    const loop: LoopParticles = { source: base, setTime: () => undefined, setSeason: (s) => void asked.push(s) }
    expect(new LoopPlayer(particles, loop).frame(0, 1).moment.season).toBe(cardSeason())
    expect(new LoopPlayer(particles, loop, 'summer').frame(0, 1).moment.season).toBe('summer')
    expect(asked).toEqual([cardSeason(), 'summer'])
    // A loop that cannot change its season (the capture page's) is played as it is.
    expect(new LoopPlayer(particles, { source: base, setTime: () => undefined }, 'fall').frame(0, 1).moment.season).toBe('fall')
  })

  it('the lazy loop makes no paths until asked, makes them for the card, and makes them again for the season it is told to play', async () => {
    const madeFor: string[] = []
    const make = (season: string): LoopPaths => {
      madeFor.push(season)
      return { ...source(3), season, setTime: () => undefined } as unknown as LoopPaths
    }
    const seasonOf = (l: LoopParticles): string => (l.source as unknown as { season: string }).season
    const loop = lazyLoop(make)
    expect(madeFor).toEqual([])
    loop.setTime(0)
    loop.setTime(1)
    expect(madeFor).toEqual([cardSeason()])
    loop.setSeason!(cardSeason())
    loop.setTime(2)
    expect(madeFor).toEqual([cardSeason()])
    loop.setSeason!('summer')
    loop.setTime(0)
    loop.setTime(1)
    expect(madeFor).toEqual([cardSeason(), 'summer'])
    expect(seasonOf(loop)).toBe('summer')

    // Where the stage has to prepare the season first, the paths at hand play on until it has, and the last season asked wins.
    madeFor.length = 0
    const done: Record<string, () => void> = {}
    const waits: Record<string, Promise<void>> = {}
    const ready = (season: string): Promise<void> => (waits[season] ??= new Promise<void>((r) => (done[season] = r)))
    const held = lazyLoop(make, { first: 'winter', ready })
    held.setTime(0)
    held.setSeason!('fall')
    held.setSeason!('summer')
    held.setTime(1)
    expect(madeFor).toEqual(['winter'])
    done.fall!()
    await waits.fall
    await Promise.resolve()
    held.setTime(2)
    expect(madeFor).toEqual(['winter'])
    done.summer!()
    await waits.summer
    await Promise.resolve()
    held.setTime(3)
    expect(madeFor).toEqual(['winter', 'summer'])
    expect(seasonOf(held)).toBe('summer')
  })

  // By source match, because these lines run only in a page with graphics: the capture page's loop (src/capture/showcase.ts),
  // the wiring of the two pages (src/main.ts) and the tools, which ask the page and read no key.
  it('no file under src or tools reads the key but the one function and the spelling check, and none draws or plans the loop with the default season', () => {
    const files = [...walk('src', '.ts'), ...walk('tools', '.mjs')]
    expect(files.length).toBeGreaterThan(100)
    const readsKey = (text: string): boolean => {
      if (/cardLoop\s*\??\.\s*season\b/.test(text)) return true
      for (const m of text.matchAll(/(?:const|let|var)\s+(\w+)\s*=\s*[\w.?!]*\bcardLoop\b\s*(?:;|\n|$)/g)) if (new RegExp(`\\b${m[1]}\\??\\.season\\b`).test(text)) return true
      return false
    }
    expect(files.filter((f) => readsKey(read(f)))).toEqual(['src/configCheck.ts', 'src/film/loop.ts'])

    // A line that names both the loop and the default season. The one function may, and so may the address's rule, which picks
    // between the two by the page's mode and is held by behaviour in the test of the live page above.
    const both = files.flatMap((f) =>
      read(f)
        .split('\n')
        .map((line, i) => ({ at: `${f}:${i + 1}`, line }))
        .filter((l) => /defaultSeason/.test(l.line) && /loop/i.test(l.line))
        .map((l) => l.at.replace(/:\d+$/, '')),
    )
    expect([...new Set(both)]).toEqual(['src/core/params.ts', 'src/film/loop.ts'])

    const capture = read('src/capture/showcase.ts')
    const around = capture.slice(capture.indexOf('const around: At'), capture.indexOf('const count = '))
    expect(around).toContain('cardMoment(')
    expect(around).not.toMatch(/defaultSeason|loopMoment\(/)
    const row = capture.slice(capture.indexOf('loopState: (i) =>'), capture.indexOf('loopPlan: () =>'))
    expect(row).toContain('season: cardSeason()')
    expect(row).not.toMatch(/defaultSeason/)
    expect(capture).toMatch(/loop\(\) \{\s*return \{ frameCount: loopFrames\(\), season: cardSeason\(\) \}/)

    // src/main.ts: the one default season left is the engine of the films and the stills on the capture page.
    const main = read('src/main.ts')
    expect(main.match(/defaultSeason/g) ?? []).toHaveLength(1)
    expect(main).toContain('const sim = new ParticleEngine({ season: config.defaultSeason, fraction })')
    expect(main.match(/lazyLoop\(/g) ?? []).toHaveLength(2)
    expect(main).not.toMatch(/LoopPaths\.fromRest\(config\./)
  })
})
