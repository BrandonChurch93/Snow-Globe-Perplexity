import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawnSync } from 'node:child_process'
import sharp from 'sharp'
import { parseArgs, readJson, rel, writeJson } from './lib/paths.mjs'
import { Session, cfg, formatById, refuseFlat } from './lib/page.mjs'
import { engineHash } from './lib/hashes.mjs'
import { bodyColours, cameraOf, laid, mixCamera } from './lib/globes.mjs'
import { trialNear } from './lib/globes-near.mjs'
import { drawnWith, shotLayout } from './lib/globes-shot.mjs'
import { compositorHash } from './lib/globes-hash.mjs'

// Several globes in one picture (order 450, a trial): npm run globes -- --layout cut/globes/<name>.json
// or, for a `globes` shot written in the cut's form (cut/FORM.md of order 451): --shot <plan or shot>.json [--pick <shot id>]
// A layout names the one camera, and each globe's season, place on the table and state or take. The page draws every globe
// by itself from that camera (window.showcase.dev.placed), and the pictures are laid together here (tools/lib/globes.mjs).
// --tier, --format: as the stills. --frames a-b: of a layout that moves, these frames only. --fps: its pictures a second
// (a whole part of film.fps; the preview's without it). --soft: how wide two globes'
// parts pass into one another, in ball radii. --bodies no: lay the parts together by their shares alone. --room <season>:
// every globe stands in that season's room (wall, table tint, mirrored lights), with its own season's lamps, or with
// --lamps room the room's lamps too; --room own: each in its own season's room. --soften 1: a globe far out of focus is
// softened by half the gap between the copies the lens's few places leave of it. --even yes|no: the room's wide light is
// made one for all the pictures (tools/lib/globes.mjs); without the flag it is where a globe of the layout is shaken,
// because under the cover of its change a globe's glow lies on the whole of its own picture.
// A shot is drawn by its rules (shotRules of tools/lib/globes-shot.mjs: its room, and from it the lamps, the joins, the
// softening and the wide light); on a shot these flags are for a trial.

const args = parseArgs(process.argv.slice(2))
const shot = args.shot && args.shot !== true ? shotLayout(readJson(path.resolve(String(args.shot))), args.pick && args.pick !== true ? String(args.pick) : '') : null
if (!shot && (!args.layout || args.layout === true)) throw new Error('give a layout: --layout cut/globes/<name>.json, or a shot: --shot <file>.json')
const layout = shot ? shot.layout : readJson(path.resolve(String(args.layout)))
const id = layout.id ?? path.basename(String(args.layout), '.json')
const tier = String(args.tier ?? layout.tier ?? 'review')
const format = formatById(String(args.format ?? layout.format ?? cfg.formats.hd.id))
const { softness, soften, even, room, lamps } = drawnWith(args, layout)
const withBodies = args.bodies !== 'no'
const inRoom = room ? { room, lamps } : {}
const name = `${id}${args.room && args.room !== true ? (room ? `-room-${room}` : '-room-own') : ''}${args.lamps && args.lamps !== true ? `-lamps-${lamps}` : ''}${args.soften !== undefined && soften > 0 ? '-soften' : ''}${args.even !== undefined ? (even ? '-even' : '-uneven') : ''}${layout.motion && args.fps !== undefined ? `-${Number(args.fps)}fps` : ''}`
const work = rel('out', 'work', 'globes')
const cache = path.join(work, 'cache')
fs.mkdirSync(cache, { recursive: true })
const { width, height } = format
const motion = layout.motion ?? null
const fps = motion ? Number(args.fps ?? motion.fps ?? cfg.film.previewFps) : 0
const every = motion ? Math.round(cfg.film.fps / fps) : 1
const frameCount = motion ? Math.round(motion.seconds * fps) : 1
const ease = (t) => (motion?.ease === 'none' ? t : t * t * (3 - 2 * t))
const cameraFrom = shot ? shot.cameraAt(0) : cameraOf(layout.camera, layout.globes)
const cameraTo = shot ? (shot.moves ? shot.cameraAt(shot.filmFrames - 1) : null) : layout.cameraTo ? cameraOf(layout.cameraTo, layout.globes) : null
const shutterShare = cfg.film.shutterDegrees / 360 / every
const cameraAt = (f) => (shot ? shot.cameraAt(f * every) : cameraTo ? mixCamera(cameraFrom, cameraTo, ease(Math.min(1, Math.max(0, f / Math.max(1, frameCount - 1))))) : cameraFrom)
const near = await trialNear({ id, globes: layout.globes, frames: motion ? Math.round(motion.seconds * cfg.film.fps) : null, cameraAt: (filmFrame) => cameraAt(filmFrame / every) })
if (near.length) throw new Error(near.join('\n'))

