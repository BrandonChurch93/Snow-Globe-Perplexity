import { config } from '../config'
import { Rng } from '../core/rng'

export type PressClass = 'key' | 'space'

export interface Press {
  frame: number
  class: PressClass
  file: string
}

export interface OpeningPlan {
  fps: number
  frameCount: number
  seconds: number
  typing: { first: number; last: number }
  reasoning: { first: number; open: number; choose: number; last: number }
  send: number
  build: { first: number; last: number }
  steps: number[]
  keyTaps: number[]
  pointer: { enter: number; atControl: number; toLevel: number; atLevel: number; gone: number; toSend: number; atSend: number }
  menu: { full: number; fade: number; gone: number }
  lastDone: number
  pacing: { toControl: number; rest: number; menuIn: number; read: number; toLevel: number; settle: number; menuOut: number; pointerOut: number; beat: number }
}

// Ruling 335: the pointer comes in after a short lead, and the first key comes a beat after the level is settled, while
// the menu fades and the pointer leaves. Every other time of the change is the level change's own.
export const PAUSES = {
  lead: 0.2,
  toControl: 0.55,
  rest: 0.12,
  menuIn: 0.2,
  read: 0.12,
  toLevel: 0.35,
  settle: 0.2,
  menuOut: 0.16,
  pointerOut: 0.18,
  beat: 0.1,
  restOnSend: 0.22,
  sendPress: 0.65,
  beforeFirstStep: 0.6,
  doneBeforeCut: 0.4,
}

const SENTENCE_END = '.?!'

// The hand that types the prompt, in frames of the film from the first key. Every draw comes from one seeded generator, so the schedule is the same at every call.
export function typingSchedule(): Press[] {
  const y = config.intro.typing
  const r = y.rhythm
  const text = config.intro.prompt
  const rng = new Rng(y.seed)
  const within = (range: number[]): number => range[0]! + rng.int(range[1]! - range[0]! + 1)
  const last: Record<PressClass, number> = { key: -1, space: -1 }
  const out: Press[] = []
  let frame = 0
  let letters = 0
  for (let c = 0; c < text.length; c++) {
    const cls: PressClass = text[c] === ' ' ? 'space' : 'key'
    if (c > 0) {
      if (cls === 'space') frame += within(r.space)
      else if (letters === 0) frame += within(SENTENCE_END.includes(text[c - 2] ?? ' ') ? r.sentence : r.lead)
      else if (letters === 1) frame += r.second
      else frame += rng.next() < r.quick ? r.word[0]! : r.word[1]!
    }
    letters = cls === 'space' ? 0 : letters + 1
    const files = y.files[cls]
    let file = rng.int(last[cls] < 0 ? files : files - 1)
    if (last[cls] >= 0 && file >= last[cls]) file++
    last[cls] = file
    out.push({ frame: c === text.length - 1 ? frame + r.landing : frame, class: cls, file: `${cls}-${file}` })
  }
  return out
}

// Order 352, M1. A preview shows the film's frames 0, step, 2 x step and so on (tools/lib/frames.mjs, stepOf and
// planChunks), so a mark of the film is first seen in the first preview frame whose film frame is on or after it.
// This is the one way a mark at a lower rate is found. A rate the sampler refuses is refused here in the same words.
export function previewFrame(frame: number, fps: number): number {
  const step = config.film.fps / fps
  if (!Number.isInteger(step) || step < 1) throw new Error(`film.fps (${config.film.fps}) is not a whole multiple of ${fps}, so nothing at that rate shows the film's frames`)
  return Math.ceil(frame / step)
}

