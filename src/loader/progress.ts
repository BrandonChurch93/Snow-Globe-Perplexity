/**
 * How far the load is: a fraction of real work done, and never a clock. Each part counts what it has done of what it
 * knows it must do; the whole is their weighted sum. A part never takes a lower number than it had, so the whole
 * never runs backwards, and nothing here knows the time.
 */

/**
 * What each kind of work counts for in the whole. They sum to one. Set by a load of this page on a machine that draws
 * in software, where the GPU's work is nearly all of the time, and held against a slow line, where the files are: no
 * kind is so small that its work is done with the number standing, and none so large that the others are lost in it.
 */
export const WEIGHTS = { files: 0.25, seasons: 0.55, detail: 0.03, sound: 0.04, probe: 0.13 } as const

/**
 * What the probe's share is made of: the windows of frames the governor judges, and the lists of triangles that are sent
 * again where it took another level than the one the seasons were made at (src/loader/warm.ts, `settle`). A page that
 * keeps its level has none to send: its share is whole at the reveal.
 */
export const PROBE = { judged: 0.8, settled: 0.2 } as const

/** What a season's share is made of: its set built, and its set in the GPU's hands. */
export const SEASON = { built: 0.15, given: 0.85 } as const
/** The season the page opens on is given twice: what its first picture shows, then what that picture hides (a storm, the bubble of the glass). */
export const OPENING = { sight: 0.9, hidden: 0.1 } as const
/** That season counts for this many of the others: its hand carries what all four share (the glass, the base, the table). */
export const OPENING_SEASONS = 1.5

export class Progress {
  private readonly parts = new Map<string, number>()

  constructor(private readonly seasons: readonly string[]) {}

  /** `part` has done `done` of one. A number lower than the one it had is not taken. */
  set(part: string, done: number): void {
    const v = Number.isFinite(done) ? Math.min(1, Math.max(0, done)) : 0
    if (v > (this.parts.get(part) ?? 0)) this.parts.set(part, v)
  }

  get(part: string): number {
    return this.parts.get(part) ?? 0
  }

  /** One season's share: built, and given by its hands. */
  season(season: string, opening: boolean): number {
    const given = opening ? OPENING.sight * this.get(`sight:${season}`) + OPENING.hidden * this.get(`hidden:${season}`) : this.get(`given:${season}`)
    return SEASON.built * this.get(`built:${season}`) + SEASON.given * given
  }

  fraction(opening: string): number {
    let sum = 0
    let of = 0
    for (const s of this.seasons) {
      const counts = s === opening ? OPENING_SEASONS : 1
      sum += counts * this.season(s, s === opening)
      of += counts
    }
    const seasons = of > 0 ? sum / of : 1
    const f = WEIGHTS.files * this.get('files') + WEIGHTS.seasons * seasons + WEIGHTS.detail * this.get('detail') + WEIGHTS.sound * this.get('sound') + WEIGHTS.probe * this.get('probe')
    return Math.min(1, Math.max(0, f))
  }
}

/** The number the loader shows: whole hundredths, and the hundredth only once all of it is ready. */
export const shownOf = (fraction: number, ready: boolean): number => (ready ? 100 : Math.min(99, Math.max(0, Math.floor(fraction * 100 + 1e-9))))

export interface Sized {
  path: string
  bytes: number
}

const FIRST = /\.first\.[a-z0-9]+$/i

/**
 * Every file the page fetches before it lets the visitor in, by the address it is asked under and its size: the files
 * the first picture needs and the whole ones behind them for what the page opens on (src/core/assets.ts, `early`), the
 * whole files alone for the other seasons, and the sound's.
 */
export function expectedFiles(groups: Record<string, readonly Sized[]> | undefined, seasons: readonly string[], opening: string, sound: readonly { file: string; bytes: number }[] | null, root = 'assets/'): Map<string, number> {
  const out = new Map<string, number>()
  for (const group of ['shared', ...seasons]) {
    const early = group === 'shared' || group === opening
    for (const f of groups?.[group] ?? []) if (early || !FIRST.test(f.path)) out.set(`${root}${f.path}`, f.bytes)
  }
  for (const f of sound ?? []) out.set(`audio/${f.file}`, f.bytes)
  return out
}

/** The bytes that have come of the files that are expected: none counts for more than its size, and what is not expected counts for nothing. */
export class Bytes {
  private readonly got = new Map<string, number>()
  private want = new Map<string, number>()
  private total = 0
  /** Every byte that came through, expected or not. */
  all = 0

  expect(files: Map<string, number>): void {
    this.want = files
    this.total = 0
    for (const bytes of files.values()) this.total += bytes
  }

  add(key: string, bytes: number): void {
    this.all += bytes
    this.got.set(key, (this.got.get(key) ?? 0) + bytes)
  }

  /** A file that is whole, whatever was counted of it on the way: one that came from the browser's store in one piece, or coded smaller than it is. */
  whole(key: string): void {
    const size = this.want.get(key)
    if (size !== undefined) this.got.set(key, Math.max(size, this.got.get(key) ?? 0))
  }

  get expected(): number {
    return this.total
  }

  get received(): number {
    let sum = 0
    for (const [key, size] of this.want) sum += Math.min(size, this.got.get(key) ?? 0)
    return sum
  }

  fraction(): number {
    return this.total > 0 ? this.received / this.total : 0
  }
}

/**
 * The governor's window of frames, kept beside it (src/core/quality.ts): the same frames, the same sums, so the loader
 * knows the frame at which the governor judges the page. `true` from `frame` says a window has closed.
 */
export class Frames {
  private count = 0
  private span = 0

  constructor(
    private readonly frames: number,
    private readonly spanSeconds: number,
    private readonly minFrames: number,
    private readonly longest = 1,
  ) {}

  rest(): void {
    this.count = 0
    this.span = 0
  }

  /** How much of a window is in hand, of one. */
  get done(): number {
    const byFrames = this.count / this.frames
    const bySpan = Math.min(this.span / this.spanSeconds, this.count / this.minFrames)
    return Math.min(1, Math.max(byFrames, bySpan))
  }

  frame(seconds: number): boolean {
    if (!(seconds > 0)) return false
    this.count++
    this.span += Math.min(seconds, this.longest)
    if (this.count < this.frames && !(this.span >= this.spanSeconds && this.count >= this.minFrames)) return false
    this.rest()
    return true
  }
}
