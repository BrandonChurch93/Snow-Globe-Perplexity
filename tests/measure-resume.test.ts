import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The measure command, run again over a result it saved before. Nothing is drawn here: the session and the page are
// stand-ins that say which picture was asked for, and `out/` is a folder of this test, so the command reads and writes real
// files there and none of the build's. What it must hold, since Round 23: an M1 line of an opening still is kept only when the
// line says stage and the picture beside it lies on disk with a record that matches and says stage; that one line is measured
// again otherwise, and no other; and a line of a still that is not an opening keeps the shape it always had.
const box = vi.hoisted(() => ({ dir: '', judged: [] as unknown[], taken: [] as string[], session: null as unknown }))

vi.mock('../tools/lib/paths.mjs', async (original) => {
  const real = await original<{ rel: (...p: string[]) => string }>()
  const { join } = await import('node:path')
  return { ...real, rel: (...p: string[]) => (p[0] === 'out' ? join(box.dir, ...p) : real.rel(...p)) }
})

vi.mock('../tools/lib/page.mjs', async (original) => {
  const real = await original<Record<string, unknown>>()
  const { existsSync, readFileSync } = await import('node:fs')
  const spec = (file: string) => JSON.stringify(JSON.parse(readFileSync(`${file}.json`, 'utf8')).spec)
  return {
    ...real,
    Session: { open: async () => box.session },
    currentSeasonHashes: () => ({}),
    recordMatches: (file: string, want: { spec: unknown }) => existsSync(file) && existsSync(`${file}.json`) && spec(file) === JSON.stringify(want.spec),
  }
})

const { METHOD, judgedFile, specOf } = await import('../tools/lib/measures.mjs')

type Entry = { id: string; unit: string; kind: string; format: string; frame: number }
type Line = Record<string, unknown>

const ENGINE = 'engine-of-this-test'
const opening: Entry = { id: 'opening-typing', unit: 'film', kind: 'opening', format: 'hd', frame: 249 }
const first: Entry = { id: 'film-first', unit: 'film', kind: 'film', format: 'hd', frame: 0 }
const hook: Entry = { id: 'film-hook', unit: 'film', kind: 'film', format: 'hd', frame: 120 }
const SHAPE = ['measure', 'still', 'pass', 'value', 'threshold', 'key', 'detail', 'framed']

const line = (e: Entry, extra: Line = {}): Line => ({ measure: 'M1', still: e.id, pass: true, value: 0, threshold: 0, key: '', detail: 'as it was measured before', framed: true, ...extra })
const resultFile = () => path.join(box.dir, 'out', 'work', 'measure', 'film.json')
const json = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'))
const put = (file: string, value: unknown) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n')
}

function save(lines: Line[]) {
  put(resultFile(), { unit: 'film', tier: 'final', assets: 'full', method: METHOD, engineHash: ENGINE, seasonHashes: {}, complete: true, planned: lines.length, red: 0, lines })
}

function keep(e: Entry, extra: Line = {}) {
  const file = judgedFile(e, 'final')
  put(`${file}.json`, { spec: specOf(e, 'final'), method: METHOD, measured: { sanity: { invalid: 0, pixels: 1 }, inside: {} }, framing: null, framingFrom: 'none', ...extra })
  fs.writeFileSync(file, 'the picture kept before')
}

// cuts the record of a kept still short in the middle of a string, as a write that was stopped leaves it
function tear(e: Entry) {
  const record = `${judgedFile(e, 'final')}.json`
  const text = fs.readFileSync(record, 'utf8')
  fs.writeFileSync(record, text.slice(0, text.indexOf(`"${e.id}"`) + 6))
}

const pictureOnDisk = (e: Entry) => fs.readFileSync(judgedFile(e, 'final'), 'utf8')
const recordOnDisk = (e: Entry): Line => json(`${judgedFile(e, 'final')}.json`)

async function measure() {
  const said: string[] = []
  const log = vi.spyOn(console, 'log').mockImplementation((l: unknown) => void said.push(String(l)))
  const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
  const argv = process.argv
  process.argv = ['node', 'tools/measure.mjs', '--unit', 'film', '--tier', 'final']
  try {
    vi.resetModules()
    await import('../tools/measure.mjs')
  } finally {
    process.argv = argv
    log.mockRestore()
    exit.mockRestore()
  }
  const lines = json(resultFile()).lines as Line[]
  return { last: said.find((l) => l.startsWith('measure film:')) ?? '', lineOf: (e: Entry) => lines.find((l) => l.still === e.id) as Line, count: lines.length }
}