// The plan of the opening. At film.fps it is made from the config's times. At a lower rate it is that same plan with
// every mark put through previewFrame, so it says what a preview of the film shows and holds no time of its own.
export function openingPlan(fps: number = config.film.fps): OpeningPlan {
  const film = filmPlan()
  if (fps === film.fps) return film
  const at = (frame: number): number => previewFrame(frame, fps)
  // The last frame of a span is the one before the first frame of what follows it.
  const until = (last: number): number => at(last + 1) - 1
  const frameCount = at(film.frameCount)
  return {
    fps,
    frameCount,
    seconds: frameCount / fps,
    typing: { first: at(film.typing.first), last: until(film.typing.last) },
    reasoning: { first: at(film.reasoning.first), open: at(film.reasoning.open), choose: at(film.reasoning.choose), last: until(film.reasoning.last) },
    send: at(film.send),
    build: { first: at(film.build.first), last: until(film.build.last) },
    steps: film.steps.map(at),
    keyTaps: film.keyTaps.map(at),
    pointer: { enter: at(film.pointer.enter), atControl: at(film.pointer.atControl), toLevel: at(film.pointer.toLevel), atLevel: at(film.pointer.atLevel), gone: at(film.pointer.gone), toSend: at(film.pointer.toSend), atSend: at(film.pointer.atSend) },
    menu: { full: at(film.menu.full), fade: at(film.menu.fade), gone: at(film.menu.gone) },
    lastDone: at(film.lastDone),
    pacing: film.pacing,
  }
}

// The film's own plan, at film.fps and at no other rate. No frame of a lower rate is found here (order 352, M1).
function filmPlan(): OpeningPlan {
  const i = config.intro
  const p = PAUSES
  const presses = typingSchedule()
  const own = config.film.fps
  const typing = (presses.at(-1)!.frame + i.typing.rhythm.tail) / own
  const change = p.toControl + p.rest + p.menuIn + p.read + p.toLevel + p.rest + p.settle + p.beat
  const fixed = change + typing + p.sendPress + (i.steps.length - 1) * i.stepSeconds
  const soft = p.lead + i.pauseBeforeSendSeconds + p.beforeFirstStep + i.holdSeconds
  const k = Math.min(1, Math.max(0, (i.maxSeconds - fixed) / soft))
  const f = (s: number) => Math.round(s * own)
  const from = (s: number) => Math.ceil(s * own - 1e-6)

  const enter = f(p.lead * k) / own
  const arrive = enter + p.toControl
  const open = arrive + p.rest
  const full = open + p.menuIn
  const leave = full + p.read
  const onLevel = leave + p.toLevel
  const choose = onLevel + p.rest
  const close = choose + p.settle
  const menuGone = close + p.menuOut
  const gone = close + p.pointerOut

  const typingFirst = from(close + p.beat)
  let t = typingFirst / own
  // Each key is on the frame of the schedule as drawn, counted from the first frame of the typing.
  const keyTaps = presses.map((press) => typingFirst + press.frame)
  t += typing
  const toSend = f(t)
  t += i.pauseBeforeSendSeconds * k
  const send = f(t)
  const atSend = f(t - Math.min(p.restOnSend, i.pauseBeforeSendSeconds * k * 0.5))
  t += p.sendPress
  const buildFirst = f(t)
  t += p.beforeFirstStep * k
  const steps = i.steps.map((_, n) => f(t + n * i.stepSeconds))
  t += (i.steps.length - 1) * i.stepSeconds + i.holdSeconds * k
  const frameCount = f(t)
  return {
    fps: own,
    frameCount,
    seconds: frameCount / own,
    typing: { first: typingFirst, last: toSend - 1 },
    reasoning: { first: from(enter), open: from(open), choose: from(choose), last: from(gone) - 1 },
    send,
    build: { first: buildFirst, last: frameCount - 1 },
    steps,
    keyTaps,
    pointer: { enter: from(enter), atControl: from(arrive), toLevel: from(leave), atLevel: from(onLevel), gone: from(gone), toSend, atSend },
    menu: { full: from(full), fade: from(close), gone: from(menuGone) },
    lastDone: f(t - p.doneBeforeCut * k),
    pacing: { toControl: p.toControl, rest: p.rest, menuIn: p.menuIn, read: p.read, toLevel: p.toLevel, settle: p.settle, menuOut: p.menuOut, pointerOut: p.pointerOut, beat: p.beat },
  }
}
