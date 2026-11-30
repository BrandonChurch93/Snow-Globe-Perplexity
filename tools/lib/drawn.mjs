import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import sharp from 'sharp'
import { rel, readJson, writeJson } from './paths.mjs'
import { fileSha, sha256 } from './hashes.mjs'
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

/**
 * The frames to draw: every `step`th frame of the film, in passes, the coarsest first, so that a run that is stopped leaves a whole film at a lower rate.
 * After the coarsest pass comes the last frame of every take, which the sheet shows and the film at a lower rate does not.
 */
export function passes(list, step, coarse) {
  const all = []
  for (let i = 0; i < list.frameCount; i += step) all.push(i)
  const first = coarse && coarse > step && coarse % step === 0 ? all.filter((i) => i % coarse === 0) : all
  const shake = (i) => list.takes.find((t) => i >= t.first && i <= t.last)?.kind === 'shake'
  const ends = list.takes.map((t) => t.last).filter((i) => !all.includes(i))
  const rest = all.filter((i) => !first.includes(i))
  return [first, ends, rest.filter((i) => !shake(i)), rest.filter(shake)].filter((p) => p.length)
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

const FONT = 'DejaVu Sans, Liberation Sans, Noto Sans, Helvetica, Arial, sans-serif'
const ENCODERS = { h264: 'libx264' }
// The encoder's bytes depend on its thread count, so it is pinned, as the rough cut pins it.
const ENCODER_THREADS = '2'
const xml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const takeOf = (list, f) => list.takes.find((t) => f >= t.first && f <= t.last) ?? list.takes.at(-1)

/** The drawn frame a film frame is shown by: the latest one of its own take at or before it, and the take's earliest where there is none yet. Never one of another take, so a held picture does not cross a cut. */
export function pictureOf(list, drawn, f) {
  const t = takeOf(list, f)
  const own = drawn.filter((d) => d >= t.first && d <= t.last)
  if (!own.length) return null
  const before = own.filter((d) => d <= f)
  return before.length ? before.at(-1) : own[0]
}

function probe(file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-show_entries', 'stream=codec_type,codec_name,pix_fmt,width,height,r_frame_rate,nb_read_frames', '-of', 'json', file], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`ffprobe failed: ${r.stderr}`)
  const streams = JSON.parse(r.stdout).streams
  const v = streams.find((s) => s.codec_type === 'video')
  const [num, den] = v.r_frame_rate.split('/').map(Number)
  return { streams: streams.length, codec: v.codec_name, pixFmt: v.pix_fmt, width: v.width, height: v.height, fps: num / (den || 1), frames: Number(v.nb_read_frames) }
}

/** How much the picture of the joined film changes from each frame to the next, read back from the file itself: the mean difference of the luma, 0 to 255, on a small copy. */
function changes(file, frames) {
  const w = 160
  const h = 90
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', file, '-vf', `scale=${w}:${h},format=gray`, '-f', 'rawvideo', 'pipe:1'], { maxBuffer: w * h * (frames + 8) })
  if (r.status !== 0) throw new Error(`ffmpeg could not read ${file} back: ${r.stderr}`)
  const out = [0]
  for (let n = 1; n < frames; n++) {
    let sum = 0
    for (let i = 0; i < w * h; i++) sum += Math.abs(r.stdout[n * w * h + i] - r.stdout[(n - 1) * w * h + i])
    out.push(sum / (w * h))
  }
  return out
}

/**
 * Joins the drawn frames of a plan into a film at film.previewFps without sound, and lays the takes out on sheets.
 * Each frame of the joined film is a frame of the plan's film at its own time and carries its take, bar, beat, frame and time.
 */
export async function joinDrawn({ dir, out, say = console.log }) {
  const record = readJson(path.join(dir, 'frames.json'))
  const list = record.list
  const { width: W, height: H } = formatById(record.format)
  const rate = cfg.film.previewFps
  const per = list.fps / rate
  if (!Number.isInteger(per)) throw new Error(`the film's ${list.fps} frames a second are not a whole number of times film.previewFps (${rate})`)
  const drawn = Object.keys(record.frames).map(Number).filter((i) => fs.existsSync(path.join(dir, name(i)))).sort((a, b) => a - b)
  const total = Math.ceil(list.frameCount / per)
  const beats = list.beatsPerBar
  const lines = [...list.barLines, list.frameCount]
  const beatOf = (f) => {
    let bar = lines.length - 2
    while (bar > 0 && f < lines[bar]) bar--
    const span = lines[bar + 1] - lines[bar]
    const beat = Math.min(beats - 1, Math.floor(((f - lines[bar]) / span) * beats + 1e-9))
    return { bar, beat, line: lines[bar] + (beat * span) / beats }
  }
  const strip = Math.round(H * 0.052)
  const size = Math.round(strip * 0.52)
  const label = (f, d, t) => {
    const { bar, beat } = beatOf(f)
    const cols = [
      [0.012, `${list.plan ?? 'film'}: ${t.id}`],
      [0.4, `bar ${bar} beat ${beat}`],
      [0.56, `frame ${f}`],
      [0.69, `${(f / list.fps).toFixed(2)} s`],
      [0.79, d === null ? 'not drawn' : d === f ? '' : `picture of frame ${d}`],
    ]
    const text = cols.map(([x, w]) => `<text x="${Math.round(x * W)}" y="${Math.round(strip * 0.68)}" font-family="${FONT}" font-size="${size}" fill="#e8ebf0">${xml(w)}</text>`).join('')
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${strip}"><rect width="100%" height="100%" fill="#0a0c11" fill-opacity="0.62"/>${text}</svg>`)
  }
  const plate = async (t) => {
    const why = t.kind === 'globes' ? 'several globes in one picture: this cannot be drawn yet' : 'no frame of this take is drawn'
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="100%" height="100%" fill="#14161b"/><text x="50%" y="46%" text-anchor="middle" font-family="${FONT}" font-size="${Math.round(H * 0.05)}" fill="#c9ced6">${xml(t.id)}</text><text x="50%" y="56%" text-anchor="middle" font-family="${FONT}" font-size="${Math.round(H * 0.034)}" fill="#8b93a1">${xml(why)}</text></svg>`
    return sharp(Buffer.from(svg)).removeAlpha().raw().toBuffer()
  }
  const held = new Map()
  const base = async (d, t) => {
    const key = d === null ? `plate ${t.id}` : d
    if (!held.has(key)) {
      held.clear()
      held.set(key, d === null ? await plate(t) : await sharp(path.join(dir, name(d))).flatten({ background: '#000000' }).resize(W, H).removeAlpha().raw().toBuffer())
    }
    return held.get(key)
  }
  const frameAt = async (n) => {
    const f = n * per
    const t = takeOf(list, f)
    const d = pictureOf(list, drawn, f)
    return sharp(await base(d, t), { raw: { width: W, height: H, channels: 3 } }).composite([{ input: label(f, d, t), left: 0, top: H - strip }]).removeAlpha().raw().toBuffer()
  }

  const encoder = ENCODERS[cfg.export.videoCodec]
  if (!encoder) throw new Error(`no encoder for ${cfg.export.videoCodec}`)
  const starts = list.takes.map((t) => Math.ceil(t.first / per))
  const gop = String(Math.max(...list.takes.map((t) => Math.ceil((t.last - t.first + 1) / per))))
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const temp = `${out}.part.${cfg.export.container}`
  const ff = spawn(
    'ffmpeg',
    [
      '-v', 'error', '-y',
      '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', String(rate), '-i', 'pipe:0',
      '-an', '-map_metadata', '-1',
      '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
      '-c:v', encoder, '-preset', 'medium', '-pix_fmt', 'yuv420p',
      '-threads', ENCODER_THREADS, '-g', gop, '-sc_threshold', '0', '-force_key_frames', 'expr:' + starts.map((n) => `eq(n,${n})`).join('+'), '-x264-params', 'ipratio=1.0:pbratio=1.0',
      '-b:v', `${Math.round(cfg.previewFilm.bitrateMbps * 1000)}k`,
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
      '-fflags', '+bitexact', '-flags:v', '+bitexact',
      '-movflags', '+faststart', '-f', cfg.export.container, temp,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  )
  const done = new Promise((resolve, reject) => {
    ff.on('error', reject)
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg ended with code ${code}`))))
  })
  ff.stdin.on('error', () => {})
  for (let n = 0; n < total; n++) if (!ff.stdin.write(await frameAt(n))) await new Promise((resolve) => ff.stdin.once('drain', resolve))
  ff.stdin.end()
  await done
  fs.renameSync(temp, out)

  const seen = probe(out)
  const faults = []
  if (seen.width !== W || seen.height !== H) faults.push(`size is not ${W} x ${H}`)
  if (Math.abs(seen.fps - rate) > 1e-9) faults.push(`frame rate is not ${rate}`)
  if (seen.frames !== total) faults.push(`frame count is not ${total}`)
  if (seen.streams !== 1) faults.push('there is more than the one picture stream')
  const change = changes(out, total)
  const cutFrames = new Set(list.cuts.map((c) => Math.ceil(c.frame / per)))
  const cuts = list.cuts.map((c) => {
    const n = Math.ceil(c.frame / per)
    const { bar, beat, line } = beatOf(c.frame)
    return { frame: c.frame, at: c.at, bar, beat, from: c.from, to: c.to, joinedFrame: n, onBeatLine: Number.isInteger(c.frame / per) && c.bar === bar && c.beat === beat && Math.abs(c.frame - line) < 0.5, change: Math.round(change[n] * 100) / 100 }
  })
  for (const c of cuts) if (!c.onBeatLine) faults.push(`the cut at frame ${c.frame} is not on a beat line of the joined film`)
  const takes = list.takes.map((t) => {
    const own = drawn.filter((d) => d >= t.first && d <= t.last)
    const shown = own.filter((d) => d % per === 0)
    const gaps = shown.map((d, i) => (shown[i + 1] ?? t.last + 1) - d)
    return { id: t.id, shot: t.shot, kind: t.kind, first: t.first, last: t.last, cut: t.cut, drawn: own.length, shown: shown.length, longestHeldFrames: gaps.length ? Math.max(...gaps) : null }
  })
  const elsewhere = change.map((v, n) => (cutFrames.has(n) ? 0 : v))
  const most = elsewhere.indexOf(Math.max(...elsewhere))
  const result = {
    file: path.relative(rel(), out),
    sha256: fileSha(out),
    plan: record.plan,
    planSha256: record.planSha256,
    engineHash: record.engineHash,
    tier: record.tier,
    format: record.format,
    width: W,
    height: H,
    fps: rate,
    frames: total,
    seconds: total / rate,
    sound: null,
    filmFps: list.fps,
    filmFrames: list.frameCount,
    drawnFrames: drawn.length,
    probe: seen,
    takes,
    cuts,
    largestChangeNotAtACut: { joinedFrame: most, frame: most * per, take: takeOf(list, most * per).id, change: Math.round(elsewhere[most] * 100) / 100 },
    faults,
  }
  writeJson(out.replace(/\.[a-z0-9]+$/, '.json'), result)
  say(`joined ${total} frames at ${rate} a second (${(total / rate).toFixed(2)} s) into ${path.relative(rel(), out)}: ${drawn.length} drawn frames, ${seen.width} x ${seen.height}, ${seen.codec} ${seen.pixFmt}, ${seen.streams} stream, no sound`)
  for (const c of cuts) say(`cut at frame ${c.frame} (${c.at} s, bar ${c.bar} beat ${c.beat}), ${c.from} to ${c.to}: joined frame ${c.joinedFrame}, the picture changes by ${c.change}`)
  say(`the largest change that is not at a cut: ${result.largestChangeNotAtACut.change} at frame ${result.largestChangeNotAtACut.frame}, in ${result.largestChangeNotAtACut.take}`)
  const sheets = await sheetsOf({ dir, record, drawn, out: out.replace(/\.[a-z0-9]+$/, ''), say })
  for (const fault of faults) say(`fault: ${fault}`)
  return { ...result, sheets }
}

