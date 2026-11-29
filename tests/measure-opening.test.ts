import { beforeEach, describe, expect, it, vi } from 'vitest'

// A still of the kind opening is the picture of the page's stage: `renderOpeningFrame` draws into the stage's own layer and
// not into the canvas, and the frames tool takes the opening from the stage. Until Round 23 the measures took it from the
// canvas, which then held its last picture or nothing: three M1 lines were measured on black pictures and the pack showed
// one frame of film B seven times as film A. Nothing is drawn here: the session and the page are stand-ins that say which
// picture was asked for, and the kept stills are a map in memory.
const kept = new Map<string, unknown>()
const written: { file: string; record: Record<string, unknown> }[] = []

vi.mock('../tools/lib/page.mjs', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  recordMatches: (file: string) => kept.has(`${file}.json`),
  writeWithRecord: (file: string, _png: unknown, record: Record<string, unknown>) => void written.push({ file, record }),
}))

vi.mock('../tools/lib/paths.mjs', async (original) => {
  const real = await original<{ readJson: (p: string) => unknown }>()
  return { ...real, readJson: (p: string) => (kept.has(p) ? kept.get(p) : real.readJson(p)) }
})

const { METHOD, drawJudged, judgedFile, keptServes } = await import('../tools/lib/measures.mjs')

type Drawn = { file: string; reused: boolean; record: Record<string, unknown> }

function stage() {
  const taken: string[] = []
  const got = { info: { standIns: [], counts: {} }, sanity: { invalid: 0, pixels: 1 }, inside: {}, framing: null, state: null, timings: {} }
  const page = { errors: [], evaluate: async () => got }
  const session = {
    grab: async () => (taken.push('canvas'), Buffer.from('canvas')),
    grabStage: async () => (taken.push('stage'), Buffer.from('stage')),
    record: (_info: unknown, extra: Record<string, unknown>) => ({ ...extra }),
  }
  const call = drawJudged as (...args: unknown[]) => Promise<Drawn>
  const draw = (entry: Record<string, unknown>) => call(session, { get: async () => page }, entry, { tier: 'final' })
  return { taken, draw }
}

const opening = { id: 'opening-typing', kind: 'opening', format: 'hd', frame: 249 }
const film = { id: 'film-hook', kind: 'film', format: 'hd', frame: 120 }
const keep = (entry: Record<string, unknown>, record: Record<string, unknown>) => kept.set(`${judgedFile(entry, 'final')}.json`, { measured: {}, method: METHOD, framingFrom: 'none', ...record })

describe('the picture a judged still is taken from', () => {
  beforeEach(() => {
    kept.clear()
    written.length = 0
  })

  it('is the stage for a still of the kind opening, and its record says so', async () => {
    const s = stage()
    const drawn = await s.draw(opening)
    expect(s.taken, 'a still of the kind opening is taken from').toEqual(['stage'])
    expect(drawn.record.picture).toBe('stage')
    expect(written.map((w) => w.record.picture)).toEqual(['stage'])
  })

  it('is the canvas for a frame of film B, and its record says so', async () => {
    const s = stage()
    const drawn = await s.draw(film)
    expect(s.taken).toEqual(['canvas'])
    expect(drawn.record.picture).toBe('canvas')
  })

  it('draws a kept opening still again when its record does not say stage', async () => {
    const s = stage()
    keep(opening, {})
    expect((await s.draw(opening)).reused, 'a kept opening still whose record names no picture is reused').toBe(false)
    keep(opening, { picture: 'canvas' })
    expect((await s.draw(opening)).reused).toBe(false)
    expect(s.taken).toEqual(['stage', 'stage'])
  })

  it('reuses a kept opening still whose record says stage', async () => {
    const s = stage()
    keep(opening, { picture: 'stage' })
    expect((await s.draw(opening)).reused).toBe(true)
    expect(s.taken).toEqual([])
  })

  it('keeps an M1 line of an opening still only when the line says stage, and every line of another kind', () => {
    const line = { measure: 'M1', still: 'opening-typing', pass: true }
    expect(keptServes(opening, line)).toBe(false)
    expect(keptServes(opening, { ...line, picture: 'stage' })).toBe(true)
    expect(keptServes(opening, undefined)).toBe(false)
    expect(keptServes(film, { measure: 'M1', still: 'film-hook', pass: true })).toBe(true)
  })

  it('still reuses a kept still of another kind whose record names no picture', async () => {
    const s = stage()
    keep(film, {})
    expect((await s.draw(film)).reused).toBe(true)
    expect(s.taken).toEqual([])
    expect(written).toEqual([])
  })
})
