import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { config } from '../src/config'
import { openingCues } from '../src/film/cut'
import * as Opening from '../src/film/opening'
import { planChunks, stepOf } from '../tools/lib/frames.mjs'

// Order 352, M1. A preview of this build shows the film's even frames (tools/lib/frames.mjs: stepOf and planChunks walk
// the film's frames 0, step, 2 x step and so on). The plan of the opening at the preview's rate has to say what such a
// preview shows: a mark of the film is first seen in the first preview frame whose film frame is on or after it. Before
// this order the plan put a key in the preview frame its time falls in, so a key on an odd film frame was shown one
// preview frame after the one the plan named (50 of the 84 keys).
//
// These tests take the sampler's own function for the frames a preview shows, and the committed pack for what each of
// those frames holds. They do not use the rule they guard to find the answer.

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

const own = config.film.fps
const rate = config.film.previewFps
const step: number = stepOf(rate)
const film = Opening.openingPlan(own)
const preview = Opening.openingPlan(rate)
const previewFrame = (frame: number, fps: number): number => (Opening as unknown as { previewFrame: (frame: number, fps: number) => number }).previewFrame(frame, fps)

// The film frames a preview of the whole opening shows, in order, as the film tool plans them.
const shown: number[] = planChunks({ step, maxFrames: Number.MAX_SAFE_INTEGER }, [{ id: 'opening', first: 0, last: film.frameCount - 1 }]).flatMap((c: { frames: number[] }) => c.frames)
// The first preview frame whose film frame is on or after a mark of the film, read off that list.
const firstShown = (mark: number): number => {
  const p = shown.findIndex((f) => f >= mark)
  return p < 0 ? shown.length : p
}

const states: State[] = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'public', 'opening', 'manifest.json'), 'utf8')).states