describe('the measure command run again over a saved result', () => {
  beforeEach(() => {
    box.dir = fs.mkdtempSync(path.join(os.tmpdir(), 'measure-resume-'))
    box.judged = [opening, first, hook]
    box.taken = []
    const got = { info: { standIns: [], counts: {} }, sanity: { invalid: 0, pixels: 1 }, inside: {}, framing: null, state: null, timings: {} }
    const page = { errors: [], evaluate: async (_fn: unknown, args?: unknown) => (args === undefined ? { judged: box.judged, parts: [], film: { swaps: [] } } : got) }
    box.session = {
      hash: ENGINE,
      browserVersion: 'none',
      page: async () => page,
      close: async () => {},
      grab: async () => (box.taken.push('canvas'), Buffer.from('the canvas')),
      grabStage: async () => (box.taken.push('stage'), Buffer.from('the stage')),
      record: (_info: unknown, extra: Line) => ({ ...extra }),
    }
  })

  afterEach(() => {
    fs.rmSync(box.dir, { recursive: true, force: true })
  })

  it('keeps every line and draws nothing when the opening line and its picture both say stage', async () => {
    save([line(opening, { picture: 'stage' }), line(first), line(hook, { picture: 'canvas' })])
    keep(opening, { picture: 'stage' })
    keep(first)
    keep(hook)
    const run = await measure()
    expect(box.taken, 'pictures taken').toEqual([])
    expect(run.last).toContain('3 of 3 lines, 0 red, 3 lines kept')
    expect(run.lineOf(opening)).toEqual(line(opening, { picture: 'stage' }))
    expect(run.lineOf(first)).toEqual(line(first))
    // a line of another kind that a run of the first mend tagged canvas is kept as it is, and is not measured again
    expect(run.lineOf(hook)).toEqual(line(hook, { picture: 'canvas' }))
  })

  it('measures an opening line again when the line does not say stage, and no other line', async () => {
    save([line(opening), line(first), line(hook)])
    keep(opening)
    keep(first)
    keep(hook)
    const run = await measure()
    expect(box.taken, 'pictures taken').toEqual(['stage'])
    expect(run.last).toContain('3 of 3 lines, 0 red, 2 lines kept')
    expect(run.lineOf(opening).picture).toBe('stage')
    expect(recordOnDisk(opening).picture).toBe('stage')
    expect(pictureOnDisk(opening)).toBe('the stage')
    expect(run.lineOf(first)).toEqual(line(first))
    expect(run.lineOf(hook)).toEqual(line(hook))
    expect(pictureOnDisk(first)).toBe('the picture kept before')
  })

  it('measures an opening line that says stage again when the picture beside it does not say stage', async () => {
    save([line(opening, { picture: 'stage' }), line(first), line(hook)])
    keep(opening)
    keep(first)
    keep(hook)
    const run = await measure()
    expect(box.taken, 'pictures taken for a line that says stage beside a picture that does not').toEqual(['stage'])
    expect(run.last).toContain('3 of 3 lines, 0 red, 2 lines kept')
    expect(recordOnDisk(opening).picture).toBe('stage')
    expect(pictureOnDisk(opening)).toBe('the stage')
    expect(run.lineOf(opening).picture).toBe('stage')
    expect(run.lineOf(first)).toEqual(line(first))
    expect(run.lineOf(hook)).toEqual(line(hook))
  })

  it('measures an opening line that says stage again when no picture lies beside it, and keeps a line of another kind without its picture', async () => {
    save([line(opening, { picture: 'stage' }), line(first), line(hook)])
    const run = await measure()
    expect(box.taken, 'pictures taken for a line that says stage with no picture on disk').toEqual(['stage'])
    expect(run.last).toContain('3 of 3 lines, 0 red, 2 lines kept')
    expect(run.lineOf(first)).toEqual(line(first))
    expect(run.lineOf(hook)).toEqual(line(hook))
    expect(fs.existsSync(judgedFile(first, 'final'))).toBe(false)
  })

  // The picture and then its record are written in place, so a write that was stopped can leave a whole picture beside a
  // record cut short. Such a record is no kept still: the command does not end on it, it draws that one still again.
  it('measures an opening line that says stage again when the record beside its picture is torn, and ends complete', async () => {
    save([line(opening, { picture: 'stage' }), line(first), line(hook)])
    keep(opening, { picture: 'stage' })
    keep(first)
    keep(hook)
    tear(opening)
    const run = await measure()
    expect(box.taken, 'pictures taken for a line that says stage beside a torn record').toEqual(['stage'])
    expect(run.last).toContain('complete · 3 of 3 lines, 0 red, 2 lines kept')
    expect(run.lineOf(opening).picture).toBe('stage')
    expect(recordOnDisk(opening).picture).toBe('stage')
    expect(recordOnDisk(opening).spec).toEqual(specOf(opening, 'final'))
    expect(pictureOnDisk(opening)).toBe('the stage')
    expect(run.lineOf(first)).toEqual(line(first))
    expect(run.lineOf(hook)).toEqual(line(hook))
    expect(pictureOnDisk(first)).toBe('the picture kept before')
    expect(pictureOnDisk(hook)).toBe('the picture kept before')
  })

  it('gives a fresh M1 line of a still that is not an opening the shape it always had', async () => {
    save([line(opening, { picture: 'stage' }), line(hook)])
    keep(opening, { picture: 'stage' })
    keep(hook)
    const run = await measure()
    expect(box.taken, 'pictures taken').toEqual(['canvas'])
    expect(run.last).toContain('3 of 3 lines, 0 red, 2 lines kept')
    expect(Object.keys(run.lineOf(first)), 'the keys of a fresh M1 line of a frame of film B').toEqual(SHAPE)
    // the still's own record goes on saying how its picture was taken
    expect(recordOnDisk(first).picture).toBe('canvas')
    expect(Object.keys(run.lineOf(opening))).toEqual([...SHAPE, 'picture'])
  })
})
