import fs from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { config } from '../src/config'
import { openingPlan, PAUSES, typingSchedule } from '../src/film/opening'
import { chainTo, fitBox, imagePixels, imagesOf, PACK_VERSION, readManifest, timingDifference, windowOf, type PackManifest } from '../src/film/openingPack'
import { SOFTWARE_FLAGS, softwareRenderer } from '../tools/lib/browser.mjs'
import { openPack, packRenderer, readPack, rendererLine, rendererProblem, PACK_RENDERER } from '../tools/lib/openingpack.mjs'

interface State {
  screen: string
  typed: number
  level: string | null
  menu: number
  sent: boolean
  pressed: boolean
  lines: number
  done: number
}

const dir = path.resolve(__dirname, '..', 'public', 'opening')
const manifestBytes = fs.readFileSync(path.join(dir, 'manifest.json'))
const bin = fs.readFileSync(path.join(dir, 'opening.bin'))
const json = (): Record<string, any> => JSON.parse(manifestBytes.toString('utf8'))
const plan = openingPlan()
const intro = config.intro
// Order 352, S1. The pack is read where the tests of the pack begin (`loadPack`, before all of them), not as this file
// loads. It was read here, and a plan whose frame count had changed stopped the file on the pack's refusal before one
// assertion of the plan or of the rhythm had run. Now those run and say what they find, and the pack's tests alone fail.
let m: PackManifest
const loadPack = (): void => {
  m = readManifest(json(), bin.length, plan)
}
const states: State[] = json().states

describe("the opening's times", () => {
  it('keeps the typing on the schedule of the config and puts a key on a frame for every character', () => {
    const presses = typingSchedule()
    expect(plan.keyTaps.length).toBe(intro.prompt.length)
    plan.keyTaps.forEach((k, n) => expect(k).toBe(plan.typing.first + presses[n]!.frame))
    expect(plan.keyTaps[0]).toBe(plan.typing.first)
    expect(plan.keyTaps.at(-1)!).toBeLessThanOrEqual(plan.typing.last)
    expect(plan.typing.last - plan.typing.first + 1).toBe(presses.at(-1)!.frame + intro.typing.rhythm.tail)
  })

  it('stays inside the longest the config allows and gives the pauses of the config their length', () => {
    expect(plan.seconds).toBeLessThanOrEqual(intro.maxSeconds)
    expect(plan.frameCount).toBe(Math.round(plan.seconds * plan.fps))
    expect(plan.send - plan.pointer.toSend).toBe(Math.round(intro.pauseBeforeSendSeconds * plan.fps))
    for (let n = 1; n < plan.steps.length; n++) expect(plan.steps[n]! - plan.steps[n - 1]!).toBe(Math.round(intro.stepSeconds * plan.fps))
    expect(plan.frameCount - plan.steps.at(-1)!).toBe(Math.round(intro.holdSeconds * plan.fps))
    expect(plan.steps.length).toBe(intro.steps.length)
  })

  it('opens on the screen at rest, sets the level before a word is typed and presses the send where the pause ends', () => {
    // Ruling 335 of kit/PROGRESS.md: the lead is shorter (it was 0.35 to 0.6 s here), so that the first press comes at or
    // before intro.firstPressBySeconds. The screen still stands at rest before the pointer comes in.
    expect(plan.reasoning.first / plan.fps).toBeGreaterThanOrEqual(0.15)
    expect(plan.reasoning.first / plan.fps).toBeLessThanOrEqual(0.25)
    expect(plan.pointer.enter).toBe(plan.reasoning.first)
    const order = [plan.pointer.enter, plan.pointer.atControl, plan.reasoning.open, plan.menu.full, plan.pointer.toLevel, plan.pointer.atLevel, plan.reasoning.choose, plan.menu.fade, plan.menu.gone, plan.pointer.gone]
    for (let n = 1; n < order.length; n++) expect(order[n]!, `time ${n} of the level change`).toBeGreaterThanOrEqual(order[n - 1]!)
    // Ruling 335: the first key no longer waits for the menu and the pointer to be gone (it stood last in the list
    // above). It comes after the level is pressed and settled, never before, while the menu fades and the pointer leaves.
    expect(plan.typing.first).toBeGreaterThan(plan.reasoning.choose)
    expect(plan.typing.first).toBeGreaterThanOrEqual(plan.menu.fade)
    expect(plan.typing.first).toBe(Math.ceil((plan.menu.fade / plan.fps + PAUSES.beat) * plan.fps - 1e-6))
    expect(plan.reasoning.last).toBe(plan.pointer.gone - 1)
    expect(plan.pointer.toSend).toBe(plan.typing.last + 1)
    expect(plan.pointer.atSend).toBeGreaterThan(plan.pointer.toSend)
    expect(plan.pointer.atSend).toBeLessThan(plan.send)
    expect((plan.pointer.atSend - plan.pointer.toSend) / plan.fps).toBeGreaterThanOrEqual(0.5)
    expect(plan.send).toBeLessThan(plan.build.first)
  })

  it('takes the pacing of the level change as the team gave it, to the hundredth of a second', () => {
    // Ruling 335: the beat before the first key is 0.1 s and counts from the end of the settle (it was 0.25 s after the
    // pointer was gone). Every other time is the one the team gave.
    expect(plan.pacing).toEqual({ toControl: 0.55, rest: 0.12, menuIn: 0.2, read: 0.12, toLevel: 0.35, settle: 0.2, menuOut: 0.16, pointerOut: 0.18, beat: 0.1 })
    for (const k of Object.keys(plan.pacing) as (keyof typeof plan.pacing)[]) expect(plan.pacing[k]).toBe(PAUSES[k])
    const s = (frames: number): number => frames / plan.fps
    expect(s(plan.pointer.atControl - plan.pointer.enter)).toBeCloseTo(PAUSES.toControl, 1)
    expect(s(plan.reasoning.open - plan.pointer.atControl)).toBeCloseTo(PAUSES.rest, 1)
    expect(s(plan.menu.full - plan.reasoning.open)).toBeCloseTo(PAUSES.menuIn, 1)
    expect(s(plan.pointer.atLevel - plan.pointer.toLevel)).toBeCloseTo(PAUSES.toLevel, 1)
    expect(s(plan.menu.gone - plan.menu.fade)).toBeCloseTo(PAUSES.menuOut, 1)
  })

  it('keeps the build screen quick: a moment before the first line, every line done before the cut', () => {
    const build = (plan.frameCount - plan.build.first) / plan.fps
    expect(build).toBeGreaterThan(4)
    expect(build).toBeLessThan(5)
    expect((plan.steps[0]! - plan.build.first) / plan.fps).toBeCloseTo(PAUSES.beforeFirstStep, 1)
    expect(plan.lastDone).toBeGreaterThan(plan.steps.at(-1)!)
    expect((plan.frameCount - plan.lastDone) / plan.fps).toBeGreaterThanOrEqual(0.35)
    expect(plan.build.last).toBe(plan.frameCount - 1)
  })
})