describe("the opening's plan at the preview's rate (order 352, M1)", () => {
  it('samples the film as the film tool does: every second frame, from frame 0', () => {
    expect([own, rate, step]).toEqual([60, 30, 2])
    expect(shown.length).toBe(Math.ceil(film.frameCount / step))
    shown.forEach((f, p) => expect(f).toBe(p * step))
  })

  it("puts every mark on the first preview frame whose film frame is on or after the mark's film frame", () => {
    const marks: [string, number, number][] = [
      ['the pointer enters', film.pointer.enter, preview.pointer.enter],
      ['the pointer is on the control', film.pointer.atControl, preview.pointer.atControl],
      ['the first press of the level change', film.reasoning.open, preview.reasoning.open],
      ['the menu is full', film.menu.full, preview.menu.full],
      ['the pointer leaves for the level', film.pointer.toLevel, preview.pointer.toLevel],
      ['the pointer is on the level', film.pointer.atLevel, preview.pointer.atLevel],
      ['the second press of the level change', film.reasoning.choose, preview.reasoning.choose],
      ['the menu fades', film.menu.fade, preview.menu.fade],
      ['the menu is gone', film.menu.gone, preview.menu.gone],
      ['the pointer is gone', film.pointer.gone, preview.pointer.gone],
      ['the level change begins', film.reasoning.first, preview.reasoning.first],
      ['the typing begins', film.typing.first, preview.typing.first],
      ['the pointer leaves for Send', film.pointer.toSend, preview.pointer.toSend],
      ['the pointer is on Send', film.pointer.atSend, preview.pointer.atSend],
      ['Send', film.send, preview.send],
      ['the build screen begins', film.build.first, preview.build.first],
      ['the last step is done', film.lastDone, preview.lastDone],
      ['the frame count', film.frameCount, preview.frameCount],
      ...film.steps.map((f, n): [string, number, number] => [`step ${n}`, f, preview.steps[n]!]),
      ...film.keyTaps.map((f, n): [string, number, number] => [`key ${n}`, f, preview.keyTaps[n]!]),
    ]
    expect(marks.length).toBe(18 + config.intro.steps.length + config.intro.prompt.length)
    expect(preview.steps.length).toBe(film.steps.length)
    expect(preview.keyTaps.length).toBe(film.keyTaps.length)
    for (const [what, mark, at] of marks) {
      expect(at, `${what}, film frame ${mark}`).toBe(firstShown(mark))
      expect(previewFrame(mark, rate), `${what}, film frame ${mark}, through the one function`).toBe(firstShown(mark))
    }
    // The last frame of a span is the one before the first frame of what follows it.
    const spans: [string, number, number][] = [
      ['the level change', film.reasoning.last, preview.reasoning.last],
      ['the typing', film.typing.last, preview.typing.last],
      ['the build screen', film.build.last, preview.build.last],
    ]
    for (const [what, last, at] of spans) expect(at, `the last frame of ${what}, film frame ${last}`).toBe(firstShown(last + 1) - 1)
    // The pauses are lengths in seconds, not marks: they are the film's.
    expect(preview.pacing).toEqual(film.pacing)
    expect(preview.fps).toBe(rate)
  })

  it('keeps the frame count and the seconds: 369 frames at 30 a second, 12.3 s', () => {
    expect([film.frameCount, film.seconds]).toEqual([738, 12.3])
    expect(preview.frameCount).toBe(shown.length)
    expect([preview.frameCount, preview.seconds]).toEqual([369, 12.3])
    expect(preview.build.last).toBe(preview.frameCount - 1)
  })

  // The proof on the real thing: what the committed pack holds at the film frame a preview frame shows.
  it('names for every key the preview frame that first shows its character, and the frame before does not show it', () => {
    const odd = film.keyTaps.filter((f) => f % step !== 0).length
    expect(odd).toBe(50)
    expect(film.keyTaps.length).toBe(84)
    film.keyTaps.forEach((f, n) => {
      const p = preview.keyTaps[n]!
      expect(states[p * step]!.typed, `key ${n} of film frame ${f}: preview frame ${p} shows film frame ${p * step}`).toBe(n + 1)
      expect(states[(p - 1) * step]!.typed, `key ${n} of film frame ${f}: preview frame ${p - 1} shows film frame ${(p - 1) * step}`).toBe(n)
    })
    // The reviewer's case: the second key is on film frame 121, and the preview shows "Bu" first in its frame 61.
    expect([film.keyTaps[1], preview.keyTaps[1]]).toEqual([121, 61])
  })

  it('names for both presses of the level change and for Send the preview frame that first shows them', () => {
    const open = preview.reasoning.open
    expect(film.reasoning.open % step).toBe(1)
    expect(states[open * step]!.menu, `the first press: preview frame ${open}`).toBeGreaterThan(0)
    expect(states[(open - 1) * step]!.menu, `the first press: preview frame ${open - 1}`).toBe(0)
    const choose = preview.reasoning.choose
    expect(states[choose * step]!.level, `the second press: preview frame ${choose}`).toBe(config.intro.reasoning)
    expect(states[(choose - 1) * step]!.level, `the second press: preview frame ${choose - 1}`).toBe(config.intro.reasoningFrom)
    const send = preview.send
    expect(film.send % step).toBe(1)
    expect([states[send * step]!.sent, states[send * step]!.pressed], `Send: preview frame ${send}`).toEqual([true, true])
    expect(states[(send - 1) * step]!.sent, `Send: preview frame ${send - 1}`).toBe(false)
    // The build screen and its steps.
    expect(states[preview.build.first * step]!.screen).toBe('build')
    expect(states[(preview.build.first - 1) * step]!.screen).toBe('prompt')
    preview.steps.forEach((p, n) => {
      expect(states[p * step]!.lines, `step ${n}: preview frame ${p}`).toBe(n + 1)
      expect(states[(p - 1) * step]!.lines, `step ${n}: preview frame ${p - 1}`).toBe(n)
    })
    expect(states[preview.lastDone * step]!.done).toBe(config.intro.steps.length)
    expect(states[(preview.lastDone - 1) * step]!.done).toBe(config.intro.steps.length - 1)
  })

  it("gives the cues of the opening at the preview's rate from the film's cues, through the same function", () => {
    const round = (v: number): number => Math.round(v * 1e4) / 1e4
    const want = openingCues(own).map((c) => {
      const frame = firstShown(c.frame)
      return { ...c, frame, at: round(frame / rate) }
    })
    expect(openingCues(rate)).toEqual(want)
    expect(openingCues(rate).filter((c) => c.cue === 'key-tap').map((c) => c.frame)).toEqual(preview.keyTaps)
  })

  it('refuses a rate the sampler refuses, in one plain line', () => {
    expect(() => stepOf(25)).toThrow(/film\.fps is not a whole multiple of 25/)
    expect(() => Opening.openingPlan(25)).toThrow(/film\.fps \(60\) is not a whole multiple of 25/)
    expect(() => Opening.openingPlan(120)).toThrow(/film\.fps \(60\) is not a whole multiple of 120/)
    expect(() => openingCues(25)).toThrow(/not a whole multiple of 25/)
  })

  it("moves nothing at the film's rate: the plan and the cues are the ones the cut list in the repo holds", () => {
    const list = JSON.parse(fs.readFileSync(path.resolve(__dirname, '..', 'cut', 'CUTLIST.json'), 'utf8')) as { fps: number; opening: Record<string, unknown> }
    expect(list.fps).toBe(own)
    expect(JSON.stringify(list.opening)).toBe(JSON.stringify({ ...film, seconds: Math.round(film.seconds * 1e4) / 1e4, cues: openingCues(own) }))
    expect([film.pointer.enter, film.pointer.atControl, film.reasoning.open, film.menu.full, film.pointer.toLevel, film.pointer.atLevel, film.reasoning.choose, film.menu.fade, film.menu.gone, film.pointer.gone]).toEqual([12, 45, 53, 65, 72, 93, 100, 112, 122, 123])
    expect([film.keyTaps[0], film.keyTaps.at(-1), film.typing.last, film.pointer.toSend, film.pointer.atSend, film.send, film.build.first, ...film.steps, film.lastDone, film.build.last, film.frameCount]).toEqual([118, 377, 380, 381, 416, 429, 468, 504, 558, 612, 666, 714, 737, 738])
  })

  // Order 365, E: the tools' list of what the page gives told the old rule (a key at a lower rate in the frame its
  // time falls in). It now carries the rule of kit/01-FILM.md and of the opening's recipe.
  it("is told by the same rule in the tools' list of what the page gives", () => {
    const readme = fs.readFileSync(path.resolve(__dirname, '..', 'tools', 'README.md'), 'utf8')
    const line = readme.split('\n').find((l) => l.startsWith('| `openingPlan()` |')) ?? ''
    expect(line).toContain("the first frame of that rate whose film frame is on or after the mark's")
    expect(line).toContain('a key on an odd film frame is in the next preview frame, at most 16.7 ms after its sound begins')
    expect(line).not.toContain('time falls in')
    for (const file of [path.join('kit', '01-FILM.md'), path.join('assets-src', 'opening', 'RECIPE.md')]) {
      expect(fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'), file).toMatch(/a key on an odd film frame appears in the next preview frame, at most 16\.7 ms after its sound begins/)
    }
  })
})
