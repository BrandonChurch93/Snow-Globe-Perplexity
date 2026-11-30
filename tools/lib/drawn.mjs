import fs from 'node:fs'
import path from 'node:path'
import { rel, readJson, writeJson } from './paths.mjs'
import { sha256 } from './hashes.mjs'
import { Session, cfg, formatById } from './page.mjs'

// Order 451. An animatic that the page draws: the frames of a plan (cut/FORM.md) from the film's own cameras, at a lower
// rate than the film's. Every frame that is drawn is a frame of the film at its own number, so a take's first frame is
// the frame after the cut, and the picture between two drawn frames is the earlier one held, never one of another take.

const name = (i) => `frame-${String(i).padStart(6, '0')}.png`

export function readPlan(file) {
  const text = fs.readFileSync(path.resolve(String(file)), 'utf8')
  const plan = JSON.parse(text)
  if (typeof plan.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(plan.id)) throw new Error(`the plan in ${file} has no id of small letters, digits and hyphens`)
  return { plan, sha: sha256(JSON.stringify(plan)) }
}

export const framesDir = (plan, format, tier) => rel('out', 'work', 'animatic', `${plan.id}-${format}-${tier}`)

/** The frames to draw: every `step`th frame of the film, in passes, the coarsest first, so that a run that is stopped leaves a whole film at a lower rate. */
export function passes(list, step, coarse) {
  const all = []
  for (let i = 0; i < list.frameCount; i += step) all.push(i)
  const first = coarse && coarse > step && coarse % step === 0 ? all.filter((i) => i % coarse === 0) : all
  const shake = (i) => list.takes.find((t) => i >= t.first && i <= t.last)?.kind === 'shake'
  const rest = all.filter((i) => !first.includes(i))
  return [first, rest.filter((i) => !shake(i)), rest.filter(shake)].filter((p) => p.length)
}

export function stepProblems(list, step) {
  const out = []
  if (!Number.isInteger(step) || step < 1) return [`the step is not a whole number of frames, one or more: ${step}`]
  for (const t of list.takes) if (t.first % step !== 0) out.push(`take ${t.id} begins on frame ${t.first}, which a step of ${step} frames does not draw: its cut would not be on its beat line`)
  return out
}

/** Draws the frames that are asked and not there yet. A folder of another engine, plan, tier or format is not drawn into: its frames are another film's. */
export async function drawFrames({ plan, sha, tier, format, step, coarse, first = null, last = null, dir = framesDir(plan, format, tier), say = console.log }) {
  formatById(format)
  fs.mkdirSync(dir, { recursive: true })
  const recordFile = path.join(dir, 'frames.json')
  const session = await Session.open({ what: `animatic of the plan ${plan.id}` })
  try {
    const page = await session.page({ format })
    await page.evaluate((p) => window.showcase.dev.usePlan(p), plan)
    const { list, problems } = await page.evaluate(() => window.showcase.dev.cut())
    if (problems.length) throw new Error(`the plan's cut is not valid:\n- ${problems.join('\n- ')}`)
    const wrong = stepProblems(list, step)
    if (wrong.length) throw new Error(wrong.join('\n'))
    const info = await page.evaluate(() => window.showcase.info())
    const head = { plan: plan.id, planSha256: sha, engineHash: info.engineHash, tier, format, fps: list.fps, frameCount: list.frameCount }
    let record = fs.existsSync(recordFile) ? readJson(recordFile) : null
    if (record && JSON.stringify({ ...record, frames: undefined, list: undefined }) !== JSON.stringify(head)) throw new Error(`${path.relative(rel(), dir)} holds frames of another engine, plan, tier or format. Remove it, or name another folder with --frames.`)
    record ??= { ...head, list, frames: {} }
    const globes = list.shots.filter((s) => s.kind === 'globes')
    if (globes.length) say(`the plan holds ${globes.length === 1 ? 'the globes shot' : 'the globes shots'} ${globes.map((s) => s.id).join(', ')}: a picture of several globes cannot be drawn yet, so ${globes.length === 1 ? 'its' : 'their'} frames are left out`)
    const drawable = (i) => !globes.some((s) => i >= s.first && i <= s.last) && (first === null || i >= first) && (last === null || i <= last)
    const order = passes(list, step, coarse).map((p) => p.filter(drawable))
    const total = order.reduce((n, p) => n + p.length, 0)
    let done = 0
    let drawn = 0
    const t0 = Date.now()
    for (const [n, pass] of order.entries()) {
      for (const i of pass) {
        done++
        if (record.frames[i] && fs.existsSync(path.join(dir, name(i)))) continue
        const t = Date.now()
        await page.evaluate(([i, tier]) => window.showcase.renderFilmFrame(i, tier), [i, tier])
        const png = await session.grab(page)
        const state = await page.evaluate((i) => window.showcase.filmState(i), i)
        fs.writeFileSync(path.join(dir, name(i)), png)
        record.frames[i] = { sha256: sha256(png), seconds: Math.round((Date.now() - t) / 100) / 10, camera: state.camera.map((v) => Math.round(v * 1000) / 1000), shot: state.shot, season: state.season }
        writeJson(recordFile, record)
        drawn++
        say(`pass ${n + 1} of ${order.length}, frame ${i} (${done} of ${total}): ${record.frames[i].seconds} s, ${record.frames[i].sha256.slice(0, 16)}, ${state.shot}, ${state.season}`)
      }
    }
    if (drawn) say(`drew ${drawn} frames in ${Math.round((Date.now() - t0) / 1000)} s`)
    if (page.errors.length) say(`page messages:\n${page.errors.slice(0, 10).join('\n')}`)
    return { dir, record }
  } finally {
    await session.close()
  }
}

export { cfg, name as frameName }