/** Sheets of the takes: one row for each take with its first frame, the drawn frame nearest its middle and its last frame, at the frames' own size. */
async function sheetsOf({ dir, record, drawn, out, say, rows = 5 }) {
  const list = record.list
  const { width: W, height: H } = formatById(record.format)
  const gap = 24
  const head = 86
  const foot = 40
  const width = gap + 3 * (W + gap)
  const files = []
  for (let o = 0; o < list.takes.length; o += rows) {
    const part = list.takes.slice(o, o + rows)
    const height = gap + part.length * (head + H + foot + gap)
    const parts = []
    let text = ''
    part.forEach((t, r) => {
      const top = gap + r * (head + H + foot + gap)
      const own = drawn.filter((d) => d >= t.first && d <= t.last)
      const mid = (t.first + t.last) / 2
      const picks = own.length ? [own[0], own.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a)), own.at(-1)] : []
      const words = [own[0] === t.first ? `first frame, ${t.first}` : `first drawn frame, ${own[0]}`, `middle, frame ${picks[1]}`, own.at(-1) === t.last ? `last frame, ${t.last}` : `last drawn frame, ${own.at(-1)} (the take ends on ${t.last})`]
      const how = t.kind === 'shake' ? 'the shake, the camera locked' : t.kind === 'globes' ? 'several globes' : t.kind === 'move' ? 'a hold without takes' : `easing ${t.ease ?? 'none, the camera stands'}`
      text += `<text x="${gap}" y="${top + 34}" font-family="${FONT}" font-size="30" fill="#e8ebf0">${xml(`${t.id}: frames ${t.first} to ${t.last}, from bar ${t.bar} beat ${t.beat}, ${t.beats} beats, ${t.cut ? 'a hard cut onto its first frame' : o + r === 0 ? 'the first take' : 'joined to the take before it, no cut'}, ${how}`)}</text>`
      text += `<text x="${gap}" y="${top + 70}" font-family="${FONT}" font-size="24" fill="#aab1bd">${xml(t.shows ?? (t.kind === 'shake' ? `shot ${t.shot}` : ''))}</text>`
      picks.forEach((d, c) => {
        const left = gap + c * (W + gap)
        parts.push({ input: path.join(dir, name(d)), left, top: top + head })
        text += `<text x="${left}" y="${top + head + H + 28}" font-family="${FONT}" font-size="24" fill="#c9ced6">${xml(words[c])}</text>`
      })
      if (!picks.length) text += `<text x="${gap}" y="${top + head + 60}" font-family="${FONT}" font-size="28" fill="#c9ced6">${xml(t.kind === 'globes' ? 'several globes in one picture: this cannot be drawn yet' : 'no frame of this take is drawn')}</text>`
    })
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#14161b"/>${text}</svg>`
    const file = `${out}-takes-${files.length + 1}.jpg`
    await sharp(Buffer.from(svg)).composite(parts).flatten({ background: '#14161b' }).jpeg({ quality: 88 }).toFile(file)
    files.push(path.relative(rel(), file))
    say(`sheet ${path.relative(rel(), file)}, ${width} x ${height}: ${part.map((t) => t.id).join(', ')}`)
  }
  return files
}