const keyOf = (o) => crypto.createHash('sha1').update(JSON.stringify(o)).digest('hex').slice(0, 20)

// The render's lock is taken when a picture has to be drawn, not to lay kept pictures together.
const hash = engineHash()
let session = null
let page = null
let info = null
let body = null

async function drawn(call, kind, diag) {
  const key = keyOf({ engine: hash, format: format.id, call, kind, diag })
  const file = path.join(cache, `${key}.png`)
  const kept = args.force !== true && fs.existsSync(file) && fs.existsSync(`${file}.json`) ? readJson(`${file}.json`) : null
  // A kept picture of the parts carries the body's colours as the compositor read them: with another compositor it is drawn again.
  if (kept && (!diag || kept.compositor === compositorHash())) return { png: fs.readFileSync(file), record: kept, reused: true }
  session ??= await Session.open()
  page ??= await session.page({ format: format.id, assets: 'full' })
  const t0 = Date.now()
  const r = await page.evaluate(
    async ({ call, kind, diag, format }) => {
      const sc = window.showcase
      await sc.setFormat(format)
      sc.setDiagnostic(diag || 'none')
      const before = sc.dev.timings()
      let state = null
      try {
        state = kind === 'frame' ? await sc.dev.placed.frame(call) : await sc.dev.placed.still(call)
      } finally {
        sc.setDiagnostic('none')
      }
      const after = sc.dev.timings()
      return { info: sc.info(), state, parts: sc.dev.parts(), timings: { simMs: after.simMs - before.simMs, drawMs: after.drawMs - before.drawMs, samples: after.samples - before.samples, steps: after.steps - before.steps } }
    },
    { call, kind, diag, format: format.id },
  )
  const png = await session.grab(page)
  if (!diag) await refuseFlat(png, `a globe of ${id}`)
  info = r.info
  body ??= bodyColours(r.parts)
  const record = { seconds: (Date.now() - t0) / 1000, timings: r.timings, state: r.state, body, engineHash: r.info.engineHash, tier: r.info.tier, format: r.info.format, call, ...(diag ? { compositor: compositorHash() } : {}) }
  fs.writeFileSync(file, png)
  writeJson(`${file}.json`, record)
  return { png, record, reused: false }
}

async function frame(f) {
  const camera = cameraAt(f)
  const cameraEnd = cameraTo ? cameraAt(f + shutterShare) : null
  const pictures = []
  const perGlobe = []
  for (let k = 0; k < layout.globes.length; k++) {
    const g = layout.globes[k]
    const salt = layout.salt ?? (motion ? f * every + 1 : 0)
    const call = motion
      ? { take: g.take ?? { from: g.season, holdSeconds: 1e6 }, frame: f * every, at: g.at, camera, ...(cameraEnd ? { cameraEnd } : {}), tier, salt, ...inRoom }
      : { season: g.season, state: g.state ?? 'rest', at: g.at, camera, tier, salt, ...inRoom }
    const kind = motion ? 'frame' : 'still'
    const p = await drawn(call, kind, '')
    let parts = null
    if (withBodies) {
      const m = await drawn({ ...call, tier: 'draft' }, kind, 'ids')
      parts = { parts: m.png, body: m.record.body }
    }
    pictures.push({ png: p.png, samples: p.record.timings?.samples ?? 1, ...parts })
    perGlobe.push({ globe: k, season: g.season ?? g.take?.from, reused: p.reused, seconds: p.record.seconds, timings: p.record.timings, state: p.record.state })
  }
  const out = await laid({ globes: layout.globes, camera, width, height, softness, soften, even, drawn: pictures, what: motion ? `frame ${f} of ${id}` : `the picture of ${id}` })
  return { png: out.png, perGlobe, camera, figures: out.figures, share: out.share }
}

const range = (() => {
  if (!motion) return [0, 0]
  if (args.frames && args.frames !== true) {
    const [a, b] = String(args.frames).split('-').map(Number)
    return [a, b ?? a]
  }
  return [0, frameCount - 1]
})()