// Decision 330 of kit/PROGRESS.md: the prompt is typed in the bursts of a hand, about 19 characters a second in place
// of 14 evenly spaced. The times come from one schedule, drawn by a seeded generator from intro.typing, and the sound
// of each key comes from the same draws. These tests read the prompt on their own and do not use the code they guard.
describe('the hand that types the prompt (decision 330)', () => {
  const y = intro.typing
  const r = y.rhythm
  const text = intro.prompt
  const presses = typingSchedule()
  const own = config.film.fps
  type Kind = 'space' | 'lead' | 'sentence' | 'second' | 'word'
  // The kind of gap that stands before character c, from the prompt alone: the space bar, the first letter of a word
  // (after a sentence or not), the second letter of a word, any later letter. A hyphen, a dot or a comma that follows a
  // letter is a letter of its word.
  const kindOf = (c: number): Kind => {
    if (text[c] === ' ') return 'space'
    if (text[c - 1] === ' ') return '.?!'.includes(text[c - 2]!) ? 'sentence' : 'lead'
    return c === 1 || text[c - 2] === ' ' ? 'second' : 'word'
  }
  const gapBefore = (c: number): number => presses[c]!.frame - presses[c - 1]!.frame - (c === text.length - 1 ? r.landing : 0)
  const inside = (kind: Kind, gap: number): boolean => {
    if (kind === 'second') return gap === r.second
    if (kind === 'word') return gap === r.word[0] || gap === r.word[1]
    const [low, high] = r[kind]
    return Number.isInteger(gap) && gap >= low! && gap <= high!
  }

  it('gives the same schedule at every call, the one the cut list holds', () => {
    expect(presses.length).toBe(text.length)
    expect(presses[0]!.frame).toBe(0)
    for (let n = 0; n < 3; n++) expect(typingSchedule()).toEqual(presses)
    expect(openingPlan().keyTaps).toEqual(plan.keyTaps)
    expect(JSON.stringify(openingPlan(config.film.previewFps))).toBe(JSON.stringify(openingPlan(config.film.previewFps)))
    // The cut list in the repo was written on another day by the tool: every machine that runs this draws the same.
    const list = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'cut', 'CUTLIST.json'), 'utf8')) as { fps: number; opening: { cues: { cue: string; frame: number; class?: string; file?: string }[] } }
    expect(list.fps).toBe(own)
    expect(list.opening.cues.filter((c) => c.cue === 'key-tap').map((c) => ({ frame: c.frame - plan.typing.first, class: c.class, file: c.file }))).toEqual(presses)
  })

  it('draws from a generator of its own, with no clock, no date and no chance of the machine', () => {
    for (const file of ['src/film/opening.ts', 'src/core/rng.ts']) {
      const src = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8')
      expect(src, file).not.toMatch(/Math\.random|\bDate\b|performance\.|process\.hrtime/)
    }
    // Another seed is another hand, so the seed of the config is what fixes the schedule.
    const before = y.seed
    try {
      y.seed = before + 1
      expect(typingSchedule()).not.toEqual(presses)
    } finally {
      y.seed = before
    }
    expect(typingSchedule()).toEqual(presses)
  })

  it('keeps every gap inside the rule of the config', () => {
    expect(text).not.toMatch(/^ | $| {2}/)
    const seen: Record<Kind, Set<number>> = { space: new Set(), lead: new Set(), sentence: new Set(), second: new Set(), word: new Set() }
    for (let c = 1; c < text.length; c++) {
      const kind = kindOf(c)
      const gap = gapBefore(c)
      expect(inside(kind, gap), `character ${c} (${JSON.stringify(text[c])}), a ${kind} gap of ${gap} frames`).toBe(true)
      seen[kind].add(gap)
    }
    // Both lengths of a letter and of the space bar are drawn, and more than one length of the way to the next word.
    expect([...seen.word].sort((a, b) => a - b)).toEqual([...r.word])
    expect([...seen.space].sort((a, b) => a - b)).toEqual([...r.space])
    expect(seen.lead.size).toBeGreaterThan(1)
    // The last character lands the frames of the config later than its draw.
    expect(r.landing).toBeGreaterThanOrEqual(0)
    expect(presses.at(-1)!.frame - presses.at(-2)!.frame - r.landing).toBeGreaterThanOrEqual(r.word[0]!)
  })

  it('takes one breath after the first sentence, and counts the hyphen and the dot inside a word as letters of it', () => {
    const breaths = Array.from({ length: text.length }, (_, c) => c).filter((c) => c > 0 && kindOf(c) === 'sentence')
    expect(breaths.map((c) => text.slice(c - 2, c + 4))).toEqual(['. When'])
    expect(gapBefore(breaths[0]!)).toBeGreaterThanOrEqual(r.sentence[0]!)
    expect(gapBefore(breaths[0]!)).toBeLessThanOrEqual(r.sentence[1]!)
    expect(r.sentence[0]!).toBeGreaterThan(r.lead[1]!)
    for (const word of ['hyper-realistic', 'three.js.']) {
      const at = text.indexOf(word)
      expect(at, word).toBeGreaterThan(0)
      for (let c = at + 2; c < at + word.length; c++) expect(r.word, `${word}, character ${c - at}`).toContain(gapBefore(c))
    }
    // A comma ends no sentence: the word after it comes as any next word does.
    const comma = text.indexOf(', ') + 2
    expect(kindOf(comma)).toBe('lead')
    expect(gapBefore(comma)).toBeLessThanOrEqual(r.lead[1]!)
  })

  it('puts no two keys on one frame, at the rate of the film and at the rate of the preview', () => {
    const film = openingPlan(own).keyTaps
    const preview = openingPlan(config.film.previewFps).keyTaps
    for (const keys of [film, preview]) {
      expect(keys.length).toBe(text.length)
      for (let n = 1; n < keys.length; n++) expect(keys[n]!, `key ${n}`).toBeGreaterThan(keys[n - 1]!)
    }
    // At the film's rate the frames are the schedule as drawn. At the preview's rate each key is on the first frame of
    // the preview that shows it (order 352, M1): a preview shows the film's even frames, so that is the frame its time
    // falls in for a key on an even frame of the film and the next one for a key on an odd frame. This line held the
    // frame its time falls in for every key, which is one frame before the preview shows 50 of the 84.
    film.forEach((f, n) => expect(f - film[0]!).toBe(presses[n]!.frame))
    preview.forEach((f, n) => expect(f, `key ${n}`).toBe(Math.ceil(film[n]! / (own / config.film.previewFps))))
    // The smallest gap the config can draw is a whole frame of the preview, so this holds for any seed.
    expect(Math.min(r.word[0]!, r.second, r.space[0]!, r.lead[0]!, r.sentence[0]!)).toBeGreaterThanOrEqual(own / config.film.previewFps)
  })

  it('types at 18 to 21 gaps a second, where it was 14', () => {
    const gaps = text.length - 1
    const seconds = (presses.at(-1)!.frame - presses[0]!.frame) / own
    expect(gaps).toBe(83)
    expect(gaps / seconds).toBeGreaterThanOrEqual(18)
    expect(gaps / seconds).toBeLessThanOrEqual(21)
    expect((plan.keyTaps.at(-1)! - plan.keyTaps[0]!) / plan.fps).toBe(seconds)
    expect(gaps / seconds).toBeGreaterThan(14)
  })

  it('gives every key a file of its class, never one file twice in a row, and uses every file of the set', () => {
    const names = (['key', 'space'] as const).flatMap((cls) => Array.from({ length: y.files[cls] }, (_, n) => `${cls}-${n}`))
    expect(names).toEqual(['key-0', 'key-1', 'key-2', 'key-3', 'key-4', 'key-5', 'key-6', 'key-7', 'space-0', 'space-1'])
    presses.forEach((p, c) => {
      expect(p.class, `character ${c}`).toBe(text[c] === ' ' ? 'space' : 'key')
      expect(p.file.startsWith(`${p.class}-`), `character ${c}`).toBe(true)
      expect(names, `character ${c}`).toContain(p.file)
      if (c > 0) expect(p.file, `character ${c}`).not.toBe(presses[c - 1]!.file)
    })
    // Nor does a file follow itself among the presses of its own class, with the other class between them.
    for (const cls of ['key', 'space'] as const) {
      const files = presses.filter((p) => p.class === cls).map((p) => p.file)
      for (let n = 1; n < files.length; n++) expect(files[n], `${cls} press ${n}`).not.toBe(files[n - 1])
    }
    expect([...new Set(presses.map((p) => p.file))].sort()).toEqual(names)
  })

  it('moves everything after the typing earlier by what the typing saves and by what the shorter wait saves', () => {
    // The plan of decision 141 at the film's rate, 14 characters a second: its marks in frames.
    const before = { enter: 24, atControl: 57, open: 65, full: 77, toLevel: 84, atLevel: 105, choose: 112, fade: 124, firstKey: 150, lastKey: 506, toSend: 510, atSend: 545, send: 558, build: 597, steps: [633, 687, 741, 795], lastDone: 843, frameCount: 867 }
    expect(plan.fps).toBe(60)
    // Decision 330 left everything before the first key where it was. Ruling 335 then shortened the wait: the lead by
    // 12 frames, and the first key 6 frames after the settle in place of 26. So the first key is 32 frames earlier.
    expect([plan.pointer.enter, plan.reasoning.open, plan.reasoning.choose, plan.typing.first, plan.keyTaps[0]]).toEqual([12, 53, 100, 118, 118])
    const lead = before.enter - plan.pointer.enter
    const wait = before.firstKey - plan.keyTaps[0]!
    expect([lead, wait]).toEqual([12, 32])
    // Every action of the change between the lead and the beat keeps its time, to the frame.
    const marks = (q: { enter: number; atControl: number; open: number; full: number; toLevel: number; atLevel: number; choose: number; fade: number }): number[] => [q.enter, q.atControl, q.open, q.full, q.toLevel, q.atLevel, q.choose, q.fade]
    const now = marks({ enter: plan.pointer.enter, atControl: plan.pointer.atControl, open: plan.reasoning.open, full: plan.menu.full, toLevel: plan.pointer.toLevel, atLevel: plan.pointer.atLevel, choose: plan.reasoning.choose, fade: plan.menu.fade })
    expect(now).toEqual(marks(before).map((f) => f - lead))
    // The typing itself saves what decision 330 saved, and every mark after it moves by both savings.
    const typed = before.lastKey - before.firstKey - (plan.keyTaps.at(-1)! - plan.keyTaps[0]!)
    expect(typed).toBe(97)
    const saved = before.lastKey - plan.keyTaps.at(-1)!
    expect(saved).toBe(typed + wait)
    expect(plan.pointer.toSend).toBe(plan.keyTaps.at(-1)! + r.tail)
    expect([plan.pointer.toSend, plan.pointer.atSend, plan.send, plan.build.first, ...plan.steps, plan.lastDone, plan.frameCount]).toEqual([before.toSend, before.atSend, before.send, before.build, ...before.steps, before.lastDone, before.frameCount].map((f) => f - saved))
    expect(plan.send - plan.pointer.toSend).toBe(Math.round(intro.pauseBeforeSendSeconds * plan.fps))
  })

  it('presses the level control at or before 0.9 s and types the first key between 1.7 and 2.0 s, at the rate of the film and of the preview (ruling 335)', () => {
    expect(intro.firstPressBySeconds).toBe(0.9)
    expect(intro.firstKeySeconds).toEqual([1.7, 2])
    for (const fps of [own, config.film.previewFps]) {
      const q = openingPlan(fps)
      expect(q.reasoning.open / fps, `first press at ${fps} a second`).toBeLessThanOrEqual(intro.firstPressBySeconds)
      expect(q.keyTaps[0]! / fps, `first key at ${fps} a second`).toBeGreaterThanOrEqual(intro.firstKeySeconds[0]!)
      expect(q.keyTaps[0]! / fps, `first key at ${fps} a second`).toBeLessThanOrEqual(intro.firstKeySeconds[1]!)
      expect(q.keyTaps[0]).toBe(q.typing.first)
      // The order of events stays: the level change, the typing, Send, the build screen.
      expect(q.reasoning.open).toBeLessThan(q.reasoning.choose)
      expect(q.reasoning.choose).toBeLessThan(q.keyTaps[0]!)
      expect(q.keyTaps.at(-1)!).toBeLessThan(q.send)
      expect(q.send).toBeLessThan(q.build.first)
    }
    // The typing is the one of decision 330: the same presses, gaps and files, only earlier.
    expect(plan.keyTaps.map((k) => k - plan.keyTaps[0]!)).toEqual(presses.map((p) => p.frame))
    expect(plan.keyTaps.at(-1)! - plan.keyTaps[0]!).toBe(259)
  })

  it('stays under the longest the config allows with every pause at its whole length', () => {
    expect(plan.seconds).toBeLessThan(intro.maxSeconds)
    expect(plan.pointer.enter).toBe(Math.round(PAUSES.lead * plan.fps))
    expect(plan.steps[0]! - plan.build.first).toBe(Math.round(PAUSES.beforeFirstStep * plan.fps))
    expect(plan.frameCount - plan.steps.at(-1)!).toBe(Math.round(intro.holdSeconds * plan.fps))
    expect('charsPerSecond' in intro).toBe(false)
  })
})