/** `npm run animatic -- --plan <file>`: draws the plan's frames from the film's own cameras and joins them. `--join` joins what is drawn without drawing more. */
export async function drawnAnimatic(args, say = console.log) {
  const { plan, sha } = readPlan(args.plan)
  const tier = typeof args.tier === 'string' ? args.tier : 'draft'
  const format = typeof args.format === 'string' ? args.format : cfg.formats.preview.id
  const per = cfg.film.fps / cfg.film.previewFps
  const step = args.step !== undefined ? Number(args.step) : per
  const coarse = args.coarse !== undefined ? Number(args.coarse) : step * 6
  if (!Number.isInteger(step / per)) throw new Error(`a step of ${step} frames is not a whole number of the ${per} frames between two frames of film.previewFps`)
  const dir = typeof args.frames === 'string' ? path.resolve(args.frames) : framesDir(plan, format, tier)
  const num = (v) => (v === undefined ? null : Number(v))
  if (!args.join) await drawFrames({ plan, sha, tier, format, step, coarse, first: num(args.first), last: num(args.last), dir, say })
  const record = readJson(path.join(dir, 'frames.json'))
  if (record.planSha256 !== sha) throw new Error(`${path.relative(rel(), dir)} holds the frames of another plan than ${args.plan}`)
  const out = typeof args.out === 'string' ? path.resolve(args.out) : rel('out', `animatic-${plan.id}.${cfg.export.container}`)
  const joined = await joinDrawn({ dir, out, say })
  if (joined.faults.length) process.exitCode = 1
  return joined
}

export { cfg, name as frameName }