try {
  const t0 = Date.now()
  if (!motion) {
    const r = await frame(0)
    const out = args.out && args.out !== true ? path.resolve(String(args.out)) : path.join(work, `${name}-${format.id}-${tier}.png`)
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, r.png)
    for (let k = 0; k < r.share.length; k++) {
      const grey = Buffer.alloc(width * height)
      for (let i = 0; i < width * height; i++) grey[i] = Math.round(r.share[k][i] * 255)
      await sharp(grey, { raw: { width, height, channels: 1 } }).png().toFile(out.replace(/\.png$/, `-share-${k}.png`))
    }
    writeJson(`${out}.json`, {
      id,
      layout,
      tier,
      format: format.id,
      camera: r.camera,
      softness,
      room: room ?? 'own',
      lamps,
      soften,
      even,
      bodies: withBodies,
      figures: r.figures.map((f) => ({ centre: f.centre, foot: f.foot, radiusPx: f.radius, depthMm: f.depth, blurPx: f.blurPx })),
      globes: r.perGlobe,
      seconds: (Date.now() - t0) / 1000,
      engineHash: info?.engineHash ?? hash,
      compositor: compositorHash(),
      renderer: process.env.SHOWCASE_RENDERER ?? 'pinned',
      time: new Date().toISOString(),
    })
    console.log(`${path.relative(rel(), out)} in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${r.perGlobe.map((g) => `${g.season} ${g.reused ? 'kept' : `${g.seconds.toFixed(1)} s (simulation ${(g.timings.simMs / 1000).toFixed(1)} s, ${g.timings.samples} samples in ${(g.timings.drawMs / 1000).toFixed(1)} s)`}`).join(', ')}`)
  } else {
    const dir = path.join(work, `${name}-${format.id}-${tier}`)
    fs.mkdirSync(dir, { recursive: true })
    // Every globe has a simulation of its own, and the page holds one: so each globe's frames are drawn in a row before the
    // next globe's, and the frames are laid together after. Drawn a frame at a time, every globe would be simulated anew
    // from its last kept moment at every frame.
    for (let k = 0; k < layout.globes.length; k++) {
      const g = layout.globes[k]
      const tk = Date.now()
      let fresh = 0
      for (let f = range[0]; f <= range[1]; f++) {
        const camera = cameraAt(f)
        const cameraEnd = cameraTo ? cameraAt(f + shutterShare) : null
        const call = { take: g.take ?? { from: g.season, holdSeconds: 1e6 }, frame: f * every, at: g.at, camera, ...(cameraEnd ? { cameraEnd } : {}), tier, salt: layout.salt ?? f * every + 1, ...inRoom }
        // The parts first: their picture is of the moment the shutter opens, and drawn after the frame it would take the
        // simulation back and forward again.
        if (withBodies) await drawn({ ...call, tier: 'draft' }, 'frame', 'ids')
        const p = await drawn(call, 'frame', '')
        if (!p.reused) fresh++
      }
      console.log(`globe ${k} (${g.season ?? g.take?.from}): ${fresh} frames drawn in ${((Date.now() - tk) / 1000).toFixed(1)} s`)
    }
    const drawSeconds = (Date.now() - t0) / 1000
    const states = []
    for (let f = range[0]; f <= range[1]; f++) {
      const r = await frame(f)
      fs.writeFileSync(path.join(dir, `frame-${String(f).padStart(4, '0')}.png`), r.png)
      states.push({ frame: f, globes: r.perGlobe.map((g) => ({ season: g.state?.season, beat: g.state?.beat, sinceLanding: g.state?.sinceLanding, seconds: g.seconds, timings: g.timings })) })
    }
    writeJson(path.join(dir, 'record.json'), { id, layout, tier, format: format.id, fps, frames: range, softness, even, room: room ?? 'own', lamps, bodies: withBodies, drawSeconds, seconds: (Date.now() - t0) / 1000, states, engineHash: info?.engineHash ?? hash, compositor: compositorHash(), time: new Date().toISOString() })
    if (range[1] > range[0]) {
      const whole = range[0] === 0 && range[1] === frameCount - 1
      const out = path.join(work, `${name}-${format.id}-${tier}${whole ? '' : `-${range[0]}-${range[1]}`}.mp4`)
      const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(fps), '-start_number', String(range[0]), '-i', path.join(dir, 'frame-%04d.png'), '-frames:v', String(range[1] - range[0] + 1), '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], { stdio: 'inherit' })
      if (r.status !== 0) throw new Error('ffmpeg did not write the film')
      console.log(`${path.relative(rel(), out)}: frames ${range[0]} to ${range[1]} of ${frameCount} at ${fps} a second, drawn in ${drawSeconds.toFixed(1)} s`)
    }
  }
} finally {
  await session?.close()
}