describe('the opening pack that is committed', () => {
  beforeAll(loadPack)
  it("is the film's opening: its frame count, its rate, the hd size, under the host's share", () => {
    expect(m.version).toBe(PACK_VERSION)
    expect(m.frameCount).toBe(plan.frameCount)
    expect(m.fps).toBe(plan.fps)
    expect([m.width, m.height]).toEqual([config.formats.hd.width, config.formats.hd.height])
    expect(m.background).toMatch(/^#[0-9a-f]{6}$/)
    expect(manifestBytes.length + bin.length).toBeLessThanOrEqual(12 * 1024 * 1024)
    expect(states.length).toBe(plan.frameCount)
  })

  it('stores every picture once and reaches every frame from a whole picture', () => {
    const seen = new Set<string>()
    for (const [at, length] of m.images) {
      const key = `${at}:${length}`
      expect(seen.has(key)).toBe(false)
      seen.add(key)
    }
    expect(m.images.reduce((n, i) => n + i[1], 0)).toBe(bin.length)
    expect('key' in m.pictures[m.frames[0]!]!).toBe(true)
    for (let f = 1; f < m.frameCount; f++) expect(m.frames[f]! - m.frames[f - 1]!, `frame ${f}`).toBeGreaterThanOrEqual(0)
    for (let f = 1; f < m.frameCount; f++) expect(m.frames[f]! - m.frames[f - 1]!, `frame ${f}`).toBeLessThanOrEqual(1)
    for (let p = 0; p < m.pictures.length; p++) {
      const chain = chainTo(m.pictures, -1, p)
      expect('key' in m.pictures[chain[0]!]!, `picture ${p}`).toBe(true)
      expect(chain.at(-1)).toBe(p)
    }
  })

  it('says for every frame what the screen showed: the characters typed, the level, the menu, the send, the lines', () => {
    for (let f = 0; f < plan.frameCount; f++) {
      const s = states[f]!
      const at = `frame ${f}`
      if (f < plan.build.first) {
        expect(s.screen, at).toBe('prompt')
        expect(s.typed, at).toBe(plan.keyTaps.filter((k) => k <= f).length)
        expect(s.level, at).toBe(f < plan.reasoning.choose ? intro.reasoningFrom : intro.reasoning)
        expect(s.menu > 0, at).toBe(f >= plan.reasoning.open && f < plan.menu.gone)
        if (f >= plan.menu.full && f < plan.menu.fade) expect(s.menu, at).toBe(1)
        expect(s.sent, at).toBe(f >= plan.send)
        expect(s.lines + s.done, at).toBe(0)
      } else {
        expect(s.screen, at).toBe('build')
        expect(s.typed, at).toBe(intro.prompt.length)
        expect(s.lines, at).toBe(plan.steps.filter((k) => k <= f).length)
        expect(s.done, at).toBe(f >= plan.lastDone ? intro.steps.length : Math.max(0, s.lines - 1))
      }
    }
    expect(states[plan.send]!.pressed).toBe(true)
    expect(states[plan.frameCount - 1]!.done).toBe(intro.steps.length)
  })

  it('names no model and holds nothing of the skill but pictures', () => {
    const text = manifestBytes.toString('utf8')
    expect(text.includes(intro.model)).toBe(false)
    expect(Object.keys(json()).sort()).toEqual(['background', 'fps', 'frameCount', 'frames', 'height', 'images', 'pictures', 'states', 'version', 'width'])
    for (const [at] of m.images) expect(bin.subarray(at, at + 4).toString('latin1')).toBe('RIFF')
  })

  it('rebuilds to pictures of the ground colour at the corners, and a later frame differs from the first', async () => {
    const pack = await openPack(dir)
    const first: Buffer = await pack.frame(0)
    const typing: Buffer = await pack.frame(Math.round((plan.typing.first + plan.typing.last) / 2))
    const last: Buffer = await pack.frame(plan.frameCount - 1)
    const corner = (b: Buffer): string => `#${b.subarray(0, 3).toString('hex')}`
    for (const b of [first, typing, last]) {
      expect(b.length).toBe(m.width * m.height * 3)
      expect(corner(b)).toBe(m.background)
    }
    expect(first.equals(typing)).toBe(false)
    expect(typing.equals(last)).toBe(false)
    const again: Buffer = await pack.frame(0)
    expect(again.equals(first)).toBe(true)
  })

  it('reads the size of a stored picture from its own bytes', () => {
    const key = m.pictures[m.frames[0]!]!
    const [at, length] = m.images[imagesOf(key)[0]!]!
    expect(imagePixels(new Uint8Array(bin.buffer, bin.byteOffset + at, length), 1)).toBe(m.width * m.height)
    expect(imagePixels(new Uint8Array(40), 77)).toBe(77)
  })
})

describe("the page's reading of a pack", () => {
  beforeAll(loadPack)
  const small = (): Record<string, any> => ({ version: PACK_VERSION, width: 4, height: 2, fps: 60, frameCount: 4, background: '#ffffff', images: [[0, 10], [10, 5], [15, 5]], pictures: [{ key: 0 }, { from: 0, patches: [[1, 0, 0]] }, { from: 1, patches: [[2, 1, 1], [1, 0, 0]] }], frames: [0, 1, 1, 2], states: [] })
  const read = (change: (p: Record<string, any>) => void, bytes = 20, frames = 4): PackManifest => {
    const p = small()
    change(p)
    return readManifest(p, bytes, { frameCount: frames, fps: 60 })
  }

  it('takes a sound manifest and refuses one that is stale or damaged, in plain words', () => {
    expect(read(() => undefined).frames).toEqual([0, 1, 1, 2])
    expect(() => readManifest(null, 20, { frameCount: 4, fps: 60 })).toThrow(/not a manifest/)
    expect(() => read((p) => (p.version = 2))).toThrow(/version 2, and this build reads version 1/)
    expect(() => read(() => undefined, 20, 5)).toThrow(/holds 4 frames at 60 a second, and the film's opening is 5 frames at 60\. Make it again with npm run opening/)
    expect(() => read((p) => (p.fps = 30))).toThrow(/Make it again with npm run opening/)
    expect(() => read(() => undefined, 19)).toThrow(/do not fit its file/)
    expect(() => read((p) => (p.pictures[1].patches[0][0] = 3))).toThrow(/names a picture it does not hold/)
    expect(() => read((p) => (p.pictures[2].from = 2))).toThrow(/names a picture it does not hold/)
    expect(() => read((p) => (p.frames[3] = 3))).toThrow(/names a picture it does not hold/)
    expect(() => read((p) => delete p.background)).toThrow(/manifest is damaged/)
  })

  // Order 352, M2 a. A pack of the film's own count and rate that was drawn for another timing is refused, in one line
  // that names the first frame that differs. The states of the committed pack are moved here, never its pictures.
  it("refuses a pack of the film's count and rate whose timing is not the plan's, and names the first frame that differs", () => {
    const moved = (change: (s: State[]) => void): (() => PackManifest) => {
      const p = json()
      change(p.states)
      expect([p.frameCount, p.fps, p.states.length]).toEqual([plan.frameCount, plan.fps, plan.frameCount])
      return () => readManifest(p, bin.length, plan)
    }
    const line = (frame: number, what: string, has: unknown, wants: unknown): RegExp => new RegExp(`^the opening pack was drawn for another timing: on frame ${frame} the pack shows ${what} ${String(has)}, and the film's opening has ${what} ${String(wants)} there\\. Make it again with npm run opening\\.$`)
    expect(moved(() => undefined)().frames.length).toBe(plan.frameCount)
    // One key one frame off: the second key a frame late, then a frame early.
    const second = plan.keyTaps[1]!
    expect(moved((s) => (s[second]!.typed = 1))).toThrow(line(second, 'characters typed', 1, 2))
    expect(moved((s) => (s[second - 1]!.typed = 2))).toThrow(line(second - 1, 'characters typed', 2, 1))
    // The last key, the level's change, Send's press and the frame it is sent on, the first build frame, a step and a step done.
    const lastKey = plan.keyTaps.at(-1)!
    expect(moved((s) => (s[lastKey]!.typed = intro.prompt.length - 1))).toThrow(line(lastKey, 'characters typed', intro.prompt.length - 1, intro.prompt.length))
    expect(moved((s) => (s[plan.reasoning.choose - 1]!.level = intro.reasoning))).toThrow(line(plan.reasoning.choose - 1, 'the level', intro.reasoning, intro.reasoningFrom))
    expect(moved((s) => (s[plan.reasoning.choose]!.level = intro.reasoningFrom))).toThrow(line(plan.reasoning.choose, 'the level', intro.reasoningFrom, intro.reasoning))
    expect(moved((s) => (s[plan.send]!.sent = false))).toThrow(line(plan.send, 'sent', false, true))
    expect(moved((s) => (s[plan.send - 1]!.sent = true))).toThrow(line(plan.send - 1, 'sent', true, false))
    expect(moved((s) => (s[plan.send]!.pressed = false))).toThrow(line(plan.send, 'Send pressed', false, true))
    expect(moved((s) => (s[plan.build.first]!.screen = 'prompt'))).toThrow(line(plan.build.first, 'the screen', 'prompt', 'build'))
    expect(moved((s) => (s[plan.steps[0]!]!.lines = 0))).toThrow(line(plan.steps[0]!, 'steps on screen', 0, 1))
    expect(moved((s) => (s[plan.steps[1]!]!.done = 0))).toThrow(line(plan.steps[1]!, 'steps done', 0, 1))
    expect(moved((s) => (s[plan.lastDone - 1]!.done = intro.steps.length))).toThrow(line(plan.lastDone - 1, 'steps done', intro.steps.length, intro.steps.length - 1))
    // Two differences: the line names the first.
    expect(moved((s) => ((s[plan.send]!.sent = false), (s[second]!.typed = 1)))).toThrow(line(second, 'characters typed', 1, 2))
    // A pack that does not say what its frames showed cannot be held against the plan, and is refused for that.
    const silent = json()
    delete silent.states
    expect(() => readManifest(silent, bin.length, plan)).toThrow(/does not say what each of its \d+ frames showed, so its timing cannot be held against the film's opening\. Make it again with npm run opening\./)
    // A caller that hands only a count and a rate asks for no more than those (the small packs of the test above).
    expect(readManifest(silent, bin.length, { frameCount: plan.frameCount, fps: plan.fps }).frameCount).toBe(plan.frameCount)
  })

  // Both packs: the one the page shows, and the 3840 pack of the master where it is on the machine (out/opening-master,
  // or the folder OPENING_MASTER_DIR names). Their states are the plan's on every frame.
  it('reads the committed pack, and the 3840 pack where it is here, as the timing of the plan', () => {
    const dirs = [dir, process.env.OPENING_MASTER_DIR ?? path.resolve(__dirname, '..', 'out', 'opening-master')].filter((d) => fs.existsSync(path.join(d, 'manifest.json')) && fs.existsSync(path.join(d, 'opening.bin')))
    expect(dirs[0]).toBe(dir)
    for (const d of dirs) {
      const manifest = JSON.parse(fs.readFileSync(path.join(d, 'manifest.json'), 'utf8')) as PackManifest
      expect(manifest.states!.length, d).toBe(plan.frameCount)
      expect(timingDifference(manifest.states!, plan), d).toBeNull()
      expect(readManifest(manifest, fs.statSync(path.join(d, 'opening.bin')).size, plan).frameCount, d).toBe(plan.frameCount)
    }
  })

  it('finds the pictures to draw, in order, from the one on screen or from the last whole picture', () => {
    const p = read(() => undefined).pictures
    expect(chainTo(p, -1, 2)).toEqual([0, 1, 2])
    expect(chainTo(p, 0, 2)).toEqual([1, 2])
    expect(chainTo(p, 2, 2)).toEqual([])
    expect(chainTo(p, 2, 1)).toEqual([0, 1])
    expect(chainTo(p, 1, 0)).toEqual([0])
  })

  it('keeps in memory what the next frames need and no more than a few whole pictures', () => {
    const all = windowOf(m, chainTo(m.pictures, -1, m.frames[0]!), 0, () => 1)
    expect(all.has(imagesOf(m.pictures[m.frames[0]!]!)[0]!)).toBe(true)
    const whole = m.width * m.height
    for (const f of [0, plan.typing.first, plan.send, plan.build.first - 2, plan.steps[1]!]) {
      const chain = chainTo(m.pictures, m.frames[f]!, m.frames[Math.min(m.frameCount - 1, f + 1)]!)
      const sizes = new Map<number, number>()
      const pixels = (n: number): number => {
        const [at, length] = m.images[n]!
        const size = imagePixels(new Uint8Array(bin.buffer, bin.byteOffset + at, length), whole)
        sizes.set(n, size)
        return size
      }
      const w = windowOf(m, chain, f + 1, pixels)
      for (const q of chain) for (const n of imagesOf(m.pictures[q]!)) expect(w.has(n)).toBe(true)
      const ahead = new Set<number>()
      for (let g = f + 1; g <= Math.min(m.frameCount - 1, f + 13); g++) for (const n of imagesOf(m.pictures[m.frames[g]!]!)) ahead.add(n)
      for (const n of w) expect(ahead.has(n), `frame ${f}: image ${n} is one of the next frames`).toBe(true)
      let held = 0
      for (const n of w) held += sizes.get(n)!
      expect(held).toBeLessThanOrEqual(5 * whole)
    }
  })

  it('reads in the tools what the page reads', async () => {
    const pack = readPack(manifestBytes, bin)
    expect([pack.width, pack.height, pack.fps, pack.frameCount, pack.background]).toEqual([m.width, m.height, m.fps, m.frameCount, m.background])
    expect(fitBox(m.width * 2, m.height * 2, m.width, m.height)).toEqual({ x: 0, y: 0, w: m.width * 2, h: m.height * 2, scale: 2 })
  })
})

describe('the renderer that draws the opening', () => {
  const root = path.resolve(__dirname, '..')
  const swiftshader: string = JSON.parse(fs.readFileSync(path.join(root, 'config', 'webgl-caps.json'), 'utf8')).webgl.renderer
  const lavapipe = 'ANGLE (Mesa, Vulkan 1.4.335 (llvmpipe (LLVM 21.1.8 256 bits) (0x00000000)), llvmpipe)'
  const plain = 'the opening is drawn by SwiftShader, the renderer of the committed pack'

  it('is SwiftShader for every run that draws, and none is named for the run that only asks the page', () => {
    expect(PACK_RENDERER).toBe('swiftshader')
    for (const args of [{}, { master: true }, { stills: '0,90' }, { stills: '90', 'only-stills': true }, { skill: 'a', effort: 'b' }]) expect(packRenderer(args)).toBe('swiftshader')
    expect(packRenderer()).toBe('swiftshader')
    expect(packRenderer({ page: true })).toBe(null)
    expect(packRenderer({ help: true })).toBe(null)
  })

  it("beats SHOWCASE_RENDERER and the machine's default once the tool has named it", () => {
    const before = process.env.SHOWCASE_RENDERER
    try {
      for (const said of [undefined, 'lavapipe', 'swiftshader', 'something else']) {
        if (said === undefined) delete process.env.SHOWCASE_RENDERER
        else process.env.SHOWCASE_RENDERER = said
        process.env.SHOWCASE_RENDERER = String(packRenderer({ master: true }))
        expect(softwareRenderer().name).toBe('swiftshader')
        expect(softwareRenderer().flags).toBe(SOFTWARE_FLAGS)
        expect(softwareRenderer().env).toBe(undefined)
      }
    } finally {
      if (before === undefined) delete process.env.SHOWCASE_RENDERER
      else process.env.SHOWCASE_RENDERER = before
    }
  })

  it('says so in one line and names what it sets aside', () => {
    expect(rendererLine(undefined, undefined)).toBe(plain)
    expect(rendererLine(undefined, 'swiftshader')).toBe(plain)
    expect(rendererLine('swiftshader', 'lavapipe')).toBe(plain)
    expect(rendererLine('SwiftShader', 'lavapipe')).toBe(plain)
    expect(rendererLine(undefined, 'lavapipe')).toBe(`${plain}, whatever this machine's default is (lavapipe)`)
    expect(rendererLine('lavapipe', 'swiftshader')).toBe(`${plain}, whatever SHOWCASE_RENDERER says (lavapipe)`)
    expect(rendererLine('lavapipe', 'lavapipe')).toBe(`${plain}, whatever SHOWCASE_RENDERER says (lavapipe)`)
    expect(rendererLine('card', undefined)).toBe(`${plain}, whatever SHOWCASE_RENDERER says (card)`)
  })

  it('stops in plain words when the browser about to draw is not SwiftShader', () => {
    expect(swiftshader).toMatch(/SwiftShader/)
    expect(rendererProblem('swiftshader', swiftshader)).toBe('')
    const problems: string[] = [rendererProblem('lavapipe', lavapipe), rendererProblem('lavapipe', swiftshader), rendererProblem('swiftshader', lavapipe), rendererProblem('swiftshader', ''), rendererProblem('swiftshader', undefined)]
    expect(problems[0]).toMatch(/^the renderer is lavapipe\. The opening is drawn by SwiftShader only/)
    expect(problems[1]).toMatch(/^the renderer is lavapipe\./)
    expect(problems[2]).toMatch(/^the browser was asked for SwiftShader and answers with "ANGLE \(.*llvmpipe.*"\. The opening is drawn by SwiftShader only/)
    expect(problems[3]).toMatch(/answers with no renderer at all\./)
    expect(problems[4]).toBe(problems[3])
    for (const p of problems) {
      expect(p).toMatch(/Nothing was drawn, and the pack stays as it is$/)
      expect(p.includes('\n')).toBe(false)
    }
  })

  it('is named by the tool before its browser starts and asked of the browser before a frame is drawn, and --page is left alone', () => {
    const tool = fs.readFileSync(path.join(root, 'tools', 'opening.mjs'), 'utf8')
    const main = tool.slice(tool.indexOf('async function main()'))
    const steps = ['return checkPage()', 'rendererLine(process.env.SHOWCASE_RENDERER, pinnedBrowser().renderer)', 'process.env.SHOWCASE_RENDERER = packRenderer(args)', 'await Session.open()', 'rendererProblem(softwareRenderer().name, graphics)', 'throw new Stop(problem)', 'session.page(', 'openScreens(session']
    let last = 0
    for (const step of steps) {
      const at = main.indexOf(step)
      expect(at, step).toBeGreaterThan(last)
      expect(main.indexOf(step, at + 1), `${step}, once`).toBe(-1)
      last = at
    }
    const page = tool.slice(tool.indexOf('async function checkPage()'), tool.indexOf('async function main()'))
    expect(page.includes('await Session.open()')).toBe(true)
    expect(page.includes('SHOWCASE_RENDERER')).toBe(false)
    expect(page.includes('packRenderer')).toBe(false)
  })
})
