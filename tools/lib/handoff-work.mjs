// The work behind each command of the render handoff. tools/handoff.mjs calls these; tools/lib/handoff.mjs holds the
// rules they follow and tools/lib/handoff-machine.mjs what they read from the machine. Nothing here draws by itself:
// every picture is drawn by tools/master.mjs or tools/shutter-frame.mjs, and every film is encoded by tools/master.mjs.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
import { spawn, spawnSync } from 'node:child_process'
import { rel, readJson } from './paths.mjs'
import { engineHash } from './hashes.mjs'
import * as L from './handoff.mjs'
import * as A from './handoff-approve.mjs'
import * as X from './handoff-machine.mjs'
import { PROFILE_ENV, endBrowsersOf, holdChrome, profileRoot } from './handoff-processes.mjs'
import { BUNDLE_RECORDS, addBundleFile, discardBundle, fileMatches, startBundle, unexpectedEntries } from './handoff-owned-files.mjs'
import { compareLoopScreenshot, decodeScreenshot, validScreenshotSpec } from './handoff-screenshot.mjs'
import * as P from './handoff-pack.mjs'
import * as Place from './handoff-place.mjs'

export const STAMP_DIR = rel('render')
export const STAMP_FILE = rel('render', 'STAMP.json')
export const PLAN_FILE = rel('render', 'PLAN.json')
export const PACK_DIR = rel('render', 'opening-pack')
/** What the one who meets a pack that is refused does: the pack and the stamp are made by the one who released the film. */
/** The sentence a word ends with where the finished work is not of the opening pack the stamp names now (tools/lib/handoff-approve.mjs). */
export const OTHER_PACK = A.OTHER_PACK
export const PACK_NEXT = `${L.PACK_STOP}.`
export const REFS_DIR = rel('render', 'refs')
const WIN = process.platform === 'win32'
const short = (p) => path.relative(rel(), p).split(path.sep).join('/') || '.'
const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d
const sum = (list) => list.reduce((a, b) => a + b, 0)

export const readStamp = () => {
  try {
    return readJson(STAMP_FILE)
  } catch {
    return null
  }
}
const readOr = (file, fallback = null) => {
  try {
    return readJson(file)
  } catch {
    return fallback
  }
}
/**
 * Order 422, point 2: the handoff's own writer of records (tools/lib/handoff-place.mjs). A record is made new
 * beside its place under a fresh name, exclusively, and moved onto the place: it is never written in its place,
 * and never through a link or over anything that is not a plain file. No record here goes through the writer of
 * tools/lib/paths.mjs, which the cloud's build uses too and which writes in place.
 */
const writeJson = (file, value) => Place.putJson(file, value)

// ---------------------------------------------------------------------------------------------------------------------
// Children. Every child is a program by its full path or a name the system finds as an .exe: never npm, npx or a
// .cmd by a bare name, and never a shell.

/** The tools a run started and did not see end, by process number and start time. */
function trackChild(ctx, pid, on) {
  if (!ctx.H || !pid) return
  const f = path.join(ctx.H, 'children.json')
  const old = readOr(f, [])
  const list = Array.isArray(old) ? old.filter((r) => r?.pid && r.pid !== pid) : []
  const started = on ? X.processStart(pid) : null
  if (started) list.push({ pid, started })
  try {
    // order 422, point 2: the record is made new beside its place and moved onto it, never written in its place
    Place.putFile(f, JSON.stringify(list))
  } catch (e) {
    ctx.note?.(`the record of the started tools could not be written at ${f}: ${L.whyNotAt(f, e)}`)
  }
}

/**
 * Order 396: which started tools the work in the background watches for standing still. Every tool of this clone
 * that runTool starts is watched, but for two words of the film's tool that read a whole film with no sign:
 * - master --encode (in the short test and in the render): after its last line it decodes the whole film twice
 *   and writes no line, no frame and no file meanwhile;
 * - master --collect: after it has laid the chunks out it reads every frame of every chunk for flat frames, and
 *   writes no line and no file until it has read them all.
 * How long that takes grows with the film and the machine, so no measure holds for either while it is healthy.
 * What runFile starts by itself (npm, the build, ffmpeg for the made-up sound) is not watched either.
 */
export const watchedTool = (tool, args) => !(tool === 'master.mjs' && (args.includes('--encode') || args.includes('--collect')))

/**
 * Order 410, MUST 5: the name of a started program in a sentence. A tool of this clone is named by its file under
 * the clone and what it was started with (tools/master.mjs --what film-b ...), another program by its file's name.
 * A path inside the clone is written from the clone on. The name is cut after 120 characters. No "node" stands
 * before it: it is a name, and no line to run.
 */
export function startedName(file, args) {
  const under = (word) => {
    if (!path.isAbsolute(word)) return word
    const inClone = path.relative(rel(), word)
    return inClone && !inClone.startsWith('..') && !path.isAbsolute(inClone) ? inClone.split(path.sep).join('/') : word
  }
  const words = (file === process.execPath ? [...args] : [path.basename(String(file)), ...args]).map((w) => under(String(w)))
  const name = words.join(' ').replace(/\s+/g, ' ').trim()
  return name.length > 120 ? `${name.slice(0, 120)} ...` : name
}
/**
 * Order 410, MUST 3: the kind of a started tool, under which the watch keeps the longest silence of healthy work:
 * its file and the word that says what it does (tools/master.mjs --what film-b, tools/master.mjs --calibrate,
 * tools/shutter-frame.mjs --what loop, tools/simcache.mjs), without the frames and the switches of one start.
 */
export function toolKind(file, args) {
  const words = startedName(file, args).split(' ')
  if (words.includes('--calibrate')) return `${words[0]} --calibrate`
  const what = words.indexOf('--what')
  if (what > 0 && words[what + 1]) return `${words[0]} --what ${words[what + 1]}`
  // the stand-in of the tool's own tests is told what it does by its first word
  if (/handoff-stand-in\.mjs$/.test(words[0]) && words[1]) return `${words[0]} ${words[1]}`
  return words[0]
}

export function runFile(ctx, file, args, onLine = null, watched = false) {
  return new Promise((resolve) => {
    const t0 = Date.now()
    let child
    try {
      // on macOS and Linux a tool leads a process group of its own, so that it can be ended with all it started
      child = spawn(file, args, { cwd: rel(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: process.env, detached: !WIN })
    } catch (e) {
      return resolve({ code: -1, tail: [e.message], seconds: 0 })
    }
    trackChild(ctx, child.pid, true)
    // the work in the background knows from here when this tool last moved (tools/handoff.mjs, the watch)
    // (order 410, MUST 5: by its number and its name, so that the lines it writes are kept as its own)
    const watch = watched ? ctx.watch : null
    watch?.started(child.pid, startedName(file, args), toolKind(file, args))
    // order 410, MUST 8: a tool that is not watched is named to the work too, so that its heartbeat says which tool
    // is at work and that no time ends it. A program that could not be started has no number and is not at work
    if (!watched && child.pid) ctx.watch?.unwatched?.(child.pid, startedName(file, args), true)
    const tail = []
    let rest = ''
    const line = (l) => {
      if (!l) return
      tail.push(l)
      if (tail.length > 80) tail.shift()
      ctx.note(`  | ${l}`)
      watch?.said(l, child.pid)
      onLine?.(l)
    }
    const take = (d) => {
      const lines = (rest + d).split(/\r?\n/)
      rest = lines.pop() ?? ''
      lines.forEach(line)
    }
    child.stdout.on('data', take)
    child.stderr.on('data', take)
    child.on('error', (e) => resolve({ code: -1, tail: [...tail, e.message], seconds: (Date.now() - t0) / 1000 }))
    child.on('close', (code) => {
      // a tool the watch ended for standing still gives the word no answer: the work ends itself with the stop
      if (ctx.stood) return
      line(rest)
      trackChild(ctx, child.pid, false)
      // order 410, MUST 3: with how it ended, since only a tool that ended well gives a measure of healthy work
      watch?.ended(child.pid, code)
      if (!watched && child.pid) ctx.watch?.unwatched?.(child.pid, '', false)
      resolve({ code, tail, seconds: (Date.now() - t0) / 1000 })
    })
  })
}
export const runTool = (ctx, tool, args, onLine = null) => {
  ctx.note(`> node tools/${tool} ${args.join(' ')}`)
  return runFile(ctx, process.execPath, [rel('tools', tool), ...args], onLine, watchedTool(tool, args))
}

const stillTestDir = (H) => path.join(H, 'still-test')
/** The frames of the stand-in of the tool's own tests that lie on disk: its files, by their names. None where its folder is not there. */
function stillTestFrames(H) {
  try {
    return fs.readdirSync(stillTestDir(H)).filter((f) => /^frame-\d+\.png$/.test(f)).length
  } catch (e) {
    if (e?.code === 'ENOENT') return 0
    throw e
  }
}

/**
 * Order 396: the word of the tool's own tests. It starts the stand-in tool on the road of every started tool, and
 * passes when the stand-in ended well. It runs only with the two switches of the tests, and draws nothing.
 */
export async function stillTest(ctx) {
  const how = ctx.T.standIn
  if (!(ctx.T.still > 0) || !how) return { pass: false, refused: true, why: `"${L.STILL_TEST_WORD}" is a word of the tool's own tests and does nothing without their switches` }
  const dir = stillTestDir(ctx.H)
  Place.makeTree(ctx.H, dir)
  const framesNow = () => stillTestFrames(ctx.H)
  // the frames on disk, as the render counts its own: a stop is held against the frames done at the stop before
  ctx.heartbeat = () => ({ framesDone: framesNow() })
  // order 410, MUST 8: with the stand-in that is not watched the work writes a line once a minute by a timer, as
  // the render and the upload do. It is no line of the work, and the silence is not counted from it
  if (how.split('-then-').includes('unwatched')) ctx.heartbeatLine = () => `heartbeat: the stand-in tool, ${framesNow()} frames on disk`
  ctx.say(`the stand-in tool is started (${how}); work that has not moved for ${ctx.T.still} s is ended`)
  // one stand-in, or several one after the other (joined by -then-), each on the road of every started tool. The
  // one that is called unwatched is started as the tools are that the work does not watch
  for (const one of how.split('-then-')) {
    const args = [one, dir, String(ctx.T.still)]
    const r = one === 'unwatched' ? await runFile(ctx, process.execPath, [rel('tools', 'handoff-stand-in.mjs'), ...args]) : await runTool(ctx, 'handoff-stand-in.mjs', args)
    if (r.code !== 0) return { pass: false, why: `the stand-in tool ended with code ${r.code}: ${r.tail[r.tail.length - 1] ?? 'it wrote nothing'}` }
  }
  // order 410, MUST 3: what the watch counted for the stand-ins that ended well, in the rows the short test writes
  const silence = L.silenceReport({ tools: ctx.watch?.silences?.() ?? [], short: ctx.T.still })
  return { pass: true, why: `the stand-in tool ended well, and its ${framesNow()} frames are in ${short(dir)}`, rows: silence.rows, silence: silence.record }
}
const lastLines = (r, n = 12) => r.tail.slice(-n).join('\n')
/** The sentence a failed tool ended with: its own last line that starts with its name, or its last line. */
const whyOf = (r) => {
  const own = [...r.tail].reverse().find((l) => /^(\[\d+\] )?(master|shutter-frame|simcache): /.test(l) || /^Error: /.test(l))
  return (own ?? r.tail[r.tail.length - 1] ?? `it ended with code ${r.code}`).replace(/^(\[\d+\] )?/, '')
}

// ---------------------------------------------------------------------------------------------------------------------
// Modes. The tool's own tests draw small and in software; a real run never does.

export function modeOf(ctx, cfg) {
  const small = ctx.T.small
  const master = Object.values(cfg.formats).find((f) => f.id === cfg.deliver.master.format)
  const format = small ? cfg.formats.preview : master
  // On the Linux machines of the tool's own tests there is no installed Chrome and no card: the pinned browser draws.
  const local = !(ctx.T.linux && process.platform === 'linux')
  return {
    small,
    local,
    format,
    master,
    fps: cfg.film.fps,
    chunk: small ? 6 : cfg.deliver.master.chunkFrames,
    // what a tool is told beside its range
    draw: [...(small ? ['--format', format.id, '--samples', '2', '--chunk', '6'] : []), ...(local ? ['--local'] : [])],
    names: cfg.deliver.master.names,
  }
}

const loadCfg = () => readJson(rel('config', 'showcase.json'))

/** The Chrome switches of every local run: the graphics card by name, and what a test asked for. */
export function setChromeSwitches(ctx) {
  // a test switch may name the layer Chrome draws through; Chrome asks for a second word before it draws in SwiftShader
  const extra = ['--force_high_performance_gpu', ...(ctx.T.angle ? [`--use-angle=${ctx.T.angle}`] : []), ...(ctx.T.angle === 'swiftshader' ? ['--enable-unsafe-swiftshader'] : [])]
  process.env.SHOWCASE_LOCAL_ARGS = extra.join(' ')
  if (ctx.H) process.env[PROFILE_ENV] = profileRoot(ctx.H)
  return extra
}

// ---------------------------------------------------------------------------------------------------------------------
// The doctor.

const GL_FACTS = () => {
  const gl = document.createElement('canvas').getContext('webgl2')
  if (!gl) return null
  const e = gl.getExtension('WEBGL_debug_renderer_info')
  return {
    vendor: String(gl.getParameter(e ? e.UNMASKED_VENDOR_WEBGL : gl.VENDOR)),
    renderer: String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    version: String(gl.getParameter(gl.VERSION)),
    shading: String(gl.getParameter(gl.SHADING_LANGUAGE_VERSION)),
    maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE),
    maxRenderbuffer: gl.getParameter(gl.MAX_RENDERBUFFER_SIZE),
    maxViewport: Array.from(gl.getParameter(gl.MAX_VIEWPORT_DIMS)),
    maxSamples: gl.getParameter(gl.MAX_SAMPLES),
    maxDrawBuffers: gl.getParameter(gl.MAX_DRAW_BUFFERS),
    max3d: gl.getParameter(gl.MAX_3D_TEXTURE_SIZE),
    floatBuffer: !!gl.getExtension('EXT_color_buffer_float'),
    floatLinear: !!gl.getExtension('OES_texture_float_linear'),
  }
}

/** Opens the browser as the render will, on the build's own page at the render's size, and draws one picture of one sample. */
async function readPage(ctx, mode) {
  const { Session, cfg, formatById } = await import('./page.mjs')
  const { Run } = await import('./frames.mjs')
  const sharp = (await import('sharp')).default
  const S = await import('./handoff-shaders.mjs')
  const session = await Session.open({ local: mode.local, what: 'handoff doctor', say: ctx.note })
  try {
    S.watchShaders(session.browser)
    const run = new Run(session, { by: 'handoff', looks: false, say: ctx.note })
    const track = { kind: 'film', name: 'film-b', format: formatById(mode.format.id), tier: 'samples-1', assets: 'full', fps: cfg.film.fps, step: 1 }
    const t0 = Date.now()
    const page = await run.page(track)
    const loadSeconds = (Date.now() - t0) / 1000
    const gl = await page.evaluate(GL_FACTS)
    const caps = await page.evaluate(() => window.showcase.dev.caps()).catch(() => null)
    let picture = null
    let drawProblem = ''
    try {
      const t1 = Date.now()
      const png = await run.frame(track, page, 0)
      const rgb = await sharp(png).removeAlpha().raw().toBuffer()
      picture = { seconds: (Date.now() - t1) / 1000, bytes: png.length, problem: L.pictureProblem(rgb, mode.format.width, mode.format.height) }
    } catch (e) {
      drawProblem = e.message
    }
    const lost = await page.evaluate(() => window.__contextLost).catch(() => null)
    // the maths probe of the tree on a canvas of its own, then what the shader compiler wrote, program by program
    const maths = await S.mathsProbe(page, rel('dist'))
    const shaders = await S.collectShaders(page)
    let shaderFile = ''
    if (shaders) {
      shaderFile = path.join(ctx.H, L.SHADER_MESSAGES.doctor)
      // order 422, point 2: a file of messages is put at its place whole, as a new file, never through a link
      Place.putFile(shaderFile, S.shaderList(shaders, [`${L.TITLE}: what the shader compiler wrote, program by program`, `written   ${new Date().toISOString()}`, `drawn by  ${gl?.renderer ?? 'nothing'}`, `browser   ${session.browserVersion}`, `page      the build's own page, film B frame 0 at ${mode.format.width} x ${mode.format.height}, one sample`, ''], { srcDir: rel('src') }))
      // order 422, point 2: the folder of the shaders is removed only where it is the tool's own by the record of
      // its trees, and is made new by that record (writeShaders)
      Place.removeTree(ctx.H, path.join(ctx.H, 'shaders-doctor'))
      S.writeShaders(shaders, path.join(ctx.H, 'shaders-doctor'))
    }
    const programs = shaders ? { linked: shaders.linked, withLog: shaders.logs.length, file: shaderFile, different: S.briefLogs(shaders) } : null
    return { browser: session.browserVersion, gl, caps, picture, drawProblem, loadSeconds, lost, maths, programs, errors: [...page.errors] }
  } finally {
    await session.close().catch(() => {})
  }
}

/** The renderer and the browser's version alone, from a blank page: what is read again before every render process. */
export async function readRenderer(mode, held = null) {
  const { launch } = await import('./browser.mjs')
  const browser = await launch({ local: mode.local })
  // order 414 a: the one who asked can close this browser itself where the page does not answer
  if (held) held.browser = browser
  try {
    const page = await browser.newPage()
    const gl = await page.evaluate(GL_FACTS)
    return { browser: browser.version(), renderer: gl ? gl.renderer : 'no WebGL', vendor: gl ? gl.vendor : '' }
  } finally {
    // Order 430 b. A browser of the handoff's own profile folder is closed by the tool's own close, which ends a
    // Chrome that does not close before the library does (launchHandoffBrowser). The Chrome of a look is asked to
    // close and waited for a short time only: the look that holds it ends it right after, the library's child
    // through its own handle, well before the library's own time for a close is over
    const closed = browser.close().catch(() => {})
    let enough
    if (held) await Promise.race([closed, new Promise((r) => (enough = setTimeout(r, LOOK_CLOSE_SECONDS * 1000)))])
    else await closed
    clearTimeout(enough)
  }
}

/**
 * Order 430 a, one: the program that this tool gives the library to start as the Chrome of a look, known before
 * any Chrome is started and before any process is looked at. No process says it, and none adds to it.
 * Without --local the tool names the browser by its path (`findBrowser` of tools/lib/browser.mjs), and that path
 * is the program. With --local the tool gives the library the name "chrome", and the library looks the program up
 * in its own list of places for the Chrome that is installed; the same list is asked here, by the call the
 * library itself makes when it starts it. Null where no such program is found: then no Chrome is started either.
 * @param {{ local?: boolean }} mode
 * @returns {Promise<string | null>}
 */
export async function chromeGiven(mode) {
  try {
    if (!mode.local) return (await import('./browser.mjs')).findBrowser()
    const { registry } = createRequire(import.meta.url)('playwright-core/lib/server')
    return registry.findExecutable('chrome')?.executablePath() ?? null
  } catch {
    return null
  }
}

export function diskNeed(stamp, mode, measured = null, procs = 2) {
  const d = { ...(stamp?.disk ?? {}), ...(measured ?? {}) }
  const scale = mode.small ? 0.02 : 1
  const frames = mode.small ? { 'film-b': 18, loop: 12, opening: 12 } : { 'film-b': stamp.frames['film-b'], loop: stamp.frames.loop, opening: stamp.frames.opening }
  return L.diskPlan({
    chunkBytes: (d.chunkMb ?? 27) * 1e6 * scale,
    frames,
    chunkFrames: mode.chunk,
    pngBytes: (d.pngMb ?? 30) * 1e6 * scale,
    procs,
    finalBytes: [d.finalMb?.['film-a'] ?? 500, d.finalMb?.['film-b'] ?? 500, d.finalMb?.loop ?? 400, d.finalMb?.still ?? 30].map((m) => m * 1e6 * scale),
    deliverOnSameDrive: true,
    spare: 3 * 1024 ** 3,
  })
}

/** The folder itself, or the nearest folder above it that is there: a Desktop that is not made yet is on the drive of what holds it. */
const existingFolder = (dir) => {
  let d = path.resolve(dir)
  for (let i = 0; i < 64 && !fs.existsSync(d); i++) {
    const up = path.dirname(d)
    if (up === d) break
    d = up
  }
  return d
}

/** What of the render is on disk already, counted lightly: finished chunks by their two files, the films by their size, the delivery by its record. */
function workDone(ctx, stamp, mode) {
  let chunksFinished = 0
  for (const p of renderParts(stamp, mode)) {
    for (const c of L.chunkLines(p.first, p.last, mode.chunk)) {
      const stem = path.join(chunksDir(mode), p.what, L.chunkFile(p.what, c))
      if (fs.existsSync(`${stem}.json`) && fs.existsSync(`${stem}.mp4`)) chunksFinished++
    }
  }
  let finalsBytes = 0
  for (const f of Object.values(finalFiles(mode))) {
    try {
      finalsBytes += fs.statSync(f).size
    } catch {}
  }
  const delivered = readOr(path.join(ctx.H, 'deliver.json'))
  return { chunksFinished, finalsBytes, deliveredBytes: delivered?.pass ? sum((delivered.files ?? []).map((f) => f.bytes ?? 0)) : 0 }
}

// Whether Windows waits for a restart: the two places where Windows Update and the servicing of the system mark it.
// It reads only, and changes nothing.
const RESTART_SCRIPT = `
$a = Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired'
$b = Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending'
Write-Output "update=$a servicing=$b"
`
export function pendingRestart() {
  if (!WIN) return { read: false, why: '', said: 'not read on this system (the tool reads it on Windows alone)' }
  try {
    const said = X.powershell(RESTART_SCRIPT, { timeout: 60000 }).trim()
    const why = [/update=True/i.test(said) ? 'Windows Update has installed something that needs one' : '', /servicing=True/i.test(said) ? 'the servicing of the system needs one' : ''].filter(Boolean).join(', and ')
    return { read: true, why, said }
  } catch (e) {
    return { read: false, why: '', said: `could not be read (${String(e?.message ?? e).split('\n')[0]})` }
  }
}

/** Before the four files are copied: the Desktop's own drive must take them. Empty when it does, else the refusal. */
export function desktopRoom(ctx) {
  const checked = readOr(path.join(ctx.H, 'check.json'))
  if (!checked?.pass) return ''
  let desktop = ''
  try {
    desktop = X.readMachine().desktop
  } catch {
    return ''
  }
  const mode = modeOf(ctx, loadCfg())
  const folder = path.join(desktop, L.deliveryFolder(mode.small))
  let need = mode.small ? 1024 ** 2 : A.DESKTOP_SPARE
  for (const kind of L.KINDS) {
    const f = checked.files?.[kind]
    if (!f) continue
    let there = -1
    try {
      there = fs.statSync(path.join(folder, L.deliveryName(kind, mode.format.width, mode.format.height))).size
    } catch {}
    if (there !== f.bytes) need += f.bytes
  }
  let free
  try {
    free = X.freeBytes(existingFolder(folder))
  } catch (e) {
    return `the room on the drive of the Desktop (${desktop}) could not be read (${String(e?.message ?? e).split('\n')[0]}), so nothing was copied. Stop and report`
  }
  return free >= need ? '' : `the drive of the Desktop (${desktop}) has ${mb(free)} free, and the four files and their report need ${mb(need)} there. Nothing was copied. Make room on that drive, then run the same line again: node tools/handoff.mjs deliver`
}

/**
 * Order 414 a: with `page: false` the doctor stops before it opens the browser. What it has asked by then is known
 * without a picture: the place, the machine, the tools, the stamp, the engine, the build and the room on the disk.
 */
export async function doctor(ctx, { draw = true, page = true } = {}) {
  const rows = []
  const row = (check, found, wanted, pass) => rows.push({ check, found, wanted, pass })
  const out = { pass: false, why: '', rows, time: new Date().toISOString() }
  const after = []
  // what stops nothing and must still be looked at by the remote team
  const look = []
  out.look = look
  const done = (why) => {
    ctx.tables?.push({ title: 'the doctor', rows, after })
    out.pass = rows.every((r) => r.pass !== false)
    out.why = out.pass ? why : rows.filter((r) => r.pass === false).map((r) => r.why ?? `${r.check}: ${r.found}`).join('. ')
    return out
  }
  const fail = (check, found, wanted, why) => rows.push({ check, found, wanted, pass: false, why })

  // where this is
  let procVersion = ''
  try {
    procVersion = fs.readFileSync('/proc/version', 'utf8')
  } catch {}
  const place = L.placeProblem({ platform: process.platform, release: os.release(), env: process.env, procVersion, allowLinux: ctx.T.linux })
  if (place) {
    fail('the place', `${process.platform} ${os.release()}`, 'Windows or macOS itself', place)
    return done('')
  }

  // the machine, read now
  let machine
  try {
    machine = X.readMachine()
  } catch (e) {
    fail('the machine', 'could not be read', 'processor, memory and video cards read from the system', `the machine could not be read: ${e.message}`)
    return done('')
  }
  out.machine = machine
  ctx.say(`system     ${machine.os}${machine.model ? `, ${machine.model}` : ''}`)
  ctx.say(`processor  ${machine.processor.name}, ${machine.processor.cores || '?'} cores, ${machine.processor.threads} threads`)
  ctx.say(`memory     ${L.gb(machine.memoryBytes).toFixed(1)} GB`)
  if (!machine.cards.length) ctx.say('video card  the system names none')
  if (machine.cardsSaid) ctx.say(`            what it said when asked: ${machine.cardsSaid}`)
  // cards of one name are told apart by their place in the system's list
  const named = (c) => machine.cards.filter((o) => o.name === c.name)
  for (const c of machine.cards) ctx.say(`video card ${c.name}${named(c).length > 1 ? ` (${named(c).indexOf(c) + 1} of ${named(c).length} with this name)` : ''}${c.driverVersion ? `, driver ${c.driverVersion}` : ''}${c.driverDate ? ` of ${c.driverDate}` : ''}${c.memoryBytes ? `, ${L.gb(c.memoryBytes).toFixed(1)} GB (${c.memoryFrom})` : ''}`)
  ctx.say(`power      ${machine.power}`)
  ctx.say(`desktop    ${machine.desktop}`)
  ctx.say(`read with  ${machine.readWith}`)
  if (machine.onBattery) row('power', machine.power, 'mains power for a render of hours', null)
  // the driver of the card that draws: a part of the build a short test passes on
  const driver = A.driverText({ platform: process.platform, os: machine.os, cards: machine.cards, wanted: L.wantedCard(machine.cards) })
  out.driver = driver.text
  ctx.say(`driver     ${driver.text}`)
  // what bears on a render of hours and stops nothing here: each is a LOOK line, and Brandon's yes must have seen it
  const restart = pendingRestart()
  out.pendingRestart = restart
  ctx.say(`restart    ${restart.read ? (restart.why ? `Windows waits for one: ${restart.why}` : 'Windows waits for none') : restart.said}`)
  const cloud = A.desktopInCloud({ platform: process.platform, desktop: machine.desktop, env: process.env, icloudDesktop: process.platform === 'darwin' && fs.existsSync(path.join(os.homedir(), 'Library', 'Mobile Documents', 'com~apple~CloudDocs', 'Desktop')) })
  out.longRun = A.longRunLines({ onBattery: machine.onBattery, power: machine.power, pendingRestart: restart.why, cloud, driverMissing: driver.missing })
  for (const l of out.longRun) look.push(l.text)

  // the tools
  const tools = X.readTools()
  out.tools = tools
  const plat = process.platform
  const need = (tool, ok, found, wanted) => {
    if (ok) return row(tool, found, wanted, true)
    const line = L.installLine(tool === 'ffprobe' ? 'ffmpeg' : tool, plat)
    fail(tool, found, wanted, `${tool} ${found}. Install it with this line, then run the doctor again: ${line} . ${L.NEW_TERMINAL}`)
  }
  need('node', L.nodeOk(tools.node.version), `${tools.node.version} at ${tools.node.file}`, L.NODE_WANTED)
  row('npm', tools.npm.version ? `${tools.npm.version}, ${tools.npm.from}` : 'not found beside this node', 'the npm that came with this node', tools.npm.version ? true : false)
  need('git', tools.git.runs && L.atLeast(L.versionOf(tools.git.version), L.LEAST.git), tools.git.runs ? `${tools.git.version} at ${tools.git.file} (${tools.git.from})` : 'is missing', `git ${L.LEAST.git.join('.')} or newer`)
  const ff = L.ffmpegVersion(tools.ffmpeg.version)
  const ffOk = tools.ffmpeg.runs && ff && (ff.dated || L.atLeast(ff.numbers, L.LEAST.ffmpeg)) && tools.ffmpeg.libx264 && tools.ffmpeg.aac
  need('ffmpeg', ffOk, tools.ffmpeg.runs ? `${ff?.text ?? tools.ffmpeg.version} at ${tools.ffmpeg.file} (${tools.ffmpeg.from}), the picture encoder libx264 ${tools.ffmpeg.libx264 ? 'yes' : 'NO'}, the sound encoder aac ${tools.ffmpeg.aac ? 'yes' : 'NO'}` : 'is missing', `ffmpeg ${L.LEAST.ffmpeg[0]} or newer with the picture encoder libx264 and the sound encoder aac`)
  const fp = L.ffmpegVersion(tools.ffprobe.version)
  need('ffprobe', tools.ffprobe.runs && !!fp, tools.ffprobe.runs ? `${fp?.text ?? tools.ffprobe.version} at ${tools.ffprobe.file}` : 'is missing', 'ffprobe, which comes with ffmpeg')
  // the Linux machines of the tool's own tests have no Chrome: the pinned browser draws there, and only there
  if (ctx.T.linux && plat === 'linux') row('chrome', "not looked for: the pinned browser of the tool's own tests draws", 'Google Chrome, installed', null)
  else need('chrome', !!tools.chrome.file, tools.chrome.file ? `at ${tools.chrome.file}` : 'is missing', 'Google Chrome, installed')

  // the clone, the stamp and the build
  const stamp = readStamp()
  out.stamp = stamp ? { engineHash: stamp.engineHash, released: stamp.releasedForFinalRender === true } : null
  const bad = L.stampProblems(stamp)
  if (bad.length) fail('the stamp', bad.join('; '), 'render/STAMP.json, whole', `the stamp is not whole: ${bad.join('; ')}. The clone is damaged or not at the commit of the handoff`)
  const hash = engineHash()
  out.engineHash = hash
  const git = (args) => {
    const r = spawnSync('git', args, { cwd: rel(), encoding: 'utf8', windowsHide: true })
    return r.status === 0 ? r.stdout.trim() : ''
  }
  out.commit = git(['rev-parse', 'HEAD'])
  const edited = git(['status', '--porcelain', '--untracked-files=no']).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  ctx.say(`clone      ${rel()} at commit ${out.commit ? out.commit.slice(0, 12) : 'not read'}${edited.length ? `, ${edited.length} tracked ${edited.length === 1 ? 'file is' : 'files are'} changed: ${edited.slice(0, 6).join(', ')}` : ', no tracked file changed'}`)
  if (!bad.length) {
    if (hash === stamp.engineHash) row('engine hash', hash, `${stamp.engineHash}, the stamp's`, true)
    else fail('engine hash', hash, `${stamp.engineHash}, the stamp's`, `the engine here is ${hash} and the stamp was made for ${stamp.engineHash}: ${L.hashCause()}${edited.length ? `. Changed here: ${edited.slice(0, 6).join(', ')}` : ''}`)
  }
  const built = readOr(rel('dist', 'build.json'))
  const hasModules = fs.existsSync(rel('node_modules', 'playwright-core')) && fs.existsSync(rel('node_modules', 'sharp'))
  if (!hasModules || built?.engineHash !== hash) fail('the build', !hasModules ? 'the packages are not installed' : built ? `made for engine ${built.engineHash}` : 'not made', 'made by setup for this engine', 'the build is not made for this engine yet. Run this line first, then the doctor again: node tools/handoff.mjs setup')

  // the disk
  const cfg = loadCfg()
  const mode = modeOf(ctx, cfg)
  out.mode = { small: mode.small, local: mode.local, format: mode.format.id, width: mode.format.width, height: mode.format.height }
  const free = X.freeBytes(rel())
  out.freeBytes = free
  if (!bad.length) {
    const plan = diskNeed(stamp, mode, readOr(path.join(ctx.H, 'test.json'))?.disk ?? null)
    // what is drawn, encoded or delivered already needs no room again: a render that carries on is asked only for
    // the work that remains, and the Desktop's own drive is looked at for what is written there
    const desk = existingFolder(machine.desktop)
    const sameDrive = X.sameDrive(rel(), desk)
    const left = A.diskRemaining(plan, { ...workDone(ctx, stamp, mode), sameDrive })
    out.diskNeedBytes = left.total
    out.diskWholeBytes = plan.total
    const text = `${L.gb(free).toFixed(1)} GB free on the drive of the clone`
    const want = A.remainingText(left)
    if (free >= left.total) row('free disk', text, want, true)
    else fail('free disk', text, want, `${text}, and ${left.leftChunks === left.chunks ? 'the render needs' : 'what is still to do of the render needs'} ${L.gb(left.total).toFixed(1)} GB at its fullest. Make room on that drive, or clone onto a drive with more`)
    let deskFree = null
    try {
      deskFree = X.freeBytes(desk)
    } catch {}
    out.desktopFreeBytes = deskFree
    const deskNeed = left.desktop + A.DESKTOP_SPARE
    const deskWant = `${L.gb(deskNeed).toFixed(1)} GB for the test film, the sheet of pictures and the four files`
    if (deskFree === null) fail("free on the Desktop's drive", `not read for ${machine.desktop}`, deskWant, `the room on the drive of the Desktop (${machine.desktop}) could not be read, and the test film, the sheet of pictures and the four files are written there. Stop and report`)
    else if (sameDrive) row("free on the Desktop's drive", `the Desktop (${machine.desktop}) is on the drive of the clone`, `counted in the row above: the copies for the Desktop ${L.gb(left.copies).toFixed(1)} GB`, true)
    else if (deskFree >= deskNeed) row("free on the Desktop's drive", `${L.gb(deskFree).toFixed(1)} GB free on the drive of ${machine.desktop}`, deskWant, true)
    else fail("free on the Desktop's drive", `${L.gb(deskFree).toFixed(1)} GB free on the drive of ${machine.desktop}`, deskWant, `the drive of the Desktop (${machine.desktop}) has ${L.gb(deskFree).toFixed(1)} GB free, and the test film, the sheet of pictures and the four files need ${L.gb(deskNeed).toFixed(1)} GB there. Make room on that drive`)
  }

  // the browser, opened as the render opens it
  if (rows.some((r) => r.pass === false)) return done('')
  if (!page) return done('')
  const switches = setChromeSwitches(ctx)
  let seen
  try {
    seen = await readPage(ctx, mode)
  } catch (e) {
    // order 422, point 2: a place of the tool that is in the way is said as what it is, and not as a browser that did not open
    if (Place.isInTheWay(e)) throw e
    fail('the browser', 'could not open the page of the build', 'Chrome, in a window, on the page of the build', `Chrome could not open the page of the build: ${String(e.message).split('\n')[0]}`)
    return done('')
  }
  out.page = seen
  out.switches = switches
  const gl = seen.gl
  ctx.say(`browser    ${mode.local ? 'Google Chrome' : 'the pinned browser of the tool tests'} ${seen.browser}, in a window, with ${switches.join(' ')}`)
  ctx.say(`WebGL      vendor: ${gl?.vendor ?? 'none'}`)
  ctx.say(`WebGL      renderer: ${gl?.renderer ?? 'none'}`)
  if (gl) ctx.say(`WebGL      ${gl.version}; largest texture ${gl.maxTexture}, largest render buffer ${gl.maxRenderbuffer}, largest view ${gl.maxViewport.join(' x ')}, ${gl.maxSamples} samples, ${gl.maxDrawBuffers} draw buffers, float buffers ${gl.floatBuffer ? 'yes' : 'no'}`)
  if (mode.local) need('chrome version', L.atLeast(L.versionOf(seen.browser), L.LEAST.chrome), seen.browser, `Chrome ${L.LEAST.chrome[0]} or newer`)
  const verdict = L.drawVerdict({ renderer: gl?.renderer ?? '', cards: machine.cards, allowSoftware: ctx.T.software })
  out.renderer = gl?.renderer ?? ''
  out.software = verdict.software
  const wanted = L.wantedCard(machine.cards)
  if (verdict.ok) row('what draws', gl?.renderer ?? '', wanted ? `the ${wanted.vendor} card (${wanted.name})` : 'a graphics card, not software', verdict.software ? null : true)
  else fail('what draws', gl?.renderer ?? 'nothing', wanted ? `the ${wanted.vendor} card (${wanted.name})` : 'a graphics card, not software', `${verdict.why}${verdict.software ? '' : `. Chrome was started with ${switches.join(' ')} and still drew on the other card. What is left is a setting of the system that this tool does not touch: on Windows, Settings > System > Display > Graphics, add Google Chrome and choose High performance; then run the doctor again`}`)
  if (verdict.ok && verdict.software) ctx.say(`NOTE       ${verdict.why}`)
  if (verdict.ok && verdict.look) look.push(verdict.look)
  if (verdict.ok && verdict.sameName) look.push(verdict.sameName)
  // the one reader of a card's load this tool has comes with the NVIDIA driver
  if (wanted?.vendor === 'NVIDIA') {
    const smi = X.findSmi()
    ctx.say(`card load  ${smi ? `nvidia-smi is at ${smi}: the short test reads the card's load with it while frames are drawn` : 'nvidia-smi was not found, so the short test cannot read the load of the card'}`)
  }
  if (gl) {
    const side = Math.max(mode.master.width, mode.master.height)
    const fits = gl.maxTexture >= side && gl.maxRenderbuffer >= side && Math.min(...gl.maxViewport) >= Math.min(mode.master.width, mode.master.height)
    if (fits) row('size', `textures to ${gl.maxTexture}, render buffers to ${gl.maxRenderbuffer}`, `${mode.master.width} x ${mode.master.height} and more`, true)
    else fail('size', `textures to ${gl.maxTexture}, render buffers to ${gl.maxRenderbuffer}`, `${mode.master.width} x ${mode.master.height} and more`, `this card draws no picture of ${mode.master.width} x ${mode.master.height}: its largest texture is ${gl.maxTexture}`)
  }
  const wrote = L.pageMessages(seen.errors)
  out.pageErrors = wrote.errors
  out.pageWarnings = wrote.warnings
  if (wrote.errors.length) fail('page errors', `${wrote.errors.length} ${wrote.errors.length === 1 ? 'error' : 'errors'}`, 'none', `the page wrote ${wrote.errors.length === 1 ? 'an error' : 'errors'} while it loaded and drew (a shader that does not compile shows here). In full:\n${wrote.errors.join('\n')}`)
  else row('page errors', 'none', 'none', true)
  // what the shader compiler wrote: with the shaders it belongs to where the watch could read them, else as the page wrote it
  const progs = seen.programs
  const other = wrote.warnings.filter((w) => !(progs?.different.length && /Program Info Log/.test(w.text)))
  if (progs?.different.length) {
    const count = progs.different.reduce((n, e) => n + new Set(e.messages.map((m) => `${m.code} ${m.text}`)).size, 0)
    row('shader messages', `${progs.withLog} of ${progs.linked} programs wrote messages, ${count} different ones; listed under this table`, 'noted only: a shader that warns still compiles and draws', null)
    after.push(`what the shader compiler of this machine wrote (it stops nothing; the remote team reads it). Each place and each shader in full: ${short(progs.file)} and the folder shaders-doctor beside it`)
    for (const e of progs.different) {
      const each = new Map()
      for (const m of e.messages) each.set(`${m.code} ${m.text}`, (each.get(`${m.code} ${m.text}`) ?? 0) + 1)
      after.push(`  fragment shader "${e.fragment}", vertex shader "${e.vertex}", ${e.programs} ${e.programs === 1 ? 'program' : 'programs'}:`)
      for (const [text, times] of each) after.push(`      ${times} x  ${text}`)
    }
  }
  if (other.length) {
    row('page warnings', `${other.length} different ${other.length === 1 ? 'warning' : 'warnings'}, in full under this table`, 'noted only', null)
    after.push('the warnings the page wrote while it loaded and drew, each once (they stop nothing; the remote team reads them):')
    for (const w of other) after.push(`  ${w.times} x  ${w.text.replace(/\s*\n\s*/g, ' | ')}`)
  }
  // the maths probe of the tree: what this card and its compiler answer where the shading language leaves it open
  const maths = seen.maths
  out.maths = maths
  if (maths?.lines) {
    const S = await import('./handoff-shaders.mjs')
    const isnan = S.mathsAnswer(maths.lines, 'isnan(nan)')
    row('maths probe', `${maths.lines.length} questions answered${isnan === null ? '' : `; isnan of a value that is not a number answers ${isnan} (1.00 is yes)`}`, 'noted only: the answers are for the remote team', null)
    after.push('what this card and its shader compiler answer to the maths probe of the tree (src/core/maths.ts):')
    after.push(`  ${maths.lines.join('; ')}`)
  } else row('maths probe', maths?.problem ?? 'not asked', 'noted only: the answers are for the remote team', null)
  if (seen.drawProblem) fail('one picture', 'not drawn', 'one picture of one sample, drawn and read back', `the page could not draw its first picture: ${seen.drawProblem}`)
  else if (draw && seen.picture) {
    if (seen.picture.problem) fail('one picture', seen.picture.problem, 'a picture that is not flat', `the first picture came back wrong: ${seen.picture.problem}`)
    else row('one picture', `film B frame 0 at ${mode.format.width} x ${mode.format.height}, 1 sample, drawn and read back in ${seen.picture.seconds.toFixed(1)} s (${mb(seen.picture.bytes)} as a PNG); the page loaded in ${seen.loadSeconds.toFixed(1)} s`, 'drawn, read back, not flat', true)
  }
  if (seen.lost) fail('graphics context', `lost ${seen.lost} ${seen.lost === 1 ? 'time' : 'times'}`, 'never lost', `the graphics context of the page was lost ${seen.lost} ${seen.lost === 1 ? 'time' : 'times'} while one picture was drawn. The card or its driver gave up`)
  return done(`this machine can draw the film: ${gl?.renderer ?? ''}, Chrome ${seen.browser}, engine ${hash}, ${L.gb(free).toFixed(0)} GB free${look.length ? `. ${look.length} ${look.length === 1 ? 'thing is' : 'things are'} marked LOOK in the report for the remote team` : ''}`)
}

// ---------------------------------------------------------------------------------------------------------------------
// Setup: the packages and the build, with this node alone.

export async function setup(ctx) {
  if (!L.nodeOk(process.version)) return { pass: false, why: `this is Node ${process.version}, and the build needs ${L.NODE_WANTED}. Install it with this line, open a new terminal and run setup again: ${L.installLine('node', process.platform)}` }
  X.readTools()
  const npm = X.npmCli()
  if (!npm) return { pass: false, why: `npm was not found beside ${process.execPath}. Node is installed without its npm: install Node again with: ${L.installLine('node', process.platform)}` }
  ctx.say(`installing the packages the lock file names (npm ci, with ${short(npm) === npm ? npm : npm})`)
  const ci = await runFile(ctx, process.execPath, [npm, 'ci', '--no-audit', '--no-fund'])
  if (ci.code !== 0) return { pass: false, why: `the packages could not be installed (npm ci ended with code ${ci.code}). Its last lines:\n${lastLines(ci)}` }
  ctx.say(`packages installed in ${L.hoursText(ci.seconds)}`)
  // the build, as package.json writes it, each step started by this node
  const steps = String(readJson(rel('package.json')).scripts?.build ?? '').split('&&').map((s) => s.trim().split(/\s+/))
  const bin = { tsc: rel('node_modules', 'typescript', 'bin', 'tsc'), vite: rel('node_modules', 'vite', 'bin', 'vite.js') }
  const known = steps.length > 0 && steps.every((s) => (s[0] === 'node' && s[1]) || bin[s[0]])
  if (!known) {
    ctx.say('building (npm run build)')
    const r = await runFile(ctx, process.execPath, [npm, 'run', 'build'])
    if (r.code !== 0) return { pass: false, why: `the build failed (npm run build ended with code ${r.code}). Its last lines:\n${lastLines(r)}` }
  } else {
    for (const s of steps) {
      const args = s[0] === 'node' ? [rel(s[1]), ...s.slice(2)] : [bin[s[0]], ...s.slice(1)]
      ctx.say(`building: ${s.join(' ')}`)
      const r = await runFile(ctx, process.execPath, args)
      if (r.code !== 0) return { pass: false, why: `the build failed at "${s.join(' ')}" (code ${r.code}). Its last lines:\n${lastLines(r)}` }
    }
  }
  const hash = engineHash()
  const built = readOr(rel('dist', 'build.json'))
  if (built?.engineHash !== hash) return { pass: false, why: `the build ended and dist/build.json ${built ? `names engine ${built.engineHash}` : 'is not there'}, where the source is ${hash}` }
  const stamp = readStamp()
  const bad = L.stampProblems(stamp)
  if (bad.length) return { pass: false, why: `the build is made (engine ${hash}), and the stamp is not whole: ${bad.join('; ')}` }
  ctx.say(`engine hash here   ${hash}`)
  ctx.say(`engine hash stamp  ${stamp.engineHash}`)
  if (stamp.engineHash !== hash) return { pass: false, why: `the build is made, and its engine is ${hash} where the stamp was made for ${stamp.engineHash}: ${L.hashCause()}` }
  return { pass: true, why: `the packages are installed and the build is made, engine ${hash}, the stamp's` }
}

// ---------------------------------------------------------------------------------------------------------------------
// Pictures.

async function rgbOfFile(file) {
  const sharp = (await import('sharp')).default
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

/** The pictures of one reference of the stamp, decoded. */
export async function loadReference(ref) {
  const check = (f) => {
    const file = path.join(REFS_DIR, f.file)
    if (!fs.existsSync(file)) throw new Error(`the reference picture ${short(file)} is not in the clone`)
    if (L.sha256File(file) !== f.sha256) throw new Error(`the reference picture ${short(file)} is not the one the stamp names`)
    return file
  }
  const half = await rgbOfFile(check(ref.half))
  const cuts = []
  for (const c of ref.cuts ?? []) cuts.push({ ...c, data: (await rgbOfFile(check(c))).data })
  return { half, cuts, glass: ref.glass ?? [] }
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * The contact sheet: for every reference frame the reference beside what this machine drew, whole at half size and
 * then each cut at full size. One JPEG.
 */
export async function contactSheet(items, file, title) {
  const sharp = (await import('sharp')).default
  const TW = 960
  const TH = 540
  const PAD = 12
  const BAR = 44
  const width = PAD * 3 + TW * 2
  const parts = []
  let y = PAD
  const text = (label, top, size = 24) => parts.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width - PAD * 2}" height="${BAR}"><text x="0" y="${Math.round(BAR * 0.68)}" font-family="Arial, Helvetica, sans-serif" font-size="${size}" fill="#f2f2f2">${esc(label)}</text></svg>`), left: PAD, top })
  text(title, y, 28)
  y += BAR
  text('left: the reference          right: what this machine drew', y, 20)
  y += BAR
  const tile = async (rgb, w, h) => (w === TW && h === TH ? rgb : sharp(rgb, { raw: { width: w, height: h, channels: 3 } }).resize(TW, TH, { fit: 'contain', background: '#101010' }).raw().toBuffer())
  for (const it of items) {
    text(it.label, y)
    y += BAR
    for (const pair of it.pairs) {
      parts.push({ input: await tile(pair.ref, pair.w, pair.h), raw: { width: TW, height: TH, channels: 3 }, left: PAD, top: y })
      parts.push({ input: await tile(pair.here, pair.w, pair.h), raw: { width: TW, height: TH, channels: 3 }, left: PAD * 2 + TW, top: y })
      y += TH
      text(pair.label, y, 18)
      y += Math.round(BAR * 0.8)
    }
    y += PAD
  }
  // order 422, point 2: the picture is made in memory and put at its place as a new file (Place.putFile). The
  // library that makes it is not given the path, so it writes through no link and into no file that lies there
  const jpeg = await sharp({ create: { width, height: y + PAD, channels: 3, background: '#101010' } }).composite(parts).jpeg({ quality: 82, chromaSubsampling: '4:2:0', mozjpeg: true }).toBuffer()
  Place.putFile(file, jpeg)
  return { file, bytes: jpeg.length, width, height: y + PAD }
}

// ---------------------------------------------------------------------------------------------------------------------
// The short test.

const FRAME_LINE = /^(\S+) frame (\d+), .*?: travel ([\d.]+) px, (\d+) samples, ([\d.]+) s .*sha256 ([0-9a-f]{64}), (.+)$/

function chunkRecords(dir, what) {
  const out = []
  let names = []
  try {
    names = fs.readdirSync(path.join(dir, what)).filter((n) => n.endsWith('.json'))
  } catch {}
  for (const n of names.sort()) {
    const r = readOr(path.join(dir, what, n))
    if (r && r.what === what && Number.isInteger(r.first)) out.push({ ...r, file: path.join(dir, what, n.replace(/\.json$/, '.mp4')) })
  }
  return out.sort((a, b) => a.first - b.first)
}

async function fillSimcache(ctx, mode, whats) {
  const t0 = Date.now()
  for (let i = 0; i < 40; i++) {
    const r = await runTool(ctx, 'simcache.mjs', [...whats, ...(mode.local ? ['--local'] : [])])
    if (r.code !== 0) return { ok: false, why: `the checkpoints of the simulation could not be made: ${whyOf(r)}` }
    if (r.tail.some((l) => /complete for engine/.test(l))) return { ok: true, seconds: (Date.now() - t0) / 1000 }
  }
  return { ok: false, why: 'the checkpoints of the simulation were not complete after 40 runs' }
}

async function calibrate(ctx, mode) {
  const r = await runTool(ctx, 'master.mjs', ['--calibrate', ...(mode.local ? ['--local'] : [])])
  if (r.code !== 0) return { ok: false, why: `the calibration picture could not be drawn: ${whyOf(r)}` }
  const c = readOr(CAL_FILE())
  return c ? { ok: true, seconds: c.seconds, sha256: c.sha256 } : { ok: false, why: 'the calibration picture left no record' }
}

// The calibration picture and its record, where the renderer keeps them
const CAL_FILE = () => rel('out', 'work', 'master', 'calibration.json')
const CAL_PNG = () => rel('out', 'work', 'master', 'calibration.png')
// the note the renderer writes beside every still it draws
const CAL_SIDE = () => `${CAL_PNG()}.json`
const shaOfFile = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

/** A second drawing that was cut short left the kept pair under its other name: it comes back before anything else. */
function calibrationHome(ctx, cut = true) {
  // order 422, point 2: only a plain file at the name of a kept file is the kept file, and it is moved onto its
  // place by its name. A link, a folder or anything else at that name or at the place is in the way: it is not
  // followed and not removed, the file at the place stays as it is, and the error says what lies there. The other
  // files are still put back, and the first thing that was in the way is thrown after them
  let first = null
  for (const f of [CAL_FILE(), CAL_PNG(), CAL_SIDE()]) {
    try {
      Place.lookAt(`${f}.kept`)
      if (Place.whatLies(`${f}.kept`) !== 'file') continue
      Place.moveOnto(`${f}.kept`, f)
      if (cut) ctx.note(`put back after a second drawing that was cut short: the kept ${path.basename(f)}`)
    } catch (e) {
      first ??= e
    }
  }
  if (first) throw first
}

/** The records of the finished chunks of film B and of the loop that lie on disk, whatever build and picture they name. */
function engineChunksOnDisk(ctx, mode, parts) {
  const out = []
  // the tool's own small run: while a test runs, the render's chunks stand aside (holdSmallRender)
  const dir = mode.small && fs.existsSync(path.join(ctx.H, 'small-render-chunks')) ? path.join(ctx.H, 'small-render-chunks') : chunksDir(mode)
  for (const part of parts) {
    if (part.what === 'opening') continue
    for (const c of L.chunkLines(part.first, part.last, mode.chunk)) {
      const stem = path.join(dir, part.what, L.chunkFile(part.what, c))
      if (!fs.existsSync(`${stem}.mp4`) || !fs.existsSync(`${stem}.json`)) continue
      const r = readOr(`${stem}.json`)
      out.push({ what: part.what, frames: c.last - c.first + 1, engineHash: r?.engineHash ?? null, renderer: r?.renderer ?? null, machine: r?.machine ?? null, calibration: r?.calibration ?? null })
    }
  }
  return out
}

/**
 * The calibration picture is drawn once for a build on this machine and kept. Every chunk names it, and the films
 * are joined only from chunks that name one and the same, so nothing here replaces a record that the renderer
 * takes: the short test and the render both come through this, however often and in whatever order.
 * Where the record is gone or cannot be read while finished chunks of this machine and build name a picture, the
 * record is written again from their word and nothing is drawn. Where a picture must be drawn although chunks lie
 * on disk, that is said at once with their count: they name another one and are drawn again before the join.
 * `draw: false` only looks and says what would be done (the render's refusals come before anything is drawn).
 * `look: true` (order 410, MUST 9) reads which picture is kept and writes nothing at all.
 */
async function keptCalibration(ctx, mode, hash, parts, { draw = true, look = false } = {}) {
  if (!look) calibrationHome(ctx)
  const { machineId, rendererName } = await import('./browser.mjs')
  const want = { engineHash: hash, renderer: rendererName(mode.local), machine: machineId() }
  const onDisk = engineChunksOnDisk(ctx, mode, parts)
  // order 410, MUST 9: a look writes nothing and puts nothing back. A kept record that stands aside while a second
  // picture is drawn is the kept one
  const record = look && fs.existsSync(`${CAL_FILE()}.kept`) ? readOr(`${CAL_FILE()}.kept`) : readOr(CAL_FILE())
  const step = L.calibrationStep({ record, chunks: onDisk, want })
  if (look) return { ok: true, did: step.do, sha256: step.do === 'draw' ? null : step.sha256, seconds: null, again: 0 }
  const others = (sha) => onDisk.filter((c) => !L.chunkCounts(c, { what: c.what, engineHash: hash, calibration: sha }))
  const again = (list) => `${list.length} finished ${list.length === 1 ? 'chunk' : 'chunks'} (${sum(list.map((c) => c.frames))} frames) on disk ${list.length === 1 ? 'names' : 'name'} another build or another calibration picture, and ${list.length === 1 ? 'is' : 'are'} drawn again before the films are joined`
  if (step.do === 'keep') {
    ctx.say(`the calibration picture of this build on this machine is kept and not drawn again: ${step.sha256.slice(0, 12)}`)
  } else if (step.do === 'restore') {
    const png = CAL_PNG()
    // order 422, point 2: a picture that is not the one of the record is taken away by its name alone, and only
    // where it is a plain file. What else lies there is in the way and is said
    Place.lookAt(png)
    if (Place.whatLies(png) === 'file' && shaOfFile(png) !== step.sha256) Place.takeAway(png)
    writeJson(CAL_FILE(), { sha256: step.sha256, engineHash: want.engineHash, renderer: want.renderer, machine: want.machine, restored: new Date().toISOString(), restoredFrom: `${step.chunks} finished chunks (${step.frames} frames) that this machine drew for this build` })
    ctx.say(`the record of the calibration picture was gone or could not be read, and ${step.chunks} finished ${step.chunks === 1 ? 'chunk' : 'chunks'} (${step.frames} frames) of this build name the picture ${step.sha256.slice(0, 12)}: the record is written again from them and no new picture is drawn, so every chunk goes on naming one picture`)
  } else if (!draw) {
    return { ok: true, did: 'draw', sha256: null, seconds: null, again: others(null).length }
  } else {
    const list = others(null)
    if (list.length) ctx.say(`no calibration picture of this build is kept on this machine and no finished chunk of it names one, so one is drawn. ${again(list)}`)
    const cal = await calibrate(ctx, mode)
    if (!cal.ok) return { ok: false, why: cal.why }
    ctx.say(`the calibration picture is drawn for this build on this machine and kept from here on: ${cal.sha256.slice(0, 12)} (${cal.seconds} s)`)
    return { ok: true, did: 'draw', sha256: cal.sha256, seconds: cal.seconds, again: list.length }
  }
  const list = others(step.sha256)
  if (list.length) ctx.say(again(list))
  return { ok: true, did: step.do, sha256: step.sha256, seconds: readOr(CAL_FILE())?.seconds ?? null, again: list.length }
}

/**
 * Whether this machine draws the calibration picture the same twice: a second one is drawn into the test's own
 * folder and compared with the kept one. The kept pair stands aside under another name meanwhile and comes back
 * whatever happens; it is never replaced. What comes out is a line of the report, no pass and no fail.
 */
async function calibrationTwice(ctx, mode, T) {
  const json = CAL_FILE()
  const png = CAL_PNG()
  const kept = readOr(json)
  if (!kept) return { why: 'no kept record to compare with' }
  const secondJson = path.join(T, 'calibration-second.json')
  const secondPng = path.join(T, 'calibration-second.png')
  // order 422, point 2: every place of these moves is looked at before the first of them: the three files, the
  // names they stand aside under, and the two of the second picture. What lies at one of them and is not a plain
  // file is in the way: nothing is moved, and the error says what lies there. Each move is of a plain file onto a
  // name, and what the second drawing left is taken away by its name alone
  const three = [json, png, CAL_SIDE()]
  for (const f of [...three, ...three.map((x) => `${x}.kept`), secondJson, secondPng]) Place.lookAt(f)
  const keptPng = Place.whatLies(png) === 'file' && shaOfFile(png) === kept.sha256
  // aside: the picture first, then the record. Back: the record first, then the picture. calibrationHome mends a cut
  if (Place.whatLies(CAL_SIDE()) === 'file') Place.moveOnto(CAL_SIDE(), `${CAL_SIDE()}.kept`)
  if (Place.whatLies(png) === 'file') Place.moveOnto(png, `${png}.kept`)
  Place.moveOnto(json, `${json}.kept`)
  let r = null
  let second = null
  try {
    r = await runTool(ctx, 'master.mjs', ['--calibrate', ...(mode.local ? ['--local'] : [])])
    second = r.code === 0 ? readOr(json) : null
    if (second && Place.whatLies(png) === 'file') Place.moveOnto(png, secondPng)
    if (second) writeJson(secondJson, second)
  } finally {
    // what the second drawing left at the three places goes, each by its name alone, and the kept ones come back.
    // Where something is in the way at one of them, the others are still done and the first such thing is thrown
    let first = null
    for (const f of three) {
      try {
        Place.takeAway(f)
      } catch (e) {
        first ??= e
      }
    }
    try {
      calibrationHome(ctx, false)
    } catch (e) {
      first ??= e
    }
    if (first) throw first
  }
  if (!second) return { why: `the second picture could not be drawn: ${r ? whyOf(r) : 'the renderer did not start'}` }
  const out = { sha256: second.sha256, kept: kept.sha256, same: second.sha256 === kept.sha256, seconds: second.seconds }
  if (keptPng && fs.existsSync(secondPng)) {
    const a = await rgbOfFile(png)
    const b = await rgbOfFile(secondPng)
    const apart = a.width === b.width && a.height === b.height ? L.pixelsApart(a.data, b.data, 3) : null
    if (apart) Object.assign(out, apart)
  }
  return out
}

async function makeSound(ctx, file, kind, seconds, { from = null, offset = 0 } = {}) {
  const d = seconds.toFixed(6)
  // order 422, point 2 d: ffmpeg writes the sound under a name in a folder that this tool has just made new, where
  // nothing lay, and what it wrote is moved onto its place by its name (Place.madeByAnother). What lies at the
  // place and is not a plain file is in the way: ffmpeg is not started, and the error says what lies there
  return Place.madeByAnother(file, async (fresh) => (await runFile(ctx, 'ffmpeg', soundArgs(fresh, kind, d, from, offset))).code === 0)
}
/** What ffmpeg is told for a sound of the test: a piece of a final mix, a made up sound, or silence. */
function soundArgs(file, kind, d, from, offset) {
  const args =
    kind === 'mix'
      ? ['-v', 'error', '-nostdin', '-y', '-ss', offset.toFixed(6), '-t', d, '-i', from, '-c:a', 'copy', file]
      : kind === 'tone'
        ? // two channels of noise that share nothing: the one made up sound that takes the bits a real mix takes
          ['-v', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', `anoisesrc=color=white:sample_rate=48000:amplitude=0.25:duration=${d}:seed=7`, '-f', 'lavfi', '-i', `anoisesrc=color=white:sample_rate=48000:amplitude=0.25:duration=${d}:seed=11`, '-filter_complex', '[0:a][1:a]amerge=inputs=2[a]', '-map', '[a]', '-c:a', 'pcm_s16le', file]
        : ['-v', 'error', '-nostdin', '-y', '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000', '-t', d, '-c:a', 'pcm_s16le', file]
  return args
}

/** The two final mixes against the stamp. */
export function soundState(stamp) {
  return ['film-a', 'film-b'].map((k) => {
    const file = rel('audio', 'final', `${k}.wav`)
    return { ...L.soundVerdict(k, `audio/final/${k}.wav`, fs.existsSync(file) ? L.sha256File(file) : '', stamp.sound[k]), file }
  })
}

/** The record of the previews that the short test put on the Desktop: each by its path, with its sha256 and its size. */
export const PREVIEWS = 'desktop-previews.json'
export const NOT_PUT = 'a file lies at that path that this tool has no record of having put there'
/** What the report says where a preview lies beside a file that was left as it is, and why that file was left. */
export const previewBeside = (what, word, name, put) =>
  put.held
    ? `the ${what} of an earlier test, "${name}" on the Desktop, is held open by another program and was left as it is. The ${word} of this test is beside it as "${path.basename(put.at)}"`
    : `"${name}" on the Desktop was left as it is: ${put.left}. The ${word} of this test is beside it as "${path.basename(put.at)}"`

/**
 * Order 422, point 2 (the reader's lines 24 and 66): a preview of the short test on the Desktop, the sheet of
 * pictures or the test film. The tool replaces a file there only where it is the tool's own by its record
 * (out/work/handoff/desktop-previews.json: the path, the sha256 and the size of what the tool put there), and
 * never by a copy into the file in its place: the new file is made exclusively under a fresh name in the same
 * folder and renamed onto the name. Where nothing lies at the name, the copy is made there exclusively. What lies
 * at the name and is not the tool's by that record (a file of another, a file that was changed since, a link, a
 * folder), and a file of the tool's that another program holds open, is left as it is: the preview goes beside
 * it under the name with "(new)", by the same rule. Where that name cannot take it either, nothing is put, and
 * `why` names each path with what lies there.
 * @returns {{ at: string, beside: boolean, held: boolean, left: string, why: string }}
 */
export function putPreview(ctx, from, folder, name) {
  const recordFile = path.join(ctx.H, PREVIEWS)
  const facts = { sha256: L.sha256File(from), bytes: fs.statSync(from).size }
  const read = () => {
    const r = Place.whatLies(recordFile) === 'file' ? readOr(recordFile) : null
    return r?.files && typeof r.files === 'object' ? r.files : {}
  }
  const write = (files) => Place.putJson(recordFile, { what: 'the previews that the short test of this tool put on the Desktop, each by its path, with its sha256 and its size', files })
  const said = []
  let first = null
  for (const to of [path.join(folder, name), path.join(folder, L.besideName(name))]) {
    const lies = Place.whatLies(to)
    const files = read()
    const known = Array.isArray(files[to]) ? files[to] : []
    if (lies !== 'nothing' && !(lies === 'file' && known.some((k) => fileMatches(to, k.sha256, k.bytes)))) {
      const words = lies === 'file' ? NOT_PUT : (Place.IN_THE_WAY[lies] ?? Place.IN_THE_WAY.other)
      said.push(`${to}: ${words}`)
      first ??= { held: false, words }
      continue
    }
    try {
      // the record names the new file before it lies there, beside what it named before: a stop between the two
      // leaves a file at the name that the record still names
      write({ ...files, [to]: [...known, facts] })
      if (lies === 'nothing') fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL)
      else Place.putCopy(from, to)
      write({ ...read(), [to]: [facts] })
      return { at: to, beside: !!first, held: !!first?.held, left: first?.words ?? '', why: '' }
    } catch (e) {
      const held = L.heldOpen(e)
      // a file that came to the name after the look is not the tool's either
      const words = e?.code === 'EEXIST' ? NOT_PUT : L.whyNotAt(to, e)
      said.push(`${to}: ${words}`)
      first ??= { held, words }
      if (!held && e?.code !== 'EEXIST') break
    }
  }
  return { at: '', beside: false, held: false, left: '', why: said.join('; ') }
}

/**
 * A short test that failed leaves one folder for the remote team, where the floors are ruled on: the numbers, the
 * sheet of pictures, what this machine drew and what the doctor found. It lies on the Desktop, or in the work folder
 * when the Desktop cannot be written. The caller puts the report of the test into it, last.
 */
export function keepFailedTest(ctx, result) {
  const since = Date.parse(result.time ?? '') || 0
  const have = []
  const see = (p) => {
    try {
      const s = fs.statSync(path.join(ctx.H, ...p.split('/')))
      if (s.isFile()) have.push({ path: p, ms: s.mtimeMs, bytes: s.size })
    } catch {}
  }
  for (const p of ['test.json', 'doctor.json', 'report-doctor.txt', 'shader-messages-test.txt', 'test/contact-sheet.jpg']) see(p)
  try {
    for (const n of fs.readdirSync(path.join(ctx.H, 'compared'))) see(`compared/${n}`)
  } catch {}
  const picked = L.failedTestPick(have, since)
  const say = (m) => (ctx.say ?? ctx.note)(m)
  for (const folder of failedTestPlaces(ctx, result)) {
    try {
      if (!startBundle(ctx.H, folder, say)) continue
      for (const f of picked) addBundleFile(ctx.H, folder, f.as, (to) => fs.copyFileSync(path.join(ctx.H, ...f.from.split('/')), to, fs.constants.COPYFILE_EXCL))
      return { folder, files: picked.length, bytes: sum(picked.map((f) => f.bytes)), pictures: picked.filter((f) => f.picture).length }
    } catch (e) {
      ctx.note(`the folder of the failed test could not be written as ${folder}: ${e.message}`)
    }
  }
  return null
}

/**
 * Order 422, point 2 (the reader's line 30): where the folder of a failed test may lie. On the Desktop it goes by
 * the Desktop's real path, with every parent resolved, read once here: every look, every file and every removal
 * of this call goes by that path, and the tool names that path. In the clone it lies beside the records.
 */
function failedTestPlaces(ctx, result) {
  const desktop = result.desktop || readOr(path.join(ctx.H, 'doctor.json'))?.machine?.desktop || ''
  return [...(desktop ? [path.join(Place.realFolder(desktop), L.failedTestName())] : []), path.join(ctx.H, 'test-failed')]
}

/** A short test that passed takes away only sealed files of an earlier failed test. */
export function dropFailedTest(ctx, result) {
  const say = (m) => (ctx.say ?? ctx.note)(m)
  for (const folder of failedTestPlaces(ctx, result)) {
    try {
      discardBundle(ctx.H, folder, say)
    } catch (e) {
      ctx.note(`the folder of an earlier failed test could not be taken away (${folder}): ${e.message}`)
    }
  }
}

export function writeFailedTestReport(ctx, folder, text) {
  addBundleFile(ctx.H, folder, 'report-test.txt', (to) => fs.writeFileSync(to, text, { flag: 'wx' }))
}

// The small run of the tool's own tests keeps the chunks of its render where the short test keeps its own (the
// renderer puts both in one folder there; a real render has a folder of its own that the test never touches).
// So a small test sets a small render's chunks aside while it runs and puts them back at its end.
const smallHeld = (ctx) => path.join(ctx.H, 'small-render-chunks')
function holdSmallRender(ctx) {
  if (!ctx.T.small) return
  const here = rel('out', 'master', 'test')
  const held = smallHeld(ctx)
  if (fs.existsSync(held)) return
  const started = (readOr(path.join(ctx.H, 'render-state.json'))?.sessions ?? []).length > 0
  if (started && fs.existsSync(here)) {
    // order 422, point 2: a tree is moved only where it is the tool's own by the record of its trees
    Place.moveTree(ctx.H, here, held)
    ctx.note(`small run: the chunks of the render stand aside in ${short(held)} while the test runs`)
  }
}
function backSmallRender(ctx) {
  if (!ctx.T.small) return
  const here = rel('out', 'master', 'test')
  const held = smallHeld(ctx)
  if (!fs.existsSync(held)) return
  Place.removeTree(ctx.H, here)
  Place.moveTree(ctx.H, held, here)
  ctx.note(`small run: the chunks of the render are back in ${short(here)}`)
}

export async function shortTest(ctx) {
  calibrationHome(ctx)
  holdSmallRender(ctx)
  try {
    return await shortTestOnce(ctx)
  } finally {
    backSmallRender(ctx)
  }
}

async function shortTestOnce(ctx) {
  const rows = []
  const row = (check, found, wanted, pass) => rows.push({ check, found, wanted, pass })
  const result = { pass: false, why: '', rows, time: new Date().toISOString() }
  // order 373, S2: the pack is asked before anything of the test before this one is taken away. A test that is
  // refused for its pack leaves the record of the earlier test, the yes given on it and its work as they were here.
  // Order 392, SHOULD 3: the report of the earlier test, which the yes names by its sha256, is left by the word that
  // writes the reports (carryOut of tools/handoff.mjs): a refusal's report has a file of its own name. The mark
  // `for: 'pack'` says what the refusal was for, so that the status says it only while the pack on disk is wrong.
  // Order 373, S3: the pack is read once here and held as it was opened, and the folder is not read a second time
  const named = readStamp()
  const held = named ? await P.openHeld(PACK_DIR, { named: named.opening?.files, where: short(PACK_DIR) }) : null
  if (held?.why) return { ...result, refused: true, for: 'pack', why: `${held.why}. Nothing was drawn and nothing was compared, and the test before this one, its yes and its work are as they were. ${PACK_NEXT}` }
  if (held) result.pack = held.id
  // a test that begins takes away the record of the test before it, and the yes that was given on that test: a test
  // that dies leaves no older pass behind, and every yes belongs to one test
  // order 422, point 2: each is taken away by its name alone, and only where it is a plain file. A link, a folder
  // or anything else at one of these paths is in the way: it is not removed, and the line that started this work
  // has said so before the work began (inTheWayOf of tools/handoff.mjs)
  for (const f of ['test.json', A.APPROVAL_FILES.render, A.APPROVAL_FILES.asked]) Place.takeAway(path.join(ctx.H, f))
  let onFail = () => {}
  const fail = (why) => {
    onFail()
    result.pass = false
    result.why = why
    return result
  }
  const doc = await doctor(ctx)
  if (doc.machine?.desktop) result.desktop = doc.machine.desktop
  if (!doc.pass) return fail(`the doctor does not pass, so nothing was drawn: ${doc.why}`)
  result.driver = doc.driver ?? ''
  const look = [...(doc.look ?? [])]
  result.look = look
  // the machine is kept awake for as long as this process lives; nothing of the system's settings is changed
  const awake = await X.keepAwake(process.pid)
  ctx.say(`awake: ${awake.how}${awake.pid ? ` (process ${awake.pid})` : ''}`)
  result.awake = awake.how
  const stamp = readStamp()
  const { cfg } = await import('./page.mjs')
  const { machineId } = await import('./browser.mjs')
  const { probeStreams } = await import('./encode.mjs')
  const { procsMemoryHolds } = await import('./master.mjs')
  const mode = modeOf(ctx, cfg)
  const hash = engineHash()
  const T = path.join(ctx.H, 'test')
  // order 422, point 2 (the reader's line 65): a tree is reset, moved or removed only where it is the tool's own by
  // the record of its trees (out/work/handoff/trees.json). A folder at one of these places that the record does
  // not name is in the way: it is not removed, and the line says which path it is
  Place.resetTree(ctx.H, T)
  // the test's own chunks and films: nothing of a real render lives in these two folders. The film tool makes
  // them: the record names each place before it does
  for (const tree of [rel('out', 'master', 'test'), rel('out', 'work', 'master', 'test')]) {
    Place.removeTree(ctx.H, tree)
    Place.claimTree(ctx.H, tree)
  }
  Object.assign(result, { engineHash: hash, machine: machineId(), small: mode.small, software: doc.software === true, renderer: doc.renderer, browser: doc.page.browser, width: mode.format.width, height: mode.format.height, switches: { ...ctx.T } })
  const counts = { 'film-b': L.countsOf(stamp.samples?.['film-b']), loop: L.countsOf(stamp.samples?.loop) }
  const refs = stamp.references.filter((r) => !ctx.T.refs || ctx.T.refs.split('+').includes(`${r.what}:${r.frame}`))
  // order 340, addition 2, b: before a frame of the pack is compared with a reference or made into a chunk, the pack
  // was asked whether it is the one the stamp names and whether it fits the film of this commit (at the top, since
  // order 373, before the test before this one was taken away). The stamp is the one that was read there
  if (!held || !P.samePack(held.id, stamp.opening?.files)) return fail(`the stamp in ${short(STAMP_FILE)} changed while the test began. Nothing was drawn and nothing was compared. ${PACK_NEXT}`)
  const stretch = L.stretchPlan(ctx.T.stretch || (mode.small ? '708-731/6' : ''), stamp.test.stretch, mode.chunk)
  const size = stretch.size
  const memoryHolds = mode.small ? 2 : procsMemoryHolds(os.totalmem())

  // how long, said before anything is drawn
  ctx.say(`the short test: ${refs.length} reference ${refs.length === 1 ? 'frame' : 'frames'} and film B frames ${stretch.first} to ${stretch.last} at ${mode.format.width} x ${mode.format.height}, ${mode.small ? "small and in few samples, a run of the tool's own tests" : "the masters' tier"}`)
  // what this stamp holds to compare with, counted from the stamp itself
  for (const l of L.referencesLines(stamp)) ctx.say(l)
  result.references = { kept: stamp.references.map((r) => `${r.what}:${r.frame}`), stillToDraw: [...(stamp.stillToDraw ?? [])], compared: refs.map((r) => `${r.what}:${r.frame}`) }
  result.where = []
  // the calibration picture: drawn once for a build on this machine and kept, never replaced by a test
  const cal = await keptCalibration(ctx, mode, hash, renderParts(stamp, mode))
  if (!cal.ok) return fail(cal.why)
  // and whether this machine draws it the same twice: a line of the report, no pass and no fail
  const twice = await calibrationTwice(ctx, mode, T)
  ctx.say(`the calibration picture drawn twice on this machine: ${L.twiceLine(twice)}`)
  row('the calibration picture drawn twice', L.twiceLine(twice), `noted only: the kept one (${cal.sha256.slice(0, 12)}) stays and is the one every chunk names`, null)
  if (!(cal.seconds > 0)) cal.seconds = twice.seconds > 0 ? twice.seconds : 0
  const tierSamples = cfg.tiers.review.samplesPerFrame
  const perSampleGuess = (cal.seconds / tierSamples) * ((mode.format.width * mode.format.height) / (cfg.formats.hd.width * cfg.formats.hd.height))
  const samplesAhead = mode.small ? (refs.length + stretch.last - stretch.first + 1) * 2 : sum(refs.filter((r) => r.what !== 'opening').map((r) => r.samples)) + sum(counts['film-b'].slice(stretch.first, stretch.last + 1))
  const guess = samplesAhead * perSampleGuess
  result.calibration = { seconds: cal.seconds, sha256: cal.sha256, did: cal.did, twice: { ...twice, line: L.twiceLine(twice) } }
  // the build this test stands for: a render finds the same again, or it does not start
  result.identity = A.identityOf({ engineHash: hash, stamp, calibration: cal.sha256, renderer: doc.renderer, driver: doc.driver ?? '', chrome: doc.page?.browser ?? '' })
  ctx.say(`the calibration picture took ${cal.seconds} s. By that, the test draws ${samplesAhead} samples in about ${L.hoursText(guess)} (a rough guess before anything is measured)`)
  if (guess > 20 * 60) ctx.say(`THIS MACHINE IS SLOW: the short test will take about ${L.hoursText(guess)}. It goes on by itself and nothing needs doing meanwhile`)

  const sim = await fillSimcache(ctx, mode, ['film', 'loop'])
  if (!sim.ok) return fail(sim.why)
  ctx.say(`the checkpoints of the simulation are made (${L.hoursText(sim.seconds)})`)

  // every program of the film and of the loop compiled once on this machine: what its shader compiler says of each
  const S = await import('./handoff-shaders.mjs')
  const after = []
  result.after = after
  let walk = null
  ctx.say(`every program of the film is compiled once: ${Object.values(S.WALK).flat().length} frames of film B and of the loop, drawn small in one sample`)
  try {
    walk = await S.walkShaders({ lib: rel('tools', 'lib'), dist: rel('dist'), local: mode.local, say: ctx.note })
  } catch (e) {
    row('shaders across the film', `the page could not be walked: ${String(e.message).split('\n')[0]}`, `${Object.values(S.WALK).flat().length} frames drawn small, every program compiled`, false)
  }
  if (walk) {
    const file = path.join(ctx.H, L.SHADER_MESSAGES.test)
    // order 422, point 2: a file of messages is put at its place whole, as a new file, never through a link
    Place.putFile(file, S.shaderList(walk.seen, S.walkHead(walk, [`${L.TITLE}: what the shader compiler wrote, program by program, across the film`, `written   ${new Date().toISOString()}`, `engine    ${hash}`]), { srcDir: rel('src') }))
    Place.removeTree(ctx.H, path.join(ctx.H, 'shaders-test'))
    S.writeShaders(walk.seen, path.join(ctx.H, 'shaders-test'))
    const brief = S.briefLogs(walk.seen)
    const errors = brief.flatMap((e) => e.messages.filter((m) => m.kind === 'error').map((m) => `${e.fragment}: ${m.code} ${m.text}`))
    const frames = Object.values(walk.frames).flat().length
    result.shaders = { file, linked: walk.seen.linked, withLog: walk.seen.logs.length, different: brief, maths: walk.maths, notDrawn: walk.notDrawn, errors: walk.errors }
    row('shaders across the film', walk.notDrawn.length ? `not drawn: ${walk.notDrawn.join('; ')}` : `${frames} frames drawn small, ${walk.seen.linked} programs compiled`, `${frames} frames drawn small, every program compiled`, walk.notDrawn.length === 0)
    row('shader errors', errors.length ? errors.join('; ') : walk.errors.filter((e) => /^(error|pageerror): /.test(e)).join('; ') || 'none', 'none', errors.length === 0 && !walk.errors.some((e) => /^(error|pageerror): /.test(e)))
    row('shader messages', `${walk.seen.logs.length} of ${walk.seen.linked} programs wrote messages, ${brief.length} different ones; in ${short(file)}`, 'noted only: a shader that warns still compiles and draws', null)
    ctx.say(`${walk.seen.linked} programs compiled, ${walk.seen.logs.length} of them with messages of the shader compiler: ${short(file)}`)
    if (brief.length) {
      after.push(`what the shader compiler of this machine wrote across the film (it stops nothing; the remote team reads it). Each place and each shader in full: ${short(file)} and the folder shaders-test beside it`)
      for (const e of brief) {
        const each = new Map()
        for (const m of e.messages) each.set(`${m.code} ${m.text}`, (each.get(`${m.code} ${m.text}`) ?? 0) + 1)
        after.push(`  fragment shader "${e.fragment}", vertex shader "${e.vertex}", ${e.programs} ${e.programs === 1 ? 'program' : 'programs'}:`)
        for (const [text, times] of each) after.push(`      ${times} x  ${text}`)
      }
    }
    if (walk.maths?.lines) after.push('the maths probe of the tree on this card (src/core/maths.ts):', `  ${walk.maths.lines.join('; ')}`)
  }

  // the card's load is read from here until the last chunk of the stretch is drawn
  const wantNvidia = L.wantedCard(doc.machine.cards)?.vendor === 'NVIDIA'
  const cardWatch = X.watchCard()
  let cardRead = false
  const readCard = () => {
    if (cardRead) return
    cardRead = true
    const load = cardWatch.stop()
    const v = L.loadVerdict(load, { wantNvidia, found: load.found, why: load.why })
    result.cardLoad = { ...load, text: v.text }
    row('the card while frames were drawn', v.text, 'noted only: a card that draws is busy', null)
    ctx.say(`card load  ${v.text}`)
    if (v.look) look.push(v.look)
  }
  onFail = () => {
    try {
      cardWatch.stop()
    } catch {}
  }

  // (a) the reference frames
  const sheet = []
  const timed = []
  const drawnDir = path.join(T, 'frames')
  const sharp = (await import('sharp')).default
  const comparedDir = path.join(ctx.H, 'compared')
  Place.resetTree(ctx.H, comparedDir)
  // order 422, point 2 d: the frames are written by another program (tools/shutter-frame.mjs). The folder it
  // writes them into is made new here, exclusively, in the folder of the test that this run has just made new:
  // nothing lay in it, so no frame is written through a link or into a file that lay there. What lies at its name
  // is in the way and is said
  Place.newFolder(drawnDir)
  for (const what of ['film-b', 'loop']) {
    const list = refs.filter((r) => r.what === what)
    if (!list.length) continue
    const seen = new Map()
    const r = await runTool(ctx, 'shutter-frame.mjs', ['--what', what, '--frames', list.map((x) => x.frame).join(','), '--out', short(drawnDir), ...(mode.small ? ['--format', mode.format.id, '--tier', 'samples-2'] : []), ...(mode.local ? ['--local'] : [])], (l) => {
      const m = FRAME_LINE.exec(l)
      if (m) {
        seen.set(Number(m[2]), { samples: Number(m[4]), seconds: Number(m[5]), file: rel(m[7]) })
        ctx.say(`drawn: ${what} frame ${m[2]}, ${m[4]} samples, ${m[5]} s`)
      }
    })
    if (r.code !== 0) return fail(`the reference frames of ${what} could not be drawn: ${whyOf(r)}`)
    for (const ref of list) {
      const got = seen.get(ref.frame)
      if (!got || !fs.existsSync(got.file)) return fail(`${what} frame ${ref.frame} was not drawn: the tool named no file for it`)
      timed.push({ what, frame: ref.frame, samples: got.samples, seconds: got.seconds })
      const here = await rgbOfFile(got.file)
      const loaded = await loadReference(ref)
      const name = `${what} frame ${ref.frame}${ref.name ? ` (${ref.name})` : ''}`
      if (mode.small) {
        // a small picture of few samples is no match for the reference: the numbers are noted and hold nothing
        const quarter = L.half(loaded.half.data, loaded.half.width, loaded.half.height)
        const bad = L.pictureProblem(here.data, here.width, here.height)
        row(`${name}: a picture`, bad || 'it holds a picture', 'no flat or empty frame', !bad)
        if (!bad && quarter.width === here.width) row(`${name}: whole picture, small`, `${L.psnr(here.data, quarter.data).psnr.toFixed(2)} dB, blocks ${L.coarsePsnr(here.data, quarter.data, here.width, here.height).toFixed(2)} dB`, 'noted only: a small draft against the reference', null)
        continue
      }
      if (got.samples !== ref.samples) row(`${name}: samples`, `${got.samples}`, `${ref.samples}, as the reference was drawn`, false)
      const c = L.compareFrame({ here: here.data, width: here.width, height: here.height, ref: loaded, floors: L.floorsOfTest(stamp.floors, ctx.T.floorsHigh === true) })
      for (const x of c.rows) row(`${name}: ${x.check}`, x.found, x.wanted, x.pass)
      ;(result.frames ??= []).push({ what, frame: ref.frame, samples: got.samples, seconds: got.seconds, ...c.numbers, pass: c.pass })
      const h = L.half(here.data, here.width, here.height)
      // what this machine drew is kept beside the reports, so that a frame that fails can be looked at far away
      const stem = path.join(comparedDir, `${what}-${String(ref.frame).padStart(6, '0')}`)
      const raw3 = (data, w, hh) => sharp(data, { raw: { width: w, height: hh, channels: 3 } })
      // order 422, point 2: each picture is made in memory and put at its place as a new file
      Place.putFile(`${stem}-here-half.webp`, await raw3(h.data, h.width, h.height).webp({ lossless: true }).toBuffer())
      Place.putFile(`${stem}-apart-half.png`, await raw3(L.apartPicture(h.data, loaded.half.data, h.width, h.height), h.width, h.height).png().toBuffer())
      for (const cut of loaded.cuts) Place.putFile(`${stem}-here-cut-${cut.name}.webp`, await raw3(L.crop(here.data, here.width, cut), cut.w, cut.h).webp({ lossless: true }).toBuffer())
      sheet.push({ label: `${name}, ${got.samples} samples: whole ${Number.isFinite(c.numbers.psnrWhole) ? c.numbers.psnrWhole.toFixed(2) : 'identical'} dB${c.pass ? '' : '   FAILS'}`, pairs: [{ label: 'the whole picture at half size', ref: loaded.half.data, here: h.data, w: h.width, h: h.height }, ...loaded.cuts.map((cut, k) => ({ label: `cut ${cut.name} at full size, x ${cut.x} y ${cut.y}: ${Number.isFinite(c.numbers.cuts[k].psnr) ? c.numbers.cuts[k].psnr.toFixed(2) : 'identical'} dB`, ref: cut.data, here: L.crop(here.data, here.width, cut), w: cut.w, h: cut.h }))] })
    }
  }
  // the tool's own test of a short test that fails: see floorsOfTest
  if (ctx.T.floorsHigh) row(L.MADE_UP_FAILURE, 'the floors of the drawn frames were raised to 99 dB by a switch', 'no such switch in a real test', false)
  // the opening is never drawn: its reference frame is read from the pack and must be the same picture
  // order 373, S3: from the pack as it was opened at the top of this test
  const pack = held.pack
  for (const ref of refs.filter((r) => r.what === 'opening')) {
    const here = await pack.frame(ref.frame)
    const loaded = await loadReference(ref)
    const c = L.compareFrame({ here, width: pack.width, height: pack.height, ref: loaded, floors: stamp.floors })
    for (const x of c.rows) row(`opening frame ${ref.frame}, read from the pack: ${x.check}`, x.found, x.wanted, x.pass)
    const h = L.half(here, pack.width, pack.height)
    sheet.push({ label: `opening frame ${ref.frame}, read from the pack and never drawn here`, pairs: [{ label: 'the whole picture at half size', ref: loaded.half.data, here: h.data, w: h.width, h: h.height }, ...loaded.cuts.map((cut) => ({ label: `cut ${cut.name} at full size, x ${cut.x} y ${cut.y}`, ref: cut.data, here: L.crop(here, pack.width, cut), w: cut.w, h: cut.h }))] })
  }

  // the contact sheet, made as soon as the frames are compared: a test that stops later still leaves its pictures
  if (sheet.length) {
    const file = path.join(T, 'contact-sheet.jpg')
    const made2 = await contactSheet(sheet, file, `${L.TITLE}: the short test on ${doc.renderer}`)
    result.sheet = { file, bytes: made2.bytes, sha256: L.sha256File(file) }
    ctx.say(`contact sheet: ${file} (${mb(made2.bytes)})`)
    const sheetName = `${L.TITLE} - Test - Contact Sheet.jpg`
    let sheetProblem = ''
    try {
      // order 422, point 2 (the reader's lines 24 and 66): the sheet on the Desktop is put by the rule of
      // putPreview. The sheet of an earlier test that is open in a viewer, and a file at that name that this tool
      // did not put there, stay as they are: the new one goes beside it
      const put = putPreview(ctx, file, Place.realFolder(doc.machine.desktop), sheetName)
      if (put.at) result.sheet.onDesktop = put.at
      else sheetProblem = put.why
      if (put.beside) look.push(previewBeside('sheet of pictures', 'sheet', sheetName, put))
    } catch (e) {
      sheetProblem = String(e?.message ?? e).split('\n')[0]
    }
    // a preview that is not where the reader is sent is a failure of the test, and it is said which one
    row('sheet of pictures: on the Desktop', result.sheet.onDesktop ?? `not copied (${sheetProblem}); it is in the clone as ${file}`, 'copied there', !!result.sheet.onDesktop)
    result.where.push({ label: 'THE SHEET OF PICTURES', path: result.sheet.onDesktop ?? file })
  }

  // one chunk of the opening from the pack, as the full render takes it
  let openingSeconds = null
  if (!mode.small) {
    // cut as the stretch is cut: the encode of the test film reads every chunk of the test and holds them to one size
    const o = await runTool(ctx, 'master.mjs', ['--what', 'opening', '--first', '0', '--last', String(size - 1), '--chunk', String(size), '--pack', PACK_DIR])
    if (o.code !== 0) return fail(`a chunk of the opening could not be made from the pack: ${whyOf(o)}`)
    // order 373, S3: the film tool opened the folder itself for this chunk. Its record names the pack it read, and
    // that pack is held to the one this test opened at its start
    const strange = chunkRecords(rel('out', 'master', 'test'), 'opening').find((r) => !P.samePack(r.pack, held.id))
    if (strange) return fail(`the chunk of the opening was made from ${strange.pack ? `another pack (${P.packShort(strange.pack)})` : 'a pack its record does not name'}, and this test opened ${P.packShort(held.id)}: the pack in ${short(PACK_DIR)} changed while the test ran, so nothing of this test counts. ${PACK_NEXT}`)
    openingSeconds = o.seconds / size
    row('the opening pack', `${size === 1 ? 'frame 0' : `frames 0 to ${size - 1}`} made into a chunk in ${o.seconds.toFixed(1)} s`, 'read from the pack and encoded, never drawn', true)
  }

  // (b) the stretch across the landing, in chunks, through the master tool
  const range = (list) => ['--what', 'film-b', '--first', String(list[0].first), '--last', String(list[list.length - 1].last)]
  const size6 = ['--chunk', String(size)]
  const drawArgs = mode.small ? ['--format', mode.format.id, '--samples', '2', ...size6] : size6
  const local = mode.local ? ['--local'] : []
  const watch = (l) => {
    const m = /^(?:\[\d+\] )?finished (\S+):/.exec(l)
    if (m) ctx.say(`chunk ${m[1]} is finished`)
  }
  const one = await runTool(ctx, 'master.mjs', [...range(stretch.one), ...drawArgs, ...local], watch)
  if (one.code !== 0) return fail(`the stretch could not be drawn with one process: ${whyOf(one)}`)
  let two = null
  if (stretch.two.length) {
    const procs = memoryHolds >= 2 ? ['--procs', '2'] : []
    two = await runTool(ctx, 'master.mjs', [...range(stretch.two), ...drawArgs, ...local, ...procs], watch)
    if (two.code !== 0) return fail(`the stretch could not be drawn with ${procs.length ? 'two processes' : 'one process'}: ${whyOf(two)}`)
    two.procs = procs.length ? 2 : 1
  }
  readCard()
  const records = chunkRecords(rel('out', 'master', 'test'), 'film-b')
  if (records.length !== stretch.chunks.length) return fail(`the stretch should be ${stretch.chunks.length} chunks on disk and is ${records.length}`)
  const wrong = records.filter((r) => L.softwareName(r.graphics) && !ctx.T.software)
  if (wrong.length) return fail(`a chunk of the stretch was drawn in software ("${wrong[0].graphics}")`)
  // what drew is read again from the record of every chunk: a test that drew nothing, or drew elsewhere, is no proof of the card
  const drewOn = [...new Set(records.map((r) => String(r.graphics ?? '')))]
  result.drewOn = drewOn
  row('the same card drew every piece of the test film', drewOn.map((g) => g || 'a record names nothing').join(' | '), doc.renderer, drewOn.length === 1 && drewOn[0] === doc.renderer)
  row('the stretch', `${records.length} chunks of ${size} frames, frames ${stretch.first} to ${stretch.last}, every one verified against its PNGs (least ${Math.min(...records.map((r) => r.verify?.psnr?.least ?? 0))} dB)`, 'drawn in chunks, each verified', records.every((r) => r.verify?.ok === true))
  const flat = sum(records.map((r) => (r.flatFrames ?? []).length))
  const nan = sum(records.map((r) => r.notNumber?.total ?? 0))
  row('no flat frame, no value that is no number', `${flat} flat, ${nan} values that are no number`, 'none', flat === 0 && nan === 0)

  // the test film, through the encode of the masters
  const frames = stretch.last - stretch.first + 1
  const seconds = frames / mode.fps
  const mixes = soundState(stamp)
  // both final mixes against the stamp, one line each: after a plain pass the render never refuses for a mix
  for (const m of mixes) {
    const name = m.which === 'film-a' ? 'film A' : 'film B'
    ctx.say(`the final mix of ${name}: ${m.ok ? `audio/final/${m.which}.wav is here and is the one the stamp names (sha256 ${stamp.sound[m.which]})` : m.why}`)
    row(`the final mix of ${name}`, m.ok ? `here, sha256 ${stamp.sound[m.which]}` : fs.existsSync(m.file) ? 'here, and not the one the stamp names' : 'not in this clone', 'noted here; the full render needs the mix the stamp names, by its sha256', null)
  }
  result.mixes = mixes.map((m) => ({ which: m.which, ok: m.ok, why: m.why }))
  const soundFile = path.join(T, 'sound.wav')
  let soundLine
  const b = mixes.find((s) => s.which === 'film-b')
  if (b.ok && (await makeSound(ctx, soundFile, 'mix', seconds, { from: b.file, offset: stretch.first / mode.fps }))) soundLine = `The test film carries its own piece of the final mix of film B (audio/final/film-b.wav, sha256 ${stamp.sound['film-b']}).`
  else if (ctx.T.tones && (await makeSound(ctx, soundFile, 'tone', seconds))) soundLine = "The test film carries a made up sound, by a switch of the tool's own tests."
  else if (await makeSound(ctx, soundFile, 'silence', seconds)) soundLine = `The test film is silent: ${fs.existsSync(b.file) ? 'audio/final/film-b.wav is here and is not the final mix the stamp names' : 'the two final mixes are not in this clone (they are not in the public repo)'}, so it carries a track of silence. The full render needs both mixes.`
  else return fail('no sound could be made for the test film: ffmpeg wrote no wav')
  ctx.say(soundLine)
  result.sound = soundLine
  const targetMb = Math.max(0.05, round(cfg.deliver.master.final.targetMb['film-b'] * (frames / stamp.frames['film-b']), 3))
  // order 373, MUST 1: the test film is joined from the chunks this test has just looked at, and from no other
  const onlyTest = writeApproved(path.join(T, APPROVED), { engineHash: hash, pack: null, chunks: records.map((r) => ({ what: r.what, first: r.first, last: r.last, file: short(r.file), sha256: L.sha256File(r.file), engineHash: r.engineHash })) })
  // the encode cuts its chunk lines as the stretch was cut
  const enc = await runTool(ctx, 'master.mjs', ['--encode', 'film-b', '--test', '--gaps', '--only', onlyTest, '--sound', soundFile, '--target-mb', String(targetMb), ...(size !== cfg.deliver.master.chunkFrames ? size6 : [])])
  let made = rel('out', 'work', 'master', 'test', mode.names['film-b'])
  let madeRecord = readOr(`${made}.json`)
  // The encoder proves its film as it proves a master. One of its checks cannot hold for two seconds: the bit rate of
  // the sound, which a piece of silence or a quiet piece of the mix does not reach. That one is noted here, and held
  // by the full render, whose films carry their whole mixes. Every other check is held.
  const SOUND_RATE = 'sound bit rate'
  let rateNote = ''
  if (!fs.existsSync(made)) {
    const unproven = made.replace(/\.mp4$/, '.unproven.mp4')
    const u = readOr(`${unproven}.json`)
    const failing = (u?.proof ?? []).filter((x) => x.pass === false)
    if (fs.existsSync(unproven) && failing.length === 1 && failing[0].check === SOUND_RATE) {
      made = unproven
      madeRecord = u
      rateNote = `the sound takes ${failing[0].found} where a whole mix takes ${failing[0].wanted}`
    }
  }
  if (!fs.existsSync(made) || !madeRecord || (!rateNote && (enc.code !== 0 || madeRecord.passed !== true))) return fail(`the test film could not be encoded and proven: ${whyOf(enc)}`)
  const s = probeStreams(made)
  const v = s.video[0] ?? {}
  const a = s.audio[0] ?? null
  const V = cfg.deliver.master.video
  row('test film: size', `${v.width} x ${v.height}`, `${mode.format.width} x ${mode.format.height}`, v.width === mode.format.width && v.height === mode.format.height)
  row('test film: frames', `${madeRecord.frames} (the container says ${v.nb_frames})`, `${frames}`, madeRecord.frames === frames && Number(v.nb_frames) === frames)
  row('test film: rate', `${v.r_frame_rate}`, `${mode.fps}/1`, v.r_frame_rate === `${mode.fps}/1`)
  row('test film: pixel format', `${v.pix_fmt}`, V.pixFmt, v.pix_fmt === V.pixFmt)
  row('test film: codec, profile, level', `${v.codec_name}, ${v.profile}, ${v.level}`, `h264, ${V.profile}, ${Math.round(Number(V.level) * 10)}`, v.codec_name === 'h264' && String(v.profile).toLowerCase() === V.profile && Number(v.level) === Math.round(Number(V.level) * 10))
  row('test film: sound', a ? `${a.codec_name}, ${a.sample_rate} Hz, ${a.channels} channels, ${Number(a.duration).toFixed(3)} s` : 'none', `aac, ${seconds.toFixed(3)} s`, !!a && a.codec_name === 'aac' && Math.abs(Number(a.duration) - seconds) < 0.05)
  row("test film: the encoder's own proof", rateNote ? `${madeRecord.proof.length - 1} of ${madeRecord.proof.length} checks hold; ${rateNote}, which a piece of two seconds cannot show` : `${madeRecord.proof.filter((p) => p.pass === false).length} of ${madeRecord.proof.length} checks fail`, 'none fails but the bit rate of a short piece of sound', rateNote ? null : madeRecord.passed === true)
  const testName = L.testFilmName(mode.format.width, mode.format.height)
  const kept = path.join(T, testName)
  // order 422, point 2: a new copy under a fresh name, renamed onto its place; never a copy into what lies there
  Place.putCopy(made, kept)
  let onDesktop = ''
  try {
    fs.mkdirSync(doc.machine.desktop, { recursive: true })
    // order 422, point 2 (the reader's lines 24 and 66): the film on the Desktop is put by the rule of putPreview.
    // The film of an earlier test that is open in a player, and a file at that name that this tool did not put
    // there, stay as they are: the new one goes beside it, and the test goes on
    const put = putPreview(ctx, made, Place.realFolder(doc.machine.desktop), testName)
    if (!put.at) throw new Error(put.why)
    onDesktop = put.at
    if (put.beside) look.push(previewBeside('test film', 'film', testName, put))
    row('test film: on the Desktop', onDesktop, 'copied there', L.sha256File(onDesktop) === madeRecord.sha256)
  } catch (e) {
    row('test film: on the Desktop', `not copied (${e.message})`, 'copied there', false)
  }
  const filmThere = !!onDesktop && fs.existsSync(onDesktop)
  result.testFilm = { file: filmThere ? onDesktop : kept, bytes: fs.statSync(made).size, sha256: madeRecord.sha256, frames, seconds }
  result.where.unshift({ label: 'THE TEST FILM', path: result.testFilm.file })

  // (c) time, processes and disk
  const first = stretch.one.map((c) => records.find((r) => r.first === c.first))
  // the first frame of a chunk also pays for what the chunk starts with, so it is measured apart
  const timedFrames = first.flatMap((r) => r.frameSamples.map((n, i) => ({ samples: n, seconds: r.frameSeconds[i], head: i === 0 })))
  const inside = timedFrames.filter((f) => !f.head)
  const fitFrames = inside.length >= 4 ? inside : timedFrames
  const cost = L.fitCost(fitFrames) ?? { each: 0, perSample: 0, frames: 0, counts: 0 }
  const heads = inside.length >= 4 ? timedFrames.filter((f) => f.head) : []
  const chunkStart = heads.length ? Math.max(0, sum(heads.map((f) => f.seconds - cost.each - cost.perSample * f.samples)) / heads.length) : 0
  let gainMeasured = 0
  if (two && two.procs === 2) {
    const later = stretch.two.map((c) => records.find((r) => r.first === c.first))
    const alone = sum(later.flatMap((r) => r.frameSamples.map((n) => cost.each + cost.perSample * n))) + chunkStart * later.length
    const wall = Math.max(...[0, 1].map((w) => sum(later.filter((_, i) => i % 2 === w).flatMap((r) => r.frameSeconds))))
    gainMeasured = wall > 0 && later.length >= 2 ? alone / wall : 0
  }
  const rule = L.procsRule({ one: cost.perSample > 0 ? 1 : 0, two: gainMeasured, memoryHolds })
  const gain = rule.procs === 2 ? gainMeasured : 1
  const by = (n) => fitFrames.filter((f) => f.samples === n)
  const at = (n) => (by(n).length ? `${(sum(by(n).map((f) => f.seconds)) / by(n).length).toFixed(2)} s measured on ${by(n).length} frames` : `${(cost.each + cost.perSample * n).toFixed(2)} s by the time estimate`)
  const chunkBytes = sum(records.map((r) => r.bytes)) / records.length
  const pngBytes = timed.length ? Math.max(...timed.map((t) => fs.statSync(path.join(drawnDir, fs.readdirSync(drawnDir).find((n) => n.startsWith(`${t.what}-${String(t.frame).padStart(6, '0')}`)))).size)) : 0
  const disk = mode.small ? null : { chunkMb: round((chunkBytes * (mode.chunk / size)) / 1e6, 1), ...(pngBytes ? { pngMb: round(pngBytes / 1e6, 1) } : {}) }
  const plan = diskNeed(stamp, mode, disk, rule.procs)
  const free = X.freeBytes(rel())
  // a test in the middle of a render is asked for the work that remains, not for a whole new render
  const left = A.diskRemaining(plan, { ...workDone(ctx, stamp, mode), sameDrive: X.sameDrive(rel(), existingFolder(doc.machine.desktop)) })
  row('free disk for the full render', `${L.gb(free).toFixed(1)} GB free`, `${A.remainingText(left)}, with the chunks as large as the test's`, free >= left.total)
  const encodePerFrame = madeRecord.encodeSeconds / frames
  const all = stamp.frames['film-a'] + stamp.frames['film-b'] + stamp.frames.loop
  const batches = Math.ceil(stamp.frames['film-b'] / (mode.chunk * BATCH_CHUNKS)) + Math.ceil(stamp.frames.loop / (mode.chunk * BATCH_CHUNKS))
  const proj = mode.small ? null : L.projection({ counts: { ...addTally(L.tally(counts['film-b']), L.tally(counts.loop)) }, cost, gain, encodeSeconds: encodePerFrame * all + (openingSeconds ?? 0) * stamp.frames.opening, startSeconds: 20, batches, chunkSeconds: chunkStart, chunks: Math.ceil(stamp.frames['film-b'] / mode.chunk) + Math.ceil(stamp.frames.loop / mode.chunk) })
  Object.assign(result, { cost: { each: round(cost.each, 3), perSample: round(cost.perSample, 4), frames: cost.frames, chunkStart: round(chunkStart, 2) }, gainMeasured: round(gainMeasured, 2), procs: rule.procs, procsWhy: rule.why, memoryHolds, disk, diskNeedBytes: left.total, timed, projection: proj })
  ctx.say(`time: a frame of 24 samples takes ${at(24)}, a frame of 96 samples ${at(96)} (the time estimate: ${cost.each.toFixed(2)} s a frame and ${cost.perSample.toFixed(3)} s a sample, from ${cost.frames} frames drawn by one process${chunkStart > 0 ? `, and ${chunkStart.toFixed(1)} s more at the start of each chunk` : ''})`)
  ctx.say(`workers (drawing processes side by side): ${rule.why}. The full render uses ${rule.procs} ${rule.procs === 1 ? 'worker' : 'workers'}`)
  if (proj) {
    ctx.say(`projection: film B and the loop are ${proj.frames} frames, ${L.hoursText(proj.drawSeconds)} of drawing with ${rule.procs} ${rule.procs === 1 ? 'process' : 'processes'}, ${L.hoursText(proj.startSeconds)} of starting browsers, ${L.hoursText(proj.encodeSeconds)} for the opening and the three encodes: ${L.hoursText(proj.seconds)} in all`)
    ctx.say(`disk: at its fullest ${left.leftChunks === left.chunks ? 'the full render holds' : 'what is still to do of the full render holds'} ${L.gb(left.total).toFixed(1)} GB (chunks of ${disk.chunkMb} MB), and ${L.gb(free).toFixed(1)} GB is free`)
    if (proj.seconds > L.TOO_LONG_HOURS * 3600) ctx.say(`MORE THAN ${L.TOO_LONG_HOURS} HOURS: the full render is projected at ${L.hoursText(proj.seconds)} on this machine. Say so in the report; whether it is started is decided by the one who released the film`)
  }

  // what bears on a render of hours: each is a LOOK line of this report, and Brandon's yes for the full render quotes it
  const cleanTime = cleanedSince(ctx)
  result.longRun = [...A.longRunLines({ projectionSeconds: proj?.seconds ?? null, tooLongHours: L.TOO_LONG_HOURS, freeBytes: free, needBytes: left.total, awakeFailed: awake.pid ? '' : awake.how, again: cleanTime ? A.againText(cleanTime) : '' }), ...(doc.longRun ?? [])]
  for (const l of result.longRun) if (!look.includes(l.text)) look.push(l.text)
  // Order 410, MUST 3: the longest silence of each watched tool of this test that ended well goes into the record
  // and the report, and with it the time after which the full render ends work that stands still here. What the
  // full render does and this test did not is named, each by its name, as UNKNOWN in a LOOK line of the report
  const notReached = [
    `the drawing of the loop (tools/master.mjs --what loop), of which this test draws no frame through the film's tool`,
    `film B outside frames ${stretch.first} to ${stretch.last} (tools/master.mjs --what film-b), which are the ${frames} of its ${stamp.frames['film-b']} frames that this test drew`,
    mode.small ? `the opening (tools/master.mjs --what opening), of which a small run of the tool's own tests makes no chunk` : `the opening after frame ${size - 1} (tools/master.mjs --what opening), of which this test made the first ${size === 1 ? 'frame' : `${size} frames`} of ${stamp.frames.opening} into a chunk`,
    `the encode of a whole film and the collecting of its chunks (tools/master.mjs --encode and --collect), which are not watched: no time ends them, and how long they are silent is not measured`,
  ]
  const silence = L.silenceReport({ tools: ctx.watch?.silences?.() ?? [], frameSeconds: mode.small ? 0 : L.fittedFrameSeconds(result.cost, counts), short: ctx.T.still, notReached })
  result.silence = silence.record
  for (const r of silence.rows) row(r.check, r.found, r.wanted, r.pass)
  for (const l of silence.look) if (!look.includes(l)) look.push(l)
  ctx.say(`test film: ${result.testFilm.file} (${mb(fs.statSync(made).size)}, ${frames} frames)`)

  // the test's chunks leave the folder a later encode reads
  Place.moveTree(ctx.H, rel('out', 'master', 'test'), path.join(T, 'chunks'))
  Place.removeTree(ctx.H, rel('out', 'work', 'master', 'test'))
  result.pass = rows.every((r) => r.pass !== false)
  // a picture that passed is not yet a render that can start: what stands in its way is said in the same sentence
  const notReady = L.notReadyReasons({ stamp, sound: mixes, tones: ctx.T.tones === true, small: mode.small })
  result.notReady = notReady
  result.why = result.pass ? `${notReady.length ? 'the picture passed' : 'the short test passed'} on ${doc.renderer}: ${refs.length} reference ${refs.length === 1 ? 'frame' : 'frames'} and ${frames} frames of film B${proj ? `, the full render is projected at ${L.hoursText(proj.seconds)} with ${rule.procs} ${rule.procs === 1 ? 'worker' : 'workers'}` : ''}${look.length ? `. ${look.length} ${look.length === 1 ? 'thing is' : 'things are'} marked LOOK in the report for the remote team` : ''}${notReady.length ? `, and the render is not ready: ${notReady.join('; ')}` : ''}. No full render was started. Stop here` : `the short test did not pass: ${rows.filter((r) => r.pass === false).map((r) => `${r.check} is ${r.found}, wanted ${r.wanted}`).slice(0, 4).join('; ')}. No full render was started`
  return result
}

function addTally(a, b) {
  const out = { ...a }
  for (const [k, n] of Object.entries(b)) out[k] = (out[k] ?? 0) + n
  return out
}

// ---------------------------------------------------------------------------------------------------------------------
// The full render.

export const BATCH_CHUNKS = 6

export const finalsDir = (mode) => (mode.small ? rel('out', 'work', 'master', 'test') : rel('out', 'deliver'))
export const chunksDir = (mode) => (mode.small ? rel('out', 'master', 'test') : rel('out', 'master'))
// Rows of the encoder's own proof that say how well a whole film came out. A draft of a dozen small frames cannot
// hold them, so the small run of the tool's own tests notes them and goes on. A real render holds every row.
const DRAFT_ROWS = ['sound bit rate', "the loop against film B's best hold", 'the wrap']
const proven = (rec, mode) => rec?.passed === true || (mode.small === true && Array.isArray(rec?.draftNoted))
/** Small run only: takes a file whose proof failed on draft rows alone, and names those rows in its record. */
function draftAccept(which, mode) {
  if (!mode.small) return null
  const files = finalFiles(mode)
  const unproven = files[which].replace(/\.mp4$/, '.unproven.mp4')
  const u = readOr(`${unproven}.json`)
  const failing = (u?.proof ?? []).filter((x) => x.pass === false).map((x) => x.check)
  if (!u || !fs.existsSync(unproven) || !failing.length || failing.some((c) => !DRAFT_ROWS.includes(c))) return null
  // order 422, point 2: the film is moved onto its name, its record is made new, the record of the unproven film
  // is taken away by its name alone, and the still is a new copy. Every one of these places is looked at before
  // the first move: what lies at one of them and is not a plain file is in the way, nothing is moved or written,
  // and the error says what lies there
  const png = path.join(chunksDir(mode), 'loop', 'frame-000000.png')
  const still = which === 'loop' && Place.whatLies(png) === 'file'
  for (const f of [unproven, `${unproven}.json`, files[which], `${files[which]}.json`, ...(still ? [files.still] : [])]) Place.lookAt(f)
  Place.moveOnto(unproven, files[which])
  Place.putFile(`${files[which]}.json`, `${JSON.stringify({ ...u, draftNoted: failing }, null, 2)}\n`)
  Place.takeAway(`${unproven}.json`)
  if (still) Place.putCopy(png, files.still)
  return failing
}
export const finalFiles = (mode) => ({
  'film-a': path.join(finalsDir(mode), mode.names['film-a']),
  'film-b': path.join(finalsDir(mode), mode.names['film-b']),
  loop: path.join(finalsDir(mode), mode.names.loop),
  still: path.join(finalsDir(mode), mode.small ? `test-${mode.names.still}` : mode.names.still),
})

/** The parts the render draws, in order. The tool's own tests take short ranges. */
function renderParts(stamp, mode) {
  if (mode.small) return [{ what: 'film-b', first: 0, last: 17 }, { what: 'loop', first: 0, last: 11 }, { what: 'opening', first: 0, last: 11 }]
  return [{ what: 'film-b', first: 0, last: stamp.frames['film-b'] - 1 }, { what: 'loop', first: 0, last: stamp.frames.loop - 1 }, { what: 'opening', first: 0, last: stamp.frames.opening - 1 }]
}

/** A small pack of the opening for the tool's own tests, made from the real one: every frame, at the small size. */
export async function smallPack(ctx, mode, { from = PACK_DIR, named = /** @type {any} */ (undefined), hash = engineHash(), reader = /** @type {any} */ (null), held = /** @type {any} */ (null) } = {}) {
  const dir = path.join(ctx.H, 'small-pack')
  const { buildPack, hasPack, PACK_FILES } = await import('./openingpack.mjs')
  // order 340, addition 2, b and c: the pack is asked first whether it is the one named and fits the film, and a
  // small pack on disk is used again only when it was made from this very pack, with this build, at this size.
  // Order 373, S3: the pack is read once and held as it was opened (`held`, where the caller opened it already), and
  // the small pack is made from those bytes: the folder is not read a second time
  held ??= await P.openHeld(from, { named, where: short(from), reader })
  if (held.why) throw new Error(held.why)
  const made0 = { from: held.id, engineHash: hash, width: mode.format.width, height: mode.format.height }
  let stale = ''
  if (hasPack(dir)) {
    stale = P.smallPackProblem(dir, made0)
    if (!stale) return dir
    // order 422, point 2: the stale pack is removed only where its folder is the tool's own by the record of its trees
    Place.removeTree(ctx.H, dir)
  }
  const sharp = (await import('sharp')).default
  const pack = held.pack
  if (stale) ctx.say(`the small pack in ${short(dir)} is made again, all ${pack.frameCount} frames of it: ${stale}, and this run reads ${P.packShort(made0.from)} with build ${hash}`)
  const made = buildPack({ width: mode.format.width, height: mode.format.height, fps: pack.fps })
  let last = null
  let lastSmall = null
  for (let i = 0; i < pack.frameCount; i++) {
    const rgb = await pack.frame(i)
    if (!last || !last.equals(rgb)) {
      lastSmall = await sharp(rgb, { raw: { width: pack.width, height: pack.height, channels: 3 } }).resize(mode.format.width, mode.format.height, { kernel: 'nearest' }).raw().toBuffer()
      last = rgb
    }
    await made.add(lastSmall)
  }
  const out = await made.finish(pack.states ?? [], pack.background ?? null)
  // each file of the small pack is put at its place whole, as a new file, never through a link
  Place.makeTree(ctx.H, dir)
  Place.putFile(path.join(dir, PACK_FILES.bin), out.bin)
  Place.putFile(path.join(dir, PACK_FILES.manifest), out.manifest)
  writeJson(path.join(dir, P.SMALL_RECORD), P.smallPackRecord(dir, made0))
  return dir
}

// ---------------------------------------------------------------------------------------------------------------------
// Brandon's yes, for the full render and for the upload. The rules are in tools/lib/handoff-approve.mjs.

/** When the film was rendered, delivered and cleaned here and not rendered since: the time the clean passed. Else empty. */
function cleanedSince(ctx) {
  const ended = readOr(path.join(ctx.H, 'ended.json'), {})
  const c = ended?.clean
  const r = ended?.render
  if (c?.state !== 'PASS' || !c.time) return ''
  if (r?.state === 'PASS' && Date.parse(r.time) > Date.parse(c.time)) return ''
  return c.time
}

/** What bears on a render of hours as the machine is now, with the room that what is still to do needs. */
function longRunNow(ctx, { doc, test, stamp, mode, awake = null }) {
  const plan = diskNeed(stamp, mode, test?.disk ?? null, mode.small ? 2 : (test?.procs ?? 1))
  const left = A.diskRemaining(plan, { ...workDone(ctx, stamp, mode), sameDrive: X.sameDrive(rel(), existingFolder(doc.machine.desktop)) })
  const free = X.freeBytes(rel())
  const cleanTime = cleanedSince(ctx)
  const lines = [...A.longRunLines({ projectionSeconds: test?.projection?.seconds ?? null, tooLongHours: L.TOO_LONG_HOURS, freeBytes: free, needBytes: left.total, awakeFailed: awake && !awake.pid ? awake.how : '', again: cleanTime ? A.againText(cleanTime) : '' }), ...(doc.longRun ?? [])]
  return { lines, left, free, cleanTime, plan }
}

/** A preview of the test by path and sha256: where the test left it, or its copy in the clone, whichever still is that file. */
function previewOf(paths, sha) {
  for (const p of paths) {
    try {
      if (p && fs.existsSync(p) && L.sha256File(p) === sha) return { path: p, sha256: sha }
    } catch {}
  }
  return null
}

export async function approve(ctx) {
  const a = A.approveArgs(['approve', ...(ctx.args ?? [])])
  if ('problem' in a) return { pass: false, why: a.problem, refused: true }
  return a.what === 'render' ? approveRender(ctx, a.words) : approveUpload(ctx, a.words)
}

async function approveRender(ctx, words) {
  const fail = (why) => ({ pass: false, why, refused: true })
  const none = 'No yes is recorded'
  const stamp = readStamp()
  const mode = modeOf(ctx, loadCfg())
  const hash = engineHash()
  // the remote team's own lock stands beside this one, and comes first
  const gate = L.renderRefusals({ stamp, engineHash: hash, doctor: { pass: true }, test: { pass: true, engineHash: hash }, sound: [], small: mode.small })
  if (gate.length) return fail(`${gate[0]}. ${none}`)
  const { machineId } = await import('./browser.mjs')
  const machine = machineId()
  const test = readOr(path.join(ctx.H, 'test.json'))
  const again = "Run step 1's test, give Brandon its report, stop"
  if (!test || test.pass !== true) return fail(`the short test has not passed on this machine, so there is nothing for a yes to cover. ${none}. ${again}`)
  if (test.machine !== machine) return fail(`the short test has not passed on this machine: its record names another machine (${test.machine}). ${none}. ${again}`)
  if (!mode.small && (test.small || (test.switches && L.anyTestSwitch(test.switches)))) return fail(`the short test has not passed on this machine as a real test: the one recorded here was a run of the tool's own tests. ${none}. ${again}`)
  if ((test.notReady ?? []).length) return fail(`the short test has not passed on this machine in full: its picture passed, and the full render cannot start yet (${test.notReady.join('; ')}). ${none}. Stop and give Brandon the report of the test`)
  if (!test.identity) return fail(`${A.NO_IDENTITY}. ${none}`)
  const doc = await doctor(ctx)
  if (!doc.pass) return fail(`the doctor does not pass on this machine now: ${doc.why}. ${none}`)
  const cal = await keptCalibration(ctx, mode, hash, renderParts(stamp, mode), { draw: false })
  const identity = A.identityOf({ engineHash: hash, stamp, calibration: cal.sha256 ?? '', renderer: doc.renderer, driver: doc.driver ?? '', chrome: doc.page?.browser ?? '' })
  const diff = A.identityDiff(test.identity, identity)
  if (diff.length) return fail(`${A.buildChanged(diff)}. ${none}`)
  // the mixes the test found are the stamp's still: a yes covers a film that can be made
  const gone = soundState(stamp).filter((m) => !m.ok)
  if (gone.length && !mode.small) return fail(`${A.buildChanged(gone.map((m) => `a final mix that the test found is not that mix now (${m.why})`))}. ${none}`)
  // the report of the test and its two previews, by path and sha256
  const reportFile = path.join(ctx.H, 'report-test.txt')
  if (!fs.existsSync(reportFile)) return fail(`the report of the short test is not in this clone any more (${reportFile}), and a yes names it by its sha256. ${none}. ${again}`)
  const report = { path: reportFile, sha256: L.sha256File(reportFile) }
  const T = path.join(ctx.H, 'test')
  const film = previewOf([test.testFilm?.file, path.join(T, L.testFilmName(mode.format.width, mode.format.height))], test.testFilm?.sha256)
  if (!film) return fail(`the test film of the short test is not the file the test made any more, neither where the test left it (${test.testFilm?.file ?? 'no place recorded'}) nor in the clone, and a yes names it by its sha256. ${none}. ${again}`)
  let sheet = { path: 'none was made by this test', sha256: 'none' }
  if (test.sheet) {
    sheet = previewOf([test.sheet.onDesktop, test.sheet.file], test.sheet.sha256)
    if (!sheet) return fail(`the sheet of pictures of the short test is not the file the test made any more, neither where the test left it (${test.sheet.onDesktop ?? test.sheet.file}) nor in the clone, and a yes names it by its sha256. ${none}. ${again}`)
  }
  // what bears on a run of hours, as the machine is now
  const awake = await X.keepAwake(process.pid)
  awake.stop()
  const now = longRunNow(ctx, { doc, test, stamp, mode, awake })
  if (now.free < now.left.total) return fail(`the drive of the clone has ${L.gb(now.free).toFixed(1)} GB free, and what is still to do of the render needs ${L.gb(now.left.total).toFixed(1)} GB at its fullest. ${none}. Make room on that drive, then run the same approve line again`)
  // order 410, SHOULD 3: a yes covers a render that would start. So the approve line asks the one guard of the
  // render line, the opening pack on disk among it, before anything of a yes is written. It hands in what its own
  // doctor said just now, and the question writes nothing, puts nothing back and draws nothing
  const guard = await renderGuard(ctx, { see: async () => doc, look: true })
  if (guard.why) return fail(`the render line would be refused now and would draw nothing: ${String(guard.said).trim().replace(/[.\s]+$/, '')}. ${none}`)
  // a line that Brandon cannot have read in the test's report goes to him first: the same line a second time records his yes
  const askedFile = path.join(ctx.H, A.APPROVAL_FILES.asked)
  const asked = readOr(askedFile)
  const covered = [...(test.longRun ?? []), ...(asked?.testTime === test.time ? (asked.lines ?? []) : [])]
  const fresh = A.freshLines(now.lines, covered)
  if (fresh.length) {
    writeJson(askedFile, { testTime: test.time, time: new Date().toISOString(), lines: [...(asked?.testTime === test.time ? (asked.lines ?? []) : []), ...fresh] })
    for (const l of fresh) ctx.say(`LOOK  ${l.text}`)
    return fail(`this is new since the test, and the report Brandon read does not say it: ${fresh.map((l) => l.text).join(' | ')}. ${none}. Give Brandon these lines word for word. If he then writes that the full render may start, copy his words into the same line and run it again: ${A.approveLine('render')}`)
  }
  const longTexts = new Set((test.longRun ?? []).map((l) => l.text))
  const made = A.renderApproval({
    words,
    time: new Date().toISOString(),
    machine,
    identity,
    test: { time: test.time, report, film, sheet },
    projection: test.projection?.seconds > 0 ? { seconds: test.projection.seconds, procs: test.procs ?? 1 } : null,
    disk: { needBytes: now.left.total, freeBytes: now.free },
    longRun: now.lines,
    look: (test.look ?? []).filter((l) => !longTexts.has(l)),
    small: mode.small,
  })
  writeJson(path.join(ctx.H, A.APPROVAL_FILES.render), made.record)
  for (const l of made.lines) ctx.say(l)
  return { pass: true, why: `the full render is approved on this machine, by Brandon's words "${words}", for the build and the test named above. The record is ${short(path.join(ctx.H, A.APPROVAL_FILES.render))}. Next: node tools/handoff.mjs render` }
}

async function approveUpload(ctx, words) {
  const fail = (why) => ({ pass: false, why, refused: true })
  const delivered = readOr(path.join(ctx.H, 'deliver.json'))
  const checked = readOr(path.join(ctx.H, 'check.json'))
  const packHere = readStamp()?.opening?.files ?? null
  if (!A.deliveryStands(delivered, checked, packHere)) return fail(A.uploadApprovalProblems({ approval: null, delivered, repo: null, checked, pack: packHere })[0])
  for (const f of delivered.files ?? []) {
    let size = -1
    try {
      size = fs.statSync(f.file).size
    } catch {}
    if (size !== f.bytes) return fail(`${f.file} is not on the Desktop any more as it was delivered, so no yes for the upload is recorded. Run the delivery again: node tools/handoff.mjs deliver`)
  }
  // GitHub is asked now which repository this clone belongs to and whether it is private: his yes names both
  const { uploadGround } = await import('./handoff-upload.mjs')
  const g = await uploadGround(ctx)
  // the same sentences as the upload's own, with the line that is run again named as it is here
  if (g.refuse) return fail(`no yes for the upload is recorded: ${g.refuse.replace(/the upload line/g, 'the approve line')}`)
  const made = A.uploadApproval({
    words,
    time: new Date().toISOString(),
    repo: { owner: g.repo.owner, name: g.repo.repo, slug: g.repo.slug },
    isPrivate: g.isPrivate === true,
    files: delivered.files.map((f) => ({ kind: f.kind, name: path.basename(f.file), bytes: f.bytes, sha256: f.sha256 })),
    deliverTime: delivered.time ?? '',
  })
  writeJson(path.join(ctx.H, A.APPROVAL_FILES.upload), made.record)
  for (const l of made.lines) ctx.say(l)
  return { pass: true, why: `the upload is approved on this machine, by Brandon's words "${words}", for the repository and the files named above. The record is ${short(path.join(ctx.H, A.APPROVAL_FILES.upload))}. Next: node tools/handoff.mjs upload` }
}

/** The first thing the upload asks: whether the delivery passed and Brandon's yes for this upload is recorded here. Empty when it is, else the refusal. */
export function uploadGate(ctx, repo) {
  return A.uploadApprovalProblems({ approval: readOr(path.join(ctx.H, A.APPROVAL_FILES.upload)), delivered: readOr(path.join(ctx.H, 'deliver.json')), repo, checked: readOr(path.join(ctx.H, 'check.json')), pack: readStamp()?.opening?.files ?? null })[0] ?? ''
}

// ---------------------------------------------------------------------------------------------------------------------
// Which finished chunks count, and the tool's own ledger of them.

const ledgerFile = (ctx) => path.join(ctx.H, A.APPROVAL_FILES.ledger)
function readLedger(ctx) {
  const l = readOr(ledgerFile(ctx))
  return { drawn: l?.drawn ?? {}, rejected: l?.rejected ?? [] }
}
const chunkKey = (what, c) => `${what}/${L.chunkFile(what, c)}`
/** Where the film's tool keeps its frames in work: the short test and the tool's own small run have a folder of their own. */
const framesDir = (mode) => (mode.small ? rel('out', 'work', 'master', 'test') : rel('out', 'work', 'master'))
const framesFolder = (mode, what, c) => path.join(framesDir(mode), what, `frames-${String(c.first).padStart(6, '0')}-${String(c.last).padStart(6, '0')}`)

/**
 * Order 410, MUST 4: the PNGs of a chunk in work that the film's tool keeps at its next start and does not draw
 * again, read as tools/master.mjs reads them (frameOnDisk): a whole PNG of the run's size with its own record
 * beside it. `pngOk` is the film tool's own check of a PNG (tools/lib/frames.mjs). The film's tool writes no frame
 * line for a frame it keeps, so the render counts them here.
 */
export function keptPngs({ folder, chunk, engine, format, pngOk }) {
  const kept = []
  for (let i = chunk.first; i <= chunk.last; i++) {
    const f = path.join(folder, `${String(i).padStart(6, '0')}.png`)
    if (!pngOk(f, format)) continue
    const side = readOr(f.replace(/\.png$/, '.json'))
    if (typeof side?.sha256 === 'string' && side.index === i && (!engine || Number.isInteger(side.samples))) kept.push(i)
  }
  return kept
}

/**
 * Order 410, MUST 4: the frames a render has done, as its heartbeat and the stop count them: the frames of the
 * finished chunks, the PNGs kept in work of the chunks that are not finished, and the frames drawn since.
 * `finished()` gives the first number and `kept()` the second as a list of "part/frame", both from the disk;
 * `read()` reads both again; `line(part, l)` takes a line of the film's tool and says whether it was a frame line.
 * A kept PNG that the film's tool draws again after all is counted once.
 */
export function framesCounter({ finished, kept }) {
  let whole = 0
  let keptAtRead = 0
  let lying = new Set()
  let drawn = 0
  const read = () => {
    whole = finished()
    lying = new Set(kept())
    keptAtRead = lying.size
    drawn = 0
  }
  read()
  return {
    read,
    line(part, l) {
      const m = / · frame (\d+) · /.exec(l)
      if (!m) return false
      // a kept PNG the film's tool draws again was counted when it was read
      if (!lying.delete(`${part}/${Number(m[1])}`)) drawn++
      return true
    },
    /** frames done in all: finished chunks, PNGs kept in work, frames drawn since the last reading */
    done: () => whole + keptAtRead + drawn,
    /** frames done that lie in no finished chunk yet */
    beyondChunks: () => keptAtRead + drawn,
    /** PNGs kept in work at the last reading */
    kept: () => keptAtRead,
  }
}

/**
 * Whether a chunk on disk counts for the approved render, and why not. `now()` gives the build of the approved
 * test, the kept calibration picture and the ledger. The bytes of a chunk are read once for as long as the file
 * stays as it is.
 */
function chunkJudge(mode, now) {
  const sums = new Map()
  return (what, c) => {
    const stem = path.join(chunksDir(mode), what, L.chunkFile(what, c))
    if (!fs.existsSync(`${stem}.json`) || !fs.existsSync(`${stem}.mp4`)) return { there: false, why: 'it is not on disk' }
    const st = fs.statSync(`${stem}.mp4`)
    const at = `${stem}|${st.size}|${st.mtimeMs}`
    if (!sums.has(at)) sums.set(at, L.sha256File(`${stem}.mp4`))
    const k = now()
    const key = chunkKey(what, c)
    const record = readOr(`${stem}.json`)
    return { there: true, record, stem, key, bytesSha: sums.get(at), why: A.chunkProblem({ what, record, bytesSha: sums.get(at), identity: k.identity, calibration: k.calibration ?? '', drawn: k.ledger.drawn[key] ?? null, rejected: k.ledger.rejected, key, pack: what === 'opening' ? k.pack?.() ?? null : null }) }
  }
}

/**
 * A chunk that does not count leaves the folder of the chunks for good: its film is deleted, its record is kept, and
 * the ledger names it.
 * @returns {{ path: string, why: string, inTheWay: string | null }[]} what of the film still lies there and why
 *   it was not removed (order 433, point 2): nothing where the film is gone
 */
export function rejectChunk(ctx, mode, ledger, what, c, v) {
  const dir = path.join(ctx.H, 'rejected')
  Place.makeTree(ctx.H, dir)
  const name = `${L.chunkFile(what, c)}-${Date.now().toString(36)}.json`
  try {
    if (v.record) writeJson(path.join(dir, name), { ...v.record, rejected: { why: v.why, time: new Date().toISOString() } })
  } catch {}
  // the ledger is written first: whatever happens to the files after this line, this chunk is never taken again
  ledger.rejected.push({ key: v.key, time: v.record?.time ?? '', sha256: v.record?.sha256 ?? '', why: v.why, at: new Date().toISOString(), record: v.record ? short(path.join(dir, name)) : '' })
  delete ledger.drawn[v.key]
  writeJson(ledgerFile(ctx), ledger)
  // then its film, its record and its frames leave the folders of the render. A file that another program holds
  // stays where it is and is still rejected: the render then ends at this chunk, with the reason
  // Order 422, point 2: each file goes by its name alone and only where a plain file lies there, in a folder that
  // is a real folder. A part is named by the record of the chunk: only a plain name is taken from it, so that no
  // path a record holds leads out of the folder of the chunks. The frames in work go as a tree of the tool's own
  // Order 433, point 2: what still lies there after this is given back with the reason, so that the render says
  // that a film is deleted only when it is gone. The record of the chunk leaves after its film: while the film
  // lies there the record stays beside it, and the next start of the render meets the pair again as rejected
  /** @type {{ path: string, why: string, inTheWay: string | null }[]} */
  const left = []
  const gone = (f) => {
    const kind = Place.whatLies(f)
    if (kind === 'nothing') return
    const chain = Place.chainWhy(f)
    if (chain) return void left.push({ path: f, why: chain.words, inTheWay: chain.path })
    if (kind !== 'file') return void left.push({ path: f, why: Place.IN_THE_WAY[kind], inTheWay: f })
    try {
      fs.rmSync(f, { force: true })
      if (Place.whatLies(f) !== 'nothing') left.push({ path: f, why: 'the system took the removal and the file is still there', inTheWay: null })
    } catch (e) {
      left.push({ path: f, why: `the system did not let the tool remove it: ${String(e?.code ?? e?.message ?? e).split('\n')[0]}`, inTheWay: null })
    }
  }
  for (const p of v.record?.parts ?? []) if (L.plainName(p?.file)) gone(path.join(chunksDir(mode), what, p.file))
  for (const ext of ['mp4', 'jpg']) gone(`${v.stem}.${ext}`)
  if (!left.length) gone(`${v.stem}.json`)
  try {
    Place.removeTree(ctx.H, framesFolder(mode, what, c))
  } catch {}
  return left
}

/**
 * The ledger says what was read before the first frame of each chunk. Frames that lie in work from an earlier
 * start under another reading, or under none, are deleted: a chunk is drawn whole by one build. Order 422, point 2:
 * the folder of such frames is removed only where it is the tool's own by the record of its trees; a folder there
 * that the record does not name is in the way, and the error names its path.
 */
export function framesOfOneReading(ctx, mode, ledger, what, batch, read, done = () => false) {
  for (const c of batch) {
    if (done(what, c)) continue
    const key = chunkKey(what, c)
    const had = ledger.drawn[key]
    const frames = framesFolder(mode, what, c)
    if (fs.existsSync(frames) && (!had || had.driver !== read.driver || had.chrome !== read.chrome || had.renderer !== read.renderer)) {
      Place.removeTree(ctx.H, frames)
      ctx.say(`the frames in work of ${L.chunkFile(what, c)} were drawn ${had ? 'under another card, driver or browser' : 'before the tool recorded what drew them'}: they are deleted and the chunk is drawn whole`)
    }
    ledger.drawn[key] = { ...read }
  }
}

/** Order 373, MUST 1: the list of the chunks a join may take, beside the records of the handoff. */
export const APPROVED = 'approved-chunks.json'
/** The order the parts are joined in: the opening before film B. */
const ORDER = ['opening', 'film-b', 'loop']
/** What each film is joined from, as JOINS of tools/lib/master.mjs says it (a test holds the two to each other). */
export const JOINS = { 'film-b': ['film-b'], 'film-a': ['opening', 'film-b'], loop: ['loop'] }
function writeApproved(file, list) {
  writeJson(file, { time: new Date().toISOString(), ...list })
  return file
}

/**
 * Why a film's record does not name the chunks of the approved list, in one line, or '' when it does: the same
 * chunks, by their sha256 and in their order, and for a film with the opening the pack `pack`. `rec` is the record
 * the film tool writes beside a film, `approved` the chunks of the list.
 */
export function filmOfApproved(which, rec, approved, pack) {
  if (!rec) return 'the film has no record'
  const want = approved.filter((c) => JOINS[which].includes(c.what)).sort((a, b) => JOINS[which].indexOf(a.what) - JOINS[which].indexOf(b.what) || a.first - b.first)
  const got = rec.chunks ?? []
  if (!want.length) return 'the list of approved chunks names no chunk of this film'
  if (got.length !== want.length) return `its record names ${got.length} chunks and ${want.length} passed`
  for (let i = 0; i < want.length; i++) {
    const g = got[i]
    const w = want[i]
    if (g.what !== w.what || g.first !== w.first || g.last !== w.last) return `its chunk ${i + 1} is ${g.what} ${g.first} to ${g.last}, and the one that passed is ${w.what} ${w.first} to ${w.last}`
    if (g.sha256 !== w.sha256) return `its chunk ${w.what} ${w.first} to ${w.last} has the sha256 ${String(g.sha256).slice(0, 12)}, and the one that passed has ${String(w.sha256).slice(0, 12)}`
    if (w.what === 'opening' && !P.samePack(g.pack, pack)) return `its chunk of the opening ${w.first} to ${w.last} is ${g.pack ? `of another pack (${P.packShort(g.pack)})` : 'of a pack its record does not name'}, and this render reads ${P.packShort(pack)}`
  }
  if (JOINS[which].includes('opening') && !P.samePack(rec.pack, pack)) return `its record ${rec.pack ? `names another opening pack (${P.packShort(rec.pack)})` : 'does not name the opening pack'}, and this render reads ${P.packShort(pack)}`
  return ''
}

/**
 * The pack a chunk of the opening must have been made from to count for a render: the pack the stamp names. The
 * tool's own small run reads a small pack that was made from it, and that one counts only for as long as it was made
 * from the pack the stamp names now, with this build, at this size. Else no chunk of the opening counts (null): so
 * the small run takes the same road after a change of pack as the render of the film does (order 373, MUST 2).
 */
export function renderPack(mode, stamp, smallDir, hash) {
  const named = stamp?.opening?.files ?? null
  if (!mode.small) return named
  return P.smallPackProblem(smallDir, { from: named, engineHash: hash, width: mode.format.width, height: mode.format.height }) ? null : P.packIdentity(smallDir)
}

/**
 * Order 410, MUST 9: what the machine says now, by a look alone: the cards and the driver the system names, and
 * Chrome on an empty page for the card that draws and for its version, as the render reads them before every
 * batch. No page of the build is loaded and nothing is drawn. It answers in the doctor's form, so that the guard of
 * the render reads it in the doctor's place: `pass` is false where the machine could not be read, or where Chrome
 * draws on another card than it must.
 * Order 414 a (3): where the look itself did not come about (Chrome could not be opened, or did not answer in
 * time) that is no refusal and no pass of the machine: `notAsked` says what could not be looked at and why, and
 * `pass` stays true so that nothing is made of it but what it is. The Chrome of a look
 * gets a folder of its own for its profile. Before the look ends, every process that was started with that folder
 * is ended and the folder is taken away, in the good case too.
 * Order 423 c: `notAsked` says what and why, and not how long: the wait is said at one place for every way in
 * which the look does not come about (L.askRenderGuard, which measures it from its own first step). For that
 * place the look notes on `ctx.look`, where the caller hands one in, the moment it gave up (`gaveUp`), what it
 * could not look at and why (`notAsked`), what became of its Chrome (`then`), and what a look that came about
 * left alone (`left`). So what the look noted is said whatever the guard finds after it.
 * @param {any} ctx
 * @param {any} mode
 * @param {any} [read] the machine, where the caller has read it just now
 */
export async function lookAtMachine(ctx, mode, read = null) {
  const first = (e) => String(e?.message ?? e).split('\n')[0]
  // order 423 c: the one way out of a look that did not come about. The moment it gave up and what it could not
  // look at are noted at once, so that they are said where a later step of this look or of the guard throws too
  const note = ctx.look ?? {}
  const gaveUp = (notAsked) => {
    note.gaveUp ||= Date.now()
    note.notAsked = notAsked
  }
  const notCome = (machine, driver, notAsked, then = '') => {
    gaveUp(notAsked)
    note.then = then
    return { pass: true, why: '', machine, driver, look: true, notAsked, then }
  }
  let machine = read
  if (!machine) {
    try {
      machine = X.readMachine()
    } catch (e) {
      return { pass: false, why: `the machine could not be read: ${first(e)}`, look: true }
    }
  }
  const driver = A.driverText({ platform: process.platform, os: machine.os, cards: machine.cards, wanted: L.wantedCard(machine.cards) }).text
  // the switches Chrome is started with are set for this look alone, and put back as they were. This Chrome is not
  // put on record among the browsers of a render (no profile folder of the handoff is made for it): it is open
  // for one question and is closed here. Its profile and what else it writes lie in a folder this look makes
  const temp = ['TMPDIR', 'TMP', 'TEMP']
  const kept = { args: process.env.SHOWCASE_LOCAL_ARGS, profile: process.env[PROFILE_ENV], temp: temp.map((k) => process.env[k]) }
  const back = (name, value) => (value === undefined ? delete process.env[name] : (process.env[name] = value))
  let folder
  // order 423 a: a browser of this look is not older than the folder of this look
  const since = Date.now()
  try {
    folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), LOOK_FOLDER)))
  } catch (e) {
    return notCome(machine, driver, `Chrome was not opened to ask which card draws: a folder for it could not be made in ${os.tmpdir()} (${first(e)})`)
  }
  /** @type {{ browser: any, program: string | null }} */
  const held = { browser: null, program: null }
  let seen = null
  let failed = ''
  let timer
  // order 430 b: the tool takes hold of the process that the library starts for this look, by the handle Node
  // makes for it, so that this Chrome is ended through that handle and never by the library's forced path
  const hold = holdChrome(folder, { own: true })
  try {
    setChromeSwitches({ T: ctx.T })
    delete process.env[PROFILE_ENV]
    // order 430 a: the program of the Chrome of this look is the one this tool gives the library to start. It is
    // known here, before a Chrome is started and before any process is looked at, and no process adds to it
    held.program = await chromeGiven(mode)
    for (const k of temp) process.env[k] = folder
    // a Chrome that does not answer is not waited for without end: then nothing is known, and that is said
    const late = new Promise((_, no) => (timer = setTimeout(() => no(new Error(LOOK_LATE)), LOOK_SECONDS * 1000)))
    const asking = readRenderer(mode, held)
    asking.catch(() => {})
    seen = await Promise.race([asking, late])
  } catch (e) {
    failed = first(e) === LOOK_LATE ? LOOK_LATE : `Chrome could not be opened to ask which card draws (${first(e)})`
    // the moment the look gave up: its wait ends here, before what is left of that Chrome is ended
    gaveUp(failed)
  } finally {
    clearTimeout(timer)
    hold.heard()
    back('SHOWCASE_LOCAL_ARGS', kept.args)
    back(PROFILE_ENV, kept.profile)
    temp.forEach((k, i) => back(k, kept.temp[i]))
  }
  // the browser of this look is ended before the look ends: first asked to close, for a short time, then every
  // process that is shown to be this look's own Chrome, or to be started by it, is ended by its number as the very
  // process that was looked at, and the folder is taken away (order 423 a). A process that only names the folder
  // is not the tool's and is left alone; one that the tool cannot show to be its own is left alone and named.
  // Order 430 b: the library's own child is ended through its own handle, right after the first look at what it
  // started, so that the library's forced path (the tree on Windows, the group elsewhere) finds it ended
  if (failed && held.browser) await Promise.race([Promise.resolve().then(() => held.browser.close()).catch(() => {}), new Promise((r) => setTimeout(r, LOOK_CLOSE_SECONDS * 1000))])
  const end = await endBrowsersOf(folder, { since, program: held.program, child: hold.child() })
  const said = lookEnded(end, folder, !!held.browser)
  // what became of the Chrome of this look, as it was measured just now
  if (failed) return notCome(machine, driver, failed, said.then)
  if (said.after) note.left = said.after
  const verdict = L.drawVerdict({ renderer: seen.renderer, cards: machine.cards, allowSoftware: ctx.T.software })
  return { pass: verdict.ok, why: verdict.ok ? '' : verdict.why, machine, driver, renderer: seen.renderer, page: { browser: seen.browser }, look: true, left: said.after }
}

/**
 * Order 423 a: what became of the Chrome of a look, as the ending measured it, in the words of the look.
 * @param {{ ended: number, left: number[], unshown: { pid: number, why: string }[], folder: boolean, asked: boolean }} end what `endBrowsersOf` gave
 * @param {string} folder the folder of the look
 * @param {boolean} opened whether Chrome was opened by this look at all
 * @returns {{ then: string, after: string }} `then` goes behind the wait of a look that did not come about;
 *   `after` is a sentence of its own for a look that came about (no dot at its end), and is empty where every
 *   process of that Chrome is gone and its folder is taken away
 */
export function lookEnded(end, folder, opened) {
  const count = (k) => `${k} ${k === 1 ? 'process' : 'processes'}`
  const one = end.unshown.length === 1
  const alone = end.unshown.length
    ? `${count(end.unshown.length)} that ${one ? 'names' : 'name'} the folder of this look ${one ? 'was' : 'were'} left alone, because the tool could not show ${one ? 'it' : 'them'} to be the Chrome it had started: ${end.unshown.map((u) => `${u.pid} (${u.why})`).join(', ')}`
    : ''
  const notEnded = `${count(end.left.length)} of that Chrome could not be ended (${end.left.join(', ')})`
  const notListed = 'the processes of this machine could not be listed, so the tool does not know whether a Chrome of this look is still open'
  const kept = `the folder of this look could not be taken away (${folder})`
  const away = end.folder ? ' and took its folder away' : ''
  let then = ''
  if (!end.asked) then = `; ${notListed}`
  else if (end.left.length) then = `; ${notEnded}`
  else if (end.ended) then = `, then ended that Chrome (${end.ended === 1 ? '1 process by its number' : `${end.ended} processes by their numbers`})${away}`
  else if (opened && !alone) then = `, then closed that Chrome${away}`
  if (end.asked && alone) then += `; ${alone}`
  if (!end.folder) then += `; ${kept}`
  const parts = []
  if (!end.asked) parts.push(notListed)
  else {
    if (end.left.length) parts.push(notEnded)
    if (alone) parts.push(alone)
  }
  if (!end.folder) parts.push(kept)
  return { then, after: parts.length ? `After the look at Chrome on an empty page, ${parts.join('; ')}` : '' }
}

/** How long the look waits for Chrome on an empty page, and what it says where Chrome did not answer in that time. */
const LOOK_SECONDS = 30
const LOOK_LATE = `Chrome did not answer within ${LOOK_SECONDS} s on an empty page`
/** How long a Chrome that did not answer is given to close when asked, before it is ended by its number. */
const LOOK_CLOSE_SECONDS = 5
/** The first part of the name of the folder a look makes for its Chrome, in the folder for temporary files. */
export const LOOK_FOLDER = 'snow-globe-look-'

/**
 * Order 414 a (1): what the status and the stop of a render look at before they name the render line. First what
 * can be known without a picture, by the doctor's own rows: the place, the machine, the tools, the stamp, the
 * engine, the build and the room on the disk. Where one of them does not pass, that is the answer, in the doctor's
 * words, and no Chrome is opened. Else the look at the card that draws and at Chrome.
 */
export async function lookBeforeRender(ctx, mode) {
  const doc = await doctor(ctx, { page: false })
  if (!doc.pass) return { ...doc, look: true }
  return lookAtMachine(ctx, mode, doc.machine)
}

/**
 * The first words of a render that is refused for what `L.renderRefusals` or the opening pack says. Order 430 f,
 * Two: they do not say that nothing was drawn, since the doctor of the line drew its probe before the refusal.
 * Every refusal that follows the doctor says `A.NOT_STARTED` in its place.
 */
const RENDER_REFUSED = 'the full render is refused: '

/**
 * Which finished chunks count for the render of this clone: the judge of the chunks, held to the build the short
 * test on record passed on, to the tool's ledger and to the pack this render reads. The guard of the render makes
 * it so, and the count of a stop makes it so (order 418 a).
 */
function renderJudge(ctx, mode, stamp, hash, test, ledger) {
  const packNow = () => renderPack(mode, stamp, path.join(ctx.H, 'small-pack'), hash)
  const judge = chunkJudge(mode, () => ({ identity: test?.identity ?? {}, calibration: test?.identity?.calibration ?? '', ledger, pack: packNow }))
  return { packNow, judge }
}

/**
 * Order 418 a: the frames of a render that lie on disk, counted from the disk alone: `finished()` gives the frames
 * of the finished chunks that count, `kept()` the PNGs in work of the chunks that are not finished which the
 * film's tool keeps at its next start, as a list of "part/frame". The render counts so after a restart (order 410,
 * MUST 4), and a stop counts so (framesOnDisk).
 */
function framesLying({ parts, mode, done, pngOk }) {
  const plan = () => L.resumePlan({ parts, chunkFrames: mode.chunk, batchChunks: BATCH_CHUNKS, done })
  return {
    finished: () => sum(plan().map((p) => p.framesDone)),
    kept: () => {
      const out = []
      for (const p of plan()) {
        for (const b2 of p.batches) {
          for (const c of L.chunkLines(b2.first, b2.last, mode.chunk)) {
            if (done(p.what, c)) continue
            for (const i of keptPngs({ folder: framesFolder(mode, p.what, c), chunk: c, engine: p.what !== 'opening', format: mode.format, pngOk })) out.push(`${p.what}/${i}`)
          }
        }
      }
      return out
    },
  }
}

const lyingCount = (lying) => lying.finished() + lying.kept().length

/**
 * Order 418 a: the frames of the work of a word that lie on disk now. A stop asks this, and takes this count and
 * not the last heartbeat of the work alone: a frame that was written after the last heartbeat lies on disk, and
 * the next start keeps it. For the render it is the count the render itself makes after a restart: the frames of
 * the finished chunks that count for the build the short test passed on, and the PNGs in work of the other chunks
 * that are whole by the film tool's own check and have their record beside them. Every finished chunk is read for
 * it once, as the start of a render reads it; work that stops itself asks its own count instead (ctx.framesLying
 * of the render), which has read them. For the word of the tool's own tests it is the frames of its
 * stand-in. Nothing is written. Where the count cannot be made the exception goes to the one who asked.
 * @param {{ H: string, T: any }} ctx the folder of the records and the switches of the tool's own tests
 * @param {string} cmd the word
 * @returns {Promise<number | null>} null for a word whose stops are not held to frames
 */
export async function framesOnDisk(ctx, cmd) {
  if (cmd === L.STILL_TEST_WORD) return stillTestFrames(ctx.H)
  if (cmd !== 'render') return null
  const stamp = readStamp()
  const mode = modeOf(ctx, loadCfg())
  const { judge } = renderJudge(ctx, mode, stamp, engineHash(), readOr(path.join(ctx.H, 'test.json')), readLedger(ctx))
  const { pngOk } = await import('./frames.mjs')
  const lying = framesLying({ parts: renderParts(stamp, mode), mode, done: (what, c) => judge(what, c).why === '', pngOk })
  return lyingCount(lying)
}

/**
 * Order 410, MUST 9: the one place that holds every reason for which the render line is refused before a frame of
 * the render is drawn, in the order the line asks them: the stamp and its release, what the machine says, the record of the short
 * test, the sound, the room on the disk, the opening pack on disk, and the build the test passed on (the engine,
 * the stamp's references and floors, the kept calibration picture, the card that draws, its driver and Chrome).
 * The render line asks it and is refused by it. The approve line asks it before a yes is recorded. The stop of a
 * render and the status ask it before they name the render line.
 * `see` gives what the machine says now. The render and the approve line hand in the doctor, which loads the page
 * of the build and draws one picture. The stop and the status hand in `lookBeforeRender` and say `look`: then
 * nothing of the film is written, put back or drawn. Order 414 a: that look asks what the doctor asks without a
 * picture (a tool that is missing among it) and then Chrome on an empty page. What the doctor finds only on the
 * page of the build (an error of that page, a picture that cannot be drawn) is not asked: the render line finds
 * that itself, and the status says so. Order 423 c: where the look did not come about, the look itself notes on
 * `ctx.look` what was not looked at and why, so that it is said for every way in which this guard ends: with a
 * refusal by the records or by the disk, with none, or with an exception.
 * @param {any} ctx
 * @param {{ see: (mode: any) => Promise<any>, look?: boolean }} o
 * @returns {Promise<{ why: string, said: string, more: Record<string, any>, seen: any, left: string }>} `why` is the
 *   sentence of the render line, or '' where the line would not be refused here; `said` is the same without the
 *   words that say that a render was refused; `more` goes into the answer of the line; `seen` is what was read,
 *   for the render; `left` (order 423 a) is what a look left alone of its Chrome and why, in its words, or ''
 */
export async function renderGuard(ctx, { see, look = false }) {
  const stamp = readStamp()
  const cfg = loadCfg()
  const mode = modeOf(ctx, cfg)
  const hash = engineHash()
  // order 423 a: what the look left alone of its own Chrome, or could not show to be its own, in its words
  let leftAlone = ''
  const fail = (why, more = {}, said = why) => ({ why, said, more, seen: null, left: leftAlone })
  // the gate comes before anything else is read or drawn: its refusals keep their words. Every refusal after `see`
  // can follow the doctor's probe, and says so (order 430 f, Two). `said` stays the reason alone
  const gate = L.renderRefusals({ stamp, engineHash: hash, doctor: { pass: true }, test: { pass: true, engineHash: hash }, sound: [], small: mode.small })
  if (gate.length) return fail(gate[0], { refused: true })
  const doc = await see(mode)
  leftAlone = doc.left ?? ''
  const { machineId } = await import('./browser.mjs')
  const test = readOr(path.join(ctx.H, 'test.json'))
  let sound = soundState(stamp)
  const tones = mode.small && ctx.T.tones
  if (tones) sound = []
  else if (mode.small) return fail(`a small run of the tool's own tests needs its made up sound. ${A.NOT_STARTED}`, { refused: true }, "a small run of the tool's own tests needs its made up sound")
  const procs = mode.small ? 2 : (test?.procs ?? 1)
  const need = diskNeed(stamp, mode, test?.disk ?? null, procs)
  const parts = renderParts(stamp, mode)
  // the tool's own small run: chunks that a test set aside and could not put back come back first
  if (!look) backSmallRender(ctx)
  // the calibration picture, before the first look at the chunks: kept, or written again from the chunks' word.
  // Where one must be drawn, that is done further down, after the refusals
  const cal = await keptCalibration(ctx, mode, hash, parts, { draw: false, look })
  // a chunk on disk counts only for the build the approved test passed on, with the bytes its record names
  const ledger = readLedger(ctx)
  // a chunk of the opening counts only when it was made from the pack this render reads: the pack the stamp names,
  // or in the tool's own small run the small pack that was made from it (order 340, addition 2, c)
  const { packNow, judge } = renderJudge(ctx, mode, stamp, hash, test, ledger)
  const done = (what, c) => judge(what, c).why === ''
  const planNow = L.resumePlan({ parts, chunkFrames: mode.chunk, batchChunks: BATCH_CHUNKS, done })
  // what is drawn, encoded or delivered already needs no room again: the room is asked for the work that remains
  const sameDrive = X.sameDrive(rel(), existingFolder(doc.machine?.desktop ?? rel()))
  const left = A.diskRemaining(need, { ...workDone(ctx, stamp, mode), chunksFinished: sum(planNow.map((p) => p.finished)), sameDrive })
  // order 414 c: what changed since the test by the marks of its record (the engine, a final mix the test found) is
  // not said alone and does not come back before the opening pack is asked. It is kept in `since` and said further
  // down with everything else that changed, in one sentence whose first words name the build, the pack, or both
  /** @type {string[]} */
  const since = []
  const refusals = L.renderRefusals({ stamp, engineHash: hash, doctor: doc, test, sound, freeGb: L.gb(X.freeBytes(rel())), needGb: L.gb(left.total), small: mode.small, machine: machineId(), since })
  if (refusals.length && !since.length) return fail(`${RENDER_REFUSED}${refusals.join('. ')}. ${A.NOT_STARTED}`, { refused: true, refusals }, refusals.join('. '))
  if (!since.length && !mode.small && test.software) return fail(`the short test here was drawn in software, so no full render starts on this machine. ${A.NOT_STARTED}`, { refused: true }, 'the short test here was drawn in software, so no full render starts on this machine')
  // order 340, addition 2, b: the pack is asked whether it is the one the stamp names and fits the film of this
  // commit, before a chunk on disk is set aside and before one is drawn or encoded from it. (The count of finished
  // chunks above is only for the room on the disk: nothing is taken or deleted by it.)
  const heldPack = await P.openHeld(PACK_DIR, { named: stamp.opening?.files, where: short(PACK_DIR) })
  if (heldPack.why) return fail(`the full render is refused: ${heldPack.why}. ${A.NOT_STARTED}. ${PACK_NEXT}`, { refused: true, for: 'pack' }, `${heldPack.why}. ${L.PACK_STOP}`)
  // the build the test passed on is the build that is here now: the engine, the stamp's references and floors, the
  // kept calibration picture, the card, its driver and Chrome. Else nothing is drawn
  // order 414 c: the sentence for what the record's own marks say changed, with everything else that changed beside
  // it and with what else refuses the line, in the words the line said for the engine before
  const sinceSaid = (all) => {
    const said = [A.buildChanged(all), ...refusals]
    return fail(`${RENDER_REFUSED}${said.join('. ')}. ${A.NOT_STARTED}`, { refused: true, refusals: said }, said.join('. '))
  }
  if (!test.identity && since.length) return sinceSaid(since)
  if (!test.identity) return fail(`${A.NO_IDENTITY}. ${A.NOT_STARTED}`, { refused: true }, A.NO_IDENTITY)
  // order 414 a (3): a look that did not come about knows neither the card that draws nor Chrome. They are left out
  // of the comparison: nothing that was read at an earlier time stands in it as if it were read now
  const identity = A.identityOf({ engineHash: hash, stamp, calibration: cal.sha256 ?? '', renderer: doc.renderer, driver: doc.driver ?? '', chrome: doc.page?.browser ?? '' })
  // (and where the doctor does not pass, which is said beside it, the card, its driver and Chrome were not read)
  const changed = A.identityDiff(test.identity, identity, !doc.pass ? ['renderer', 'driver', 'chrome'] : doc.notAsked ? ['renderer', 'chrome'] : [])
  // the engine is named once where the record and its mark of the build say the same of it
  if (since.length) return sinceSaid([...new Set([...changed, ...since])])
  if (changed.length) return fail(`${A.buildChanged(changed)}. ${A.NOT_STARTED}`, { refused: true }, A.buildChanged(changed))
  return { why: '', said: '', more: {}, left: leftAlone, seen: { stamp, mode, hash, doc, machineId, test, sound, tones, procs, need, parts, cal, ledger, packNow, judge, done, planNow, heldPack, identity } }
}

/**
 * Order 410, MUST 9: why the render line would be refused now and would draw nothing, in the words of the line
 * itself (`why`, or '' where it would not). This is what the stop of a render and the status ask before they name
 * the render line: the guard of the render with a look at the machine in the doctor's place. No frame of the film
 * is drawn. Order 423 a: `left` says which processes the look left alone after it, and why (the tool ends only a
 * process that it can show to be its own Chrome), or is empty. An exception goes to the one who asked.
 * Order 423 c: it is asked through L.askRenderGuard, which hands in `ctx.look`. Where the look did not come
 * about, the look notes there what it could not look at and why, and that place says it with the wait, whether
 * this guard refuses the line or not, and where it throws too. So no sentence on a look that did not come about
 * is made here.
 * @param {{ H: string, T: any, look?: { began: number, gaveUp: number, notAsked: string, then: string, left: string } }} ctx the
 *   folder of the records, the switches of the tool's own tests, and the notes of the look
 * @returns {Promise<{ why: string, left: string }>}
 */
export async function renderWouldRefuse(ctx) {
  const quiet = { ...ctx, say: () => {}, note: () => {}, tables: [] }
  const g = await renderGuard(quiet, { see: (mode) => lookBeforeRender(quiet, mode), look: true })
  return { why: String(g.said).trim().replace(/[.\s]+$/, ''), left: g.left ?? '' }
}

export async function fullRender(ctx) {
  const fail = (why, extra = {}) => ({ pass: false, why, ...extra })
  // order 410, MUST 9: every refusal that comes before anything is drawn is asked in one place, which the approve
  // line, the stop of a render and the status ask too
  const guarded = await renderGuard(ctx, { see: () => doctor(ctx) })
  if (guarded.why) return fail(guarded.why, guarded.more)
  const { stamp, mode, hash, doc, machineId, test, sound, tones, procs, need, parts, ledger, packNow, judge, done, planNow, heldPack, identity } = guarded.seen
  let cal = guarded.seen.cal
  // order 410, MUST 3: the longest silence of healthy work that the short test of this machine wrote into its
  // record lengthens the time after which work that stands still is ended, for every tool this render starts
  ctx.silenceSeconds = test?.silence?.longestSeconds > 0 ? test.silence.longestSeconds : 0
  // Brandon's yes for this render: on this machine, for this build, after this test, and covering every line that
  // bears on a run of hours as the machine is now. The stamp's own lock was held above, beside this one
  const awake = await X.keepAwake(process.pid)
  const longRun = longRunNow(ctx, { doc, test, stamp, mode, awake })
  const reportOfTest = path.join(ctx.H, 'report-test.txt')
  const notApproved = A.renderApprovalProblems({ approval: readOr(path.join(ctx.H, A.APPROVAL_FILES.render)), machine: machineId(), identity, test, reportSha: fs.existsSync(reportOfTest) ? L.sha256File(reportOfTest) : '', longRun: longRun.lines, cleanTime: longRun.cleanTime })
  if (notApproved.length) {
    awake.stop()
    return fail(notApproved[0], { refused: true })
  }
  // the tool's own small run makes its small pack here, after every refusal and before the chunks on disk are asked:
  // so a chunk of the opening is held to the small pack this run reads, as the render of the film holds it to the
  // pack the stamp names, and the words below name the pack that is read
  let packDir = PACK_DIR
  if (mode.small) {
    try {
      packDir = await smallPack(ctx, mode, { named: stamp.opening?.files, hash, held: heldPack })
    } catch (e) {
      awake.stop()
      // order 422, point 2: a place of the tool that is in the way is said by its own sentence, with its path
      if (Place.isInTheWay(e)) throw e
      return fail(`the small pack of the opening could not be made: ${String(e?.message ?? e).split('\n')[0]}`)
    }
  }
  // order 422, point 2: the folder of the chunks and the folder of the frames in work are trees of the tool. The
  // record of its trees names each before the film's tool makes it; a folder there that the record does not name
  // is in the way (the line said so before this work began, inTheWayOf of tools/handoff.mjs)
  for (const tree of [chunksDir(mode), framesDir(mode)]) Place.claimTree(ctx.H, tree)
  // chunks on disk that do not count leave the folder for good, before the first frame: they are drawn again
  let setAside = 0
  for (const part of parts) {
    for (const c of L.chunkLines(part.first, part.last, mode.chunk)) {
      const v = judge(part.what, c)
      if (!v.there || !v.why) continue
      // order 433, point 2: the film is said to be deleted after it is gone. Where it still lies there the render
      // ends here, before it draws, and says what lies there, why, and what mends it
      const left = rejectChunk(ctx, mode, ledger, part.what, c, v)
      if (left.length) {
        awake.stop()
        return fail(`the chunk ${L.chunkFile(part.what, c)} on disk is not taken: ${v.why}. ${L.filmStaysSays(left)}. The chunk is listed in ${short(ledgerFile(ctx))} and is never taken again. The render stops here. ${L.filmStaysNext(left, 'node tools/handoff.mjs render')}`)
      }
      ctx.say(`the chunk ${L.chunkFile(part.what, c)} on disk is not taken: ${v.why}. Its film is deleted and it is drawn again`)
      setAside++
    }
  }
  if (setAside) ctx.say(`${setAside} ${setAside === 1 ? 'chunk' : 'chunks'} on disk did not count for this render and ${setAside === 1 ? 'is' : 'are'} drawn again. What the tool rejected is listed in ${short(ledgerFile(ctx))}`)

  const state = readOr(path.join(ctx.H, 'render-state.json'), { sessions: [] })
  const open = state.sessions.filter((s) => !s.end)
  for (const s of open) Object.assign(s, { end: s.last ?? s.start, how: 'stopped before it ended' })
  const session = { start: new Date().toISOString(), last: new Date().toISOString(), framesAtStart: sum(planNow.map((p) => p.framesDone)), browser: test?.browser ?? null }
  state.sessions.push(session)
  const saveState = () => writeJson(path.join(ctx.H, 'render-state.json'), state)
  saveState()
  if (state.sessions.length > 1) ctx.say(`carrying on: this is start ${state.sessions.length} of the render. ${sum(planNow.map((p) => p.framesDone))} frames are finished in chunks on disk and are not drawn again`)
  ctx.say(`awake: ${awake.how}${awake.pid ? ` (process ${awake.pid})` : ''}`)
  state.awake = awake.how
  const end = (result) => {
    Object.assign(session, { end: new Date().toISOString(), how: result.pass ? 'finished' : `stopped: ${String(result.why).split('\n')[0].slice(0, 200)}` })
    saveState()
    awake.stop()
    return result
  }

  // progress, for the heartbeat
  const total = sum(parts.map((p) => p.last - p.first + 1))
  const counts = { 'film-b': L.countsOf(stamp.samples?.['film-b']), loop: L.countsOf(stamp.samples?.loop) }
  const cost = test?.cost?.perSample > 0 ? test.cost : null
  // Order 396, and order 410, MUST 3: work that stands still is ended after the one number of tools/lib/handoff.mjs,
  // or later, never sooner. Later by a frame of the film on this machine: no frame that was timed, but one fitted
  // from the short test's time estimate at the largest count of samples of film B and the loop. And later by the
  // longest silence of healthy work that the short test of this machine wrote into its record
  // (ctx.silenceSeconds, set where this render read the record of the test)
  if (!mode.small) ctx.frameSeconds = L.fittedFrameSeconds(cost, counts)
  const gain = procs === 2 ? Math.max(1, test?.gainMeasured ?? 1) : 1
  const drawn = { session: 0, t0: Date.now() }
  let phase = 'starting'
  // order 410, MUST 4: a PNG that lies in work from an earlier start is kept by the film's tool with no frame line.
  // It counts as done from the start, so that a stop is held against the true count of the stop before.
  // Order 418 a: what lies on disk is counted by the one function that the stop of a render asks too
  const { pngOk } = await import('./frames.mjs')
  const count = framesCounter(framesLying({ parts, mode, done, pngOk }))
  // a stop of this work itself (work that stood still) counts by the judge of this work, which has read the bytes
  // of the finished chunks already
  ctx.framesLying = () => lyingCount(framesLying({ parts, mode, done, pngOk }))
  const beat = () => {
    const doneNow = Math.min(total, count.done())
    const pace = drawn.session > 0 ? (Date.now() - drawn.t0) / 1000 / drawn.session : 0
    let left = (total - doneNow) * pace
    if (cost && !mode.small) {
      const plan = L.resumePlan({ parts, chunkFrames: mode.chunk, batchChunks: BATCH_CHUNKS, done })
      left = 0
      for (const p of plan) {
        const list = counts[p.what]
        const share2 = 1 - p.framesDone / p.frames
        if (list?.length) left += ((sum(list.map((n) => cost.each + cost.perSample * n)) + (cost.chunkStart ?? 0) * p.chunks) * share2) / gain
        else left += p.frames * share2 * (test.projection ? test.projection.encodeSeconds / (stamp.frames['film-a'] + stamp.frames['film-b'] + stamp.frames.loop + stamp.frames.opening) : 0.5)
      }
      left = Math.max(0, left - count.beyondChunks() * pace) + (test.projection?.encodeSeconds ?? 0)
    }
    return { line: L.heartbeatLine({ done: doneNow, total, secondsAFrame: pace, leftSeconds: left, phase }), done: doneNow, left: total - doneNow, pace, leftSeconds: left }
  }
  ctx.heartbeat = () => {
    const b2 = beat()
    session.last = new Date().toISOString()
    saveState()
    return { phase, framesDone: b2.done, framesLeft: b2.left, secondsAFrame: round(b2.pace, 3), expectedEnd: b2.leftSeconds > 0 ? new Date(Date.now() + b2.leftSeconds * 1000).toISOString() : null, line: b2.line }
  }
  ctx.heartbeatLine = () => beat().line

  if (!cal.sha256) {
    cal = await keptCalibration(ctx, mode, hash, parts)
    if (!cal.ok) return end(fail(cal.why))
    // a calibration picture drawn now must be the one the test saw: every chunk names it
    if (test.identity.calibration && cal.sha256 !== test.identity.calibration) return end(fail(A.buildChanged([`the calibration picture kept on this machine is now ${cal.sha256}, and the test passed on ${test.identity.calibration}`])))
  }
  const expected = { renderer: test.identity.renderer, browser: test.identity.chrome, driver: test.identity.driver }
  // the tool's own test of a browser that updated itself: see browserMovedPretend
  const movedFile = path.join(ctx.H, 'browser-moved.json')
  const moved = L.browserMovedPretend({ on: ctx.T.browserMoved === true, seen: readOr(movedFile)?.seen ?? null, testTime: test?.time, framesDone: session.framesAtStart })
  if (moved.mark) writeJson(movedFile, { seen: new Date().toISOString() })
  if (moved.pretend) expected.browser = `${expected.browser} ${L.MADE_UP_UPDATE}`
  // the driver of the card that draws, as it is read at this moment
  const driverNow = () => {
    const m = X.readMachine()
    return A.driverText({ platform: process.platform, os: m.os, cards: m.cards, wanted: L.wantedCard(m.cards) }).text
  }
  // Before the first frame of every batch of every part: the room on the disk, and the card, its driver and the
  // browser as they are read now, held against the build the approved test passed on
  let read = null
  const guard = async () => {
    const free = X.freeBytes(rel())
    const floor = need.spare + need.inFlight
    if (free < floor) return `only ${L.gb(free).toFixed(1)} GB of disk is free and the next chunks need ${L.gb(floor).toFixed(1)} GB. Nothing drawn is lost: make room and run the same line again`
    let driver
    try {
      driver = driverNow()
    } catch (e) {
      return `the card and its driver could not be read before the next chunks: ${String(e.message).split('\n')[0]}. Nothing drawn is lost`
    }
    if (driver !== expected.driver) return `${A.buildChanged([`the card's driver is now ${driver}, and the test passed on ${expected.driver}`])}. Nothing was drawn by the other driver`
    let seen
    try {
      seen = await readRenderer(mode)
    } catch (e) {
      return `Chrome could not be opened before the next chunks: ${String(e.message).split('\n')[0]}`
    }
    const v = L.drawVerdict({ renderer: seen.renderer, cards: doc.machine.cards, allowSoftware: ctx.T.software })
    if (!v.ok) return `before the next chunks ${v.why}. Nothing drawn is lost`
    if (seen.renderer !== expected.renderer) return `before the next chunks the page draws on "${seen.renderer}", and the short test passed on "${expected.renderer}". Nothing drawn is lost`
    if (seen.browser !== expected.browser) return `Chrome is now version ${seen.browser}, and the short test passed on ${expected.browser}: the browser was updated. Nothing drawn is lost, and no chunk is drawn by another browser than the one that was tested`
    read = { driver, chrome: seen.browser, renderer: seen.renderer, time: new Date().toISOString() }
    return ''
  }
  // the room the encodes and the films still need, asked before each encode
  const encodeGuard = () => {
    const free = X.freeBytes(rel())
    const now = A.diskRemaining(need, { ...workDone(ctx, stamp, mode), chunksFinished: Infinity, sameDrive: false })
    const floor = now.finals + now.encodeRoom + need.spare
    return free < floor ? `only ${L.gb(free).toFixed(1)} GB of disk is free and the films still to encode need ${L.gb(floor).toFixed(1)} GB. Nothing drawn is lost: make room and run the same line again` : ''
  }

  for (const part of parts) {
    const plan = L.resumePlan({ parts: [part], chunkFrames: mode.chunk, batchChunks: BATCH_CHUNKS, done })[0]
    ctx.say(`${part.what}: ${plan.finished} of ${plan.chunks} chunks are finished, ${plan.batches.length} ${plan.batches.length === 1 ? 'batch' : 'batches'} to draw`)
    for (const b2 of plan.batches) {
      phase = `${part.what} frames ${b2.first} to ${b2.last}`
      const engine = part.what !== 'opening'
      const stop = await guard()
      if (stop) return end(fail(stop))
      const batch = L.chunkLines(b2.first, b2.last, mode.chunk)
      if (engine) {
        framesOfOneReading(ctx, mode, ledger, part.what, batch, read, done)
        writeJson(ledgerFile(ctx), ledger)
      }
      // counted after the frames of another card are gone, so that only what the film's tool keeps is counted
      count.read()
      if (count.kept()) ctx.say(`${count.kept()} ${count.kept() === 1 ? 'frame lies as a PNG' : 'frames lie as PNGs'} in work from an earlier start and ${count.kept() === 1 ? 'counts' : 'count'} as done`)
      const args = ['--what', part.what, '--first', String(b2.first), '--last', String(b2.last), ...(engine ? [...mode.draw, ...(procs > 1 ? ['--procs', String(procs)] : [])] : [...(mode.small ? ['--format', mode.format.id, '--chunk', '6'] : []), '--pack', packDir])]
      const r = await runTool(ctx, 'master.mjs', args, (l) => {
        if (count.line(part.what, l)) drawn.session++
        const m = /^(?:\[\d+\] )?finished (\S+):/.exec(l)
        if (m) ctx.note(`finished ${m[1]}`)
      })
      if (r.code !== 0) return end(fail(`the render stopped at ${part.what} frames ${b2.first} to ${b2.last}: ${whyOf(r)}\nNothing drawn is lost. ${L.RENDER_TAKES_UP}`))
      // a driver that changed while the batch was drawn: no chunk of the batch is taken
      let driverAfter = expected.driver
      if (engine) {
        try {
          driverAfter = driverNow()
        } catch {
          driverAfter = 'not read'
        }
      }
      // every chunk of the batch says what drew it, and counts only as the approved test's build with its own bytes
      let bad = ''
      let stays = ''
      for (const c of batch) {
        const v = judge(part.what, c)
        if (!v.there || !v.record) return end(fail(`the chunk ${L.chunkFile(part.what, c)} left no record`))
        let why = v.why
        if (!why && engine && L.softwareName(v.record.graphics) && !ctx.T.software) why = `it was drawn in software ("${v.record.graphics}")`
        if (!why && engine && driverAfter !== expected.driver) why = `the card's driver was ${driverAfter} after its batch, and the test passed on ${expected.driver}`
        if (!why) continue
        // order 433, point 2: the film is said to be deleted after it is gone, else what still lies there and why
        const left = rejectChunk(ctx, mode, ledger, part.what, c, { ...v, why })
        if (!left.length) ctx.say(`the chunk ${L.chunkFile(part.what, c)} that was just drawn is not taken: ${why}. Its film is deleted`)
        else ctx.say(`the chunk ${L.chunkFile(part.what, c)} that was just drawn is not taken: ${why}. ${L.filmStaysSays(left)}. ${L.FILM_STAYS_LATER}`)
        if (!bad && left.length) stays = ` ${L.filmStaysSays(left)}. ${L.FILM_STAYS_LATER}.`
        bad ||= `the chunk ${L.chunkFile(part.what, c)} that was just drawn is not taken: ${why}`
      }
      if (bad) return end(fail(`${bad}. It is not taken a second time, and what the tool rejected is listed in ${short(ledgerFile(ctx))}.${stays} Stop and report`))
      count.read()
      ctx.say(beat().line)
    }
  }

  // every chunk is here: the three encodes, unchanged, and the screenshot
  phase = 'checking the chunks'
  // Order 373, MUST 1: what is joined into a film is exactly what passed. Every chunk is asked once more, with its
  // bytes measured, and the list of what passed is written down: the check before the encode and the three encodes
  // take the chunks of this list and no other holder of a range, wherever a record of the same frames lies under
  // out/master. A chunk of the opening is on the list only when it names this build and the pack this render reads
  const packOfRender = packNow()
  const approved = []
  for (const part of [...parts].sort((a, b) => ORDER.indexOf(a.what) - ORDER.indexOf(b.what))) {
    for (const c of L.chunkLines(part.first, part.last, mode.chunk)) {
      const v = judge(part.what, c)
      if (!v.there || v.why) return end(fail(`the chunk ${L.chunkFile(part.what, c)} does not count for this render after everything was drawn: ${v.why}. Nothing was joined into a film. Stop and report`))
      approved.push({ what: part.what, first: c.first, last: c.last, file: short(`${v.stem}.mp4`), sha256: v.bytesSha, engineHash: v.record.engineHash, ...(part.what === 'opening' ? { pack: v.record.pack } : {}) })
    }
  }
  const only = writeApproved(path.join(ctx.H, APPROVED), { engineHash: hash, pack: packOfRender, named: stamp.opening?.files ?? null, chunks: approved })
  if (!mode.small) {
    // the film tool makes this folder: the record of the tool's trees names the place before it does
    Place.claimTree(ctx.H, path.join(ctx.H, 'collect'))
    const col = await runTool(ctx, 'master.mjs', ['--collect', path.join(ctx.H, 'collect'), '--no-branches', '--only', only])
    if (col.code !== 0) return end(fail(`the chunks are drawn and their check before the encode fails: ${whyOf(col)}\n${lastLines(col, 8)}`))
  }
  const files = finalFiles(mode)
  const tonesDir = path.join(ctx.H, 'tones')
  for (const which of ['film-b', 'film-a', 'loop']) {
    phase = `encoding ${which}`
    const rec = readOr(`${files[which]}.json`)
    // a film on disk is kept only when it was joined from the very chunks that have just passed, by their sha256 and
    // in their order, and when its opening is of the pack this render reads. Else it is encoded again
    const current = filmOfApproved(which, rec, approved, packOfRender) === ''
    if (proven(rec, mode) && current && rec.chunks?.length && fs.existsSync(files[which]) && fs.statSync(files[which]).size === rec.bytes) {
      ctx.say(`${which} is encoded and proven already (${mb(rec.bytes)})`)
      continue
    }
    const noRoom = encodeGuard()
    if (noRoom) return end(fail(noRoom))
    ctx.say(`encoding ${which}`)
    let extra = []
    if (mode.small) {
      extra = ['--test', '--gaps', '--target-mb', '2', '--chunk', String(mode.chunk)]
      if (which !== 'loop') {
        const tone = path.join(tonesDir, `${which}.wav`)
        Place.makeTree(ctx.H, tonesDir)
        // order 422, point 2: only a plain file at that name is the sound made before. A link or anything else
        // there is not read and not written: makeSound says what lies there
        if (Place.whatLies(tone) !== 'file' && !(await makeSound(ctx, tone, 'tone', 2))) return end(fail('a made up sound could not be written'))
        extra.push('--sound', tone)
      }
    }
    const r = await runTool(ctx, 'master.mjs', ['--encode', which, '--only', only, ...extra])
    let after = readOr(`${files[which]}.json`)
    let noted = null
    if (r.code !== 0 || after?.passed !== true) {
      noted = draftAccept(which, mode)
      if (!noted) return end(fail(`${which} could not be encoded and proven: ${whyOf(r)}\n${lastLines(r, 10)}`))
      after = readOr(`${files[which]}.json`)
    }
    ctx.say(`${which}: ${after.frames} frames, ${mb(after.bytes)}, ${noted ? `taken as a small draft of the tool's own tests, with these rows of the encoder's proof noted and not held: ${noted.join(', ')}` : 'proven'}`)
  }
  if (!fs.existsSync(files.still)) return end(fail(`the screenshot ${short(files.still)} was not written by the encode of the loop`))
  // and each film names what was joined: the chunks of the list, by their sha256, and the pack
  for (const which of ['film-b', 'film-a', 'loop']) {
    const off = filmOfApproved(which, readOr(`${files[which]}.json`), approved, packOfRender)
    if (off) return end(fail(`${which} was encoded and is not made of the chunks that passed: ${off}. Stop and report`))
  }
  phase = 'finished'
  return end({ pass: true, pack: stamp.opening?.files ?? null, why: `the two films, the loop and the screenshot are made in ${short(finalsDir(mode))}. Next: node tools/handoff.mjs check` })
}

/** The hours the render took, its starts and its stops, from the state the render keeps. */
export function renderHistory(H) {
  const state = readOr(path.join(H, 'render-state.json'), { sessions: [] })
  const seconds = sum(state.sessions.map((s) => Math.max(0, (Date.parse(s.end ?? s.last ?? s.start) - Date.parse(s.start)) / 1000)))
  return { starts: state.sessions.length, stops: state.sessions.filter((s) => s.how && s.how !== 'finished').length, seconds, sessions: state.sessions, awake: state.awake ?? '' }
}

// ---------------------------------------------------------------------------------------------------------------------
// Check, deliver, clean.

/** A program run to its end without holding up this process: its output as bytes, what it wrote as errors, its code. */
function runBytes(file, args) {
  return new Promise((resolve) => {
    let child
    try {
      child = spawn(file, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
    } catch (e) {
      return resolve({ code: -1, out: Buffer.alloc(0), err: e.message })
    }
    const out = []
    let err = ''
    child.stdout.on('data', (d) => out.push(d))
    child.stderr.on('data', (d) => (err = (err + d).slice(-4000)))
    child.on('error', (e) => resolve({ code: -1, out: Buffer.concat(out), err: e.message }))
    child.on('close', (code) => resolve({ code, out: Buffer.concat(out), err }))
  })
}

async function decodeWhole(file, screenshot = null) {
  if (screenshot) return decodeScreenshot(file, screenshot)
  const r = await runBytes('ffmpeg', ['-v', 'error', '-xerror', '-nostdin', '-i', file, '-f', 'null', '-'])
  const said = r.err.trim()
  return { ok: r.code === 0 && !said, said: said.split(/\r?\n/).slice(0, 3).join(' / ') }
}

/** The steps of a loop from frame to frame and across its seam, on small grey pictures: mean absolute difference in levels of 255. */
async function seamSteps(file) {
  const w = 320
  const h = 180
  const r = await runBytes('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-map', '0:v:0', '-vf', `scale=${w}:${h}:flags=area,format=gray`, '-f', 'rawvideo', '-'])
  if (r.code !== 0) return null
  const n = Math.floor(r.out.length / (w * h))
  if (n < 3) return null
  const step = (a, b) => {
    let s = 0
    const A = a * w * h
    const B = b * w * h
    for (let i = 0; i < w * h; i++) s += Math.abs(r.out[A + i] - r.out[B + i])
    return s / (w * h)
  }
  const steps = []
  for (let i = 1; i < n; i++) steps.push(step(i - 1, i))
  const sorted = [...steps].sort((a, b) => a - b)
  return { frames: n, seam: step(n - 1, 0), median: sorted[Math.floor(sorted.length / 2)], most: sorted[sorted.length - 1], beside: L.besideSeam(steps) }
}

export async function check(ctx, { stamp = readStamp(), plan = readOr(PLAN_FILE) } = {}) {
  const png = stamp?.screenshot
  if (!validScreenshotSpec(png, stamp?.format) || !validScreenshotSpec(plan?.screenshot, stamp?.format) ||
      Object.entries(plan.screenshot).some(([key, value]) => png[key] !== value)) {
    // order 410, MUST 7: nothing was read or checked yet, so this is a refusal: the record and the report of a check
    // that ran to its end stay as they were
    return { pass: false, refused: true, why: 'the stamp is older than the plan and must be made again by the remote team' }
  }
  const { cfg } = await import('./page.mjs')
  const { probeStreams, probe } = await import('./encode.mjs')
  X.readTools()
  const mode = modeOf(ctx, cfg)
  const files = finalFiles(mode)
  const rows = []
  const row = (check2, found, wanted, pass) => rows.push({ check: check2, found, wanted, pass })
  const V = cfg.deliver.master.video
  const out = { pass: false, why: '', rows, small: mode.small, files: {}, time: new Date().toISOString() }
  const records = {}
  for (const which of ['film-a', 'film-b', 'loop']) {
    const file = files[which]
    const label = L.deliveryName(which, mode.format.width, mode.format.height)
    if (!fs.existsSync(file)) {
      row(`${which}: the file`, 'not there', short(file), false)
      continue
    }
    const rec = readOr(`${file}.json`)
    records[which] = rec
    const sha = L.sha256File(file)
    out.files[which] = { file, name: label, bytes: fs.statSync(file).size, sha256: sha }
    row(`${which}: its record`, proven(rec, mode) && rec.sha256 === sha ? (rec.draftNoted ? `a small draft of the tool's own tests, these rows noted and not held: ${rec.draftNoted.join(', ')}` : 'proven by the encode, and the file is the one its record names') : 'no proven record of this file', "the encode's proof, of this very file", proven(rec, mode) && rec.sha256 === sha)
    const s = probeStreams(file)
    const v = s.video[0] ?? {}
    const a = s.audio[0] ?? null
    const counted = probe(file).frames
    const wantFrames = mode.small ? (rec?.frames ?? 0) : stamp.frames[which]
    row(`${which}: codec, profile, level`, `${v.codec_name}, ${v.profile}, ${v.level}`, `h264, ${V.profile}, ${Math.round(Number(V.level) * 10)}`, v.codec_name === 'h264' && String(v.profile).toLowerCase() === V.profile && Number(v.level) === Math.round(Number(V.level) * 10))
    row(`${which}: pixel format`, `${v.pix_fmt}`, V.pixFmt, v.pix_fmt === V.pixFmt)
    row(`${which}: size`, `${v.width} x ${v.height}`, `${mode.format.width} x ${mode.format.height}`, v.width === mode.format.width && v.height === mode.format.height)
    row(`${which}: rate`, `${v.r_frame_rate} (mean ${v.avg_frame_rate})`, `${mode.fps}/1`, v.r_frame_rate === `${mode.fps}/1` && v.avg_frame_rate === `${mode.fps}/1`)
    row(`${which}: frames`, `${counted} decoded and counted, ${v.nb_frames} in the container`, `exactly ${wantFrames}`, counted === wantFrames && Number(v.nb_frames) === wantFrames)
    const seconds = wantFrames / mode.fps
    if (which === 'loop') row('loop: sound', a ? `${a.codec_name}` : 'none', 'none', !a)
    else row(`${which}: sound`, a ? `${a.codec_name}, ${a.sample_rate} Hz, ${a.channels} channels, ${Number(a.duration).toFixed(3)} s` : 'none', `aac, as long as the picture (${seconds.toFixed(3)} s)`, !!a && a.codec_name === 'aac' && Math.abs(Number(a.duration) - seconds) < 0.05)
    const dec = await decodeWhole(file)
    row(`${which}: whole decode`, dec.ok ? 'every frame and the sound decode, no error' : `the decoder wrote: ${dec.said || 'an error'}`, 'no error', dec.ok)
    // the films are encoded to a size; the loop to a quality, and it must still be a file that travels (under 2 GB)
    row(`${which}: size on disk`, mb(out.files[which].bytes), which === 'loop' ? 'under 2,000 MB' : `at most ${cfg.deliver.master.final.targetMb[which]} MB`, which === 'loop' ? out.files[which].bytes < 2e9 : mode.small ? null : out.files[which].bytes <= cfg.deliver.master.final.targetMb[which] * 1e6)
    if (!mode.small && which !== 'loop') {
      const mix = rel('audio', 'final', `${which}.wav`)
      row(`${which}: its mix`, rec?.sound?.sha256 === stamp.sound[which] ? `the final mix the stamp names (${stamp.sound[which].slice(0, 12)})` : `sha256 ${String(rec?.sound?.sha256).slice(0, 12)}`, `sha256 ${stamp.sound[which].slice(0, 12)}`, rec?.sound?.sha256 === stamp.sound[which] && fs.existsSync(mix))
    }
    if (which === 'loop') {
      const seam = await seamSteps(file)
      if (!seam) row('loop: the seam', 'could not be measured', 'the step from the last frame back to the first', false)
      else row('loop: the seam', `the step from the last frame to the first is ${seam.seam.toFixed(3)} levels; the largest of the ${L.SEAM.beside} steps on each side of it is ${seam.beside.toFixed(3)}; inside the loop the median step is ${seam.median.toFixed(3)} and the largest ${seam.most.toFixed(3)}`, mode.small ? 'noted only: a dozen frames of the loop do not close a loop' : L.SEAM.wanted, mode.small ? null : L.seamOk(seam))
    }
  }
  // the screenshot is the loop's frame 0, the very PNG its chunk names
  const still = files.still
  const loopFirst = readOr(path.join(chunksDir(mode), 'loop', `${L.chunkFile('loop', { first: 0, last: mode.chunk - 1 })}.json`))
  if (!fs.existsSync(still)) row('screenshot: the file', 'not there', short(still), false)
  else {
    const sha = L.sha256File(still)
    out.files.still = { file: still, name: L.deliveryName('still', mode.format.width, mode.format.height), bytes: fs.statSync(still).size, sha256: sha }
    const expected = mode.small ? { ...png, width: mode.format.width, height: mode.format.height } : png
    const decoded = await decodeWhole(still, expected)
    row('screenshot: whole decode, size and bit depth', decoded.said, `STATED: ${expected.width} x ${expected.height}, ${expected.bitDepth}-bit PNG with every pixel decoded`, decoded.ok && expected.width === mode.format.width && expected.height === mode.format.height)
    row('screenshot: is frame 0 of the loop', sha === loopFirst?.still?.sha256 ? `the PNG the loop's first chunk names (${sha.slice(0, 12)})` : `sha256 ${sha.slice(0, 12)}, the chunk names ${String(loopFirst?.still?.sha256).slice(0, 12)}`, "the very PNG of the loop's frame 0", sha === loopFirst?.still?.sha256)
    const comparison = decoded.ok ? await compareLoopScreenshot({ file: files.loop, png: still, fps: mode.fps, pixFmt: V.pixFmt, floorDb: mode.small ? null : png.floorDb }) : null
    if (comparison) rows.push(comparison)
  }
  // film B inside film A is made of the same chunks as film B itself
  const ofA = (records['film-a']?.chunks ?? []).filter((c) => c.what === 'film-b').map((c) => c.sha256)
  const ofB = (records['film-b']?.chunks ?? []).map((c) => c.sha256)
  const onDisk = (records['film-b']?.chunks ?? []).map((c) => {
    const f = path.join(chunksDir(mode), 'film-b', `${L.chunkFile('film-b', c)}.mp4`)
    return fs.existsSync(f) ? L.sha256File(f) : ''
  })
  const sameChunks = ofA.length > 0 && ofA.length === ofB.length && ofA.every((x, i) => x === ofB[i])
  row('film B inside film A', sameChunks ? `the same ${ofB.length} chunks, by sha256, in the same order` : `film A names ${ofA.length} chunks of film B, film B names ${ofB.length}, and they differ`, 'the same source chunks in both films', sameChunks)
  row('the chunks on disk', `${onDisk.filter((x, i) => x === ofB[i]).length} of ${ofB.length} are the files both films were made from`, 'every one', ofB.length > 0 && onDisk.every((x, i) => x === ofB[i]))
  const openingFrames = sum((records['film-a']?.chunks ?? []).filter((c) => c.what === 'opening').map((c) => c.last - c.first + 1))
  row('the opening inside film A', `${openingFrames} frames from the pack`, mode.small ? 'noted' : `${stamp.frames.opening}`, mode.small ? null : openingFrames === stamp.frames.opening)
  // Order 373, MUST 2: the opening of film A is of the pack this stamp names, and no other. After a pull that brings
  // another pack, the film that was made before it does not pass here, whatever else holds
  const named = stamp.opening?.files ?? null
  const smallDir = path.join(ctx.H, 'small-pack')
  const smallWhy = mode.small ? P.smallPackProblem(smallDir, { from: named, engineHash: engineHash(), width: mode.format.width, height: mode.format.height }) : ''
  const packWant = mode.small ? (smallWhy ? null : P.packIdentity(smallDir)) : named
  // order 392, SHOULD 5: what is said of the pack of film A is what its record says: another pack, or none named
  // order 392, SHOULD 4: the tool's own small run makes film A through a small pack, and the record of that small pack
  // names the pack it was made from. It is handed over, so that a film of another pack is said to be one there too
  const made = packOfFilmA(records['film-a'], packWant, named, mode.small ? readOr(path.join(smallDir, P.SMALL_RECORD)) : null)
  const ofPack = !!packWant && made.ok
  row('the opening pack of film A', ofPack ? `every chunk of the opening was made from the pack the stamp names (${P.packShort(named)})${mode.small ? ', through the small pack made from it' : ''}` : !named ? 'the stamp names no opening pack' : smallWhy ? `the small pack of the tool's own tests is not of the pack the stamp names: ${smallWhy}` : made.found, `the pack the stamp names: ${P.packShort(named)}`, ofPack)
  // Order 373, MUST 1: the films are made of the chunks the render approved, by their sha256, and of no other holder
  const list = readOr(path.join(ctx.H, APPROVED))
  const listed = Array.isArray(list?.chunks) ? list.chunks : []
  const notListed = !listed.length ? 'the render left no list of the chunks it approved' : !P.samePack(list.pack, packWant) ? `the list of approved chunks is of another opening pack (${P.packShort(list.pack)})` : (['film-a', 'film-b', 'loop'].map((w) => { const o = filmOfApproved(w, records[w], listed, packWant); return o ? `${w}: ${o}` : '' }).find(Boolean) ?? '')
  row('the films are made of the approved chunks', notListed || `the three films name the ${listed.length} chunks of ${short(path.join(ctx.H, APPROVED))}, by sha256 and in their order`, 'the chunks the render approved, and no other', notListed === '')
  out.pack = named
  // order 392, SHOULD 4: what the check measured of the pack of film A stands in its record, for the words after it
  out.otherPack = made.said
  out.sources = Object.fromEntries(['film-a', 'film-b', 'loop'].map((w) => [w, { chunks: (records[w]?.chunks ?? []).length, sha256: crypto.createHash('sha256').update((records[w]?.chunks ?? []).map((c) => c.sha256).join('\n')).digest('hex') }]))
  out.pass = rows.every((r) => r.pass !== false)
  out.why = out.pass ? `the two films, the loop and the screenshot pass every check (${rows.filter((r) => r.pass === true).length} checks). Next: node tools/handoff.mjs deliver` : `${rows.filter((r) => r.pass === false).length} of the checks fail: ${rows.filter((r) => r.pass === false).map((r) => `${r.check} is ${r.found}`).slice(0, 4).join('; ')}${made.said ? `. ${made.said[0].toUpperCase()}${made.said.slice(1)}. ${OTHER_PACK}` : ''}`
  return out
}

/**
 * Order 392, SHOULD 5, b: what the record of film A says of the opening pack it was made from, held against `want`
 * (the pack this render reads; `named` is the pack the stamp names, for the words). `found` is the row of the check,
 * `said` the sentence for the last line, empty where the film is of this pack or holds no opening at all. Only what
 * the record says is said: a film whose opening names another pack was made with another pack, and a film whose
 * opening names none is said to name none.
 */
export function packOfFilmA(rec, want, named, small = /** @type {any} */ (null)) {
  const chunks = (rec?.chunks ?? []).filter((c) => c.what === 'opening')
  if (!chunks.length) return { ok: false, found: 'film A holds no chunk of the opening', said: '' }
  // Order 392, SHOULD 4: the tool's own small run. `small` is the record of its small pack: the two files it is
  // (`files`) and the pack it was made from (`from`). A film whose opening names that small pack was made with the
  // pack the small pack was made from. Where that is another pack than the stamp names, this is said in the words of
  // a real run, so that the delivery, the clean and the upload say it too on the road the tool's own tests walk.
  if (small?.from && small.files && !P.samePack(small.from, named) && chunks.every((c) => P.samePack(c.pack, small.files))) {
    return { ok: false, found: '', said: `film A was made with another opening pack (${P.packShort(small.from)}) than the one the stamp of this clone names (${P.packShort(named)})` }
  }
  if (!want) return { ok: false, found: 'no opening pack is named to hold film A to', said: '' }
  const off = filmOfApproved('film-a', rec, rec.chunks, want)
  if (!off) return { ok: true, found: '', said: '' }
  const other = [...chunks.map((c) => c.pack), rec.pack].find((p) => p && !P.samePack(p, want))
  if (other) return { ok: false, found: `${off}. The film was made with another opening pack than the one the stamp of this clone names`, said: `film A was made with another opening pack (${P.packShort(other)}) than the one the stamp of this clone names (${P.packShort(named)})` }
  return { ok: false, found: off, said: `the record of film A does not name the opening pack its opening was made from, so the film is not held to be of the pack the stamp of this clone names (${P.packShort(named)})` }
}

/** Order 410, MUST 7: where the record of a delivery that passed is kept when a later delivery is held open in the middle of its copies. */
export const DELIVER_BEFORE = 'deliver-passed-before.json'
/**
 * Order 422, point 5 (the reader's line 63): the record of the report that a delivery line wrote into the folder
 * on the Desktop: its path, its sha256 and its size. It is kept apart from the record of the delivery that passed
 * (deliver.json), and it names the report before the report lies there. A delivery line whose last look refused
 * it has written its report by then: the next delivery line takes a report at that path as the tool's own where
 * it reads back as this record says, and as a file that is not the tool's otherwise.
 */
export const DESKTOP_REPORT = 'desktop-report.json'

/**
 * Order 413 c: the record of a delivery that passed (deliver.json) is never replaced unless its bytes lie safe at
 * the path the sentence names. So before the first copy of a new delivery, wherever a delivery passed before, its
 * record is copied to deliver-passed-before.json, read back, and held against the record by its sha256.
 * - `why` is set where that could not be done: the line is refused before any copy, and nothing is changed.
 * - `sha256` is set where the record lies safe there: made now (`fresh`), or made before a delivery that did not
 *   pass, whose record names it by its sha256 (passedBefore). Only then does a sentence say "is kept at".
 */
function keepPassedBefore(ctx, previous) {
  const aside = path.join(ctx.H, DELIVER_BEFORE)
  const record = path.join(ctx.H, 'deliver.json')
  const isFile = (f) => !!fs.lstatSync(f, { throwIfNoEntry: false })?.isFile()
  if (previous?.pass === true) {
    let why = ''
    try {
      // order 419 b: the aside is made by the rule of a place of the tool (tools/lib/handoff-place.mjs). A link, a
      // folder or anything that is not a plain file at its path is in the way: the line is refused before any
      // write, there or at the far end of a link, and the words say what lies there. A plain file at the path is
      // replaced by a new file, made beside it and moved onto it, and is never written in its place
      const bytes = fs.readFileSync(record)
      const want = crypto.createHash('sha256').update(bytes).digest('hex')
      Place.putFile(aside, bytes)
      if (isFile(aside) && L.sha256File(aside) === want) return { sha256: want, fresh: true, why: '' }
      why = 'what lies at that path after the copy is not the record, byte for byte'
    } catch (e) {
      why = L.whyNotAt(aside, e)
    }
    ctx.note(`the record of the delivery that passed before could not be kept at ${aside}: ${why}`)
    return { sha256: '', fresh: false, why: `nothing is delivered, and nothing on the Desktop and no record is changed: the record of the delivery that passed here before this one stays at ${record}. It must lie safe at ${aside} before a new delivery begins, and it could not be put there: ${why}. Brandon moves or renames what lies at ${aside}, then the same line is run again` }
  }
  const named = previous?.passedBefore
  if (typeof named?.sha256 === 'string' && named.sha256 && isFile(aside) && L.sha256File(aside) === named.sha256) return { sha256: named.sha256, fresh: false, why: '' }
  return { sha256: '', fresh: false, why: '' }
}

/**
 * Order 419 e: what the delivery line gives back, written down. The ways a delivery ends are told apart by these
 * fields, and its callers and its tests read them by these names. A field that is not named here is not given.
 * @typedef {object} Delivery
 * @property {boolean} pass whether the four files and the report are in the folder on the Desktop
 * @property {string} why the sentence of the line
 * @property {boolean} [refused] the line was refused: it is recorded as a refusal, and no record of a delivery changes
 * @property {{ check: string, found: string, wanted: string, pass: boolean }[]} [rows] one row for each copy read back
 * @property {string} [folder] the folder of the delivery on the Desktop
 * @property {{ kind: string, file: string, bytes: number, sha256: string }[]} [files] the copies as they were read back
 * @property {string} [report] the report in that folder
 * @property {string} [reportSha256] its sha256
 * @property {boolean} [small] a small run of the tool's own tests
 * @property {unknown} [pack] the files of the opening pack that the stamp names here
 * @property {unknown} [sources] what the check recorded of the sources of the films
 * @property {string} [time] when the delivery passed
 * @property {{ file: string, sha256: string }} [passedBefore] a FAIL after a PASS: where the record of that PASS is kept
 * @property {string} [error] an error of the tool itself, whole
 */

/**
 * Order 418 d: the names that the file manager of a system gives the files it writes into a folder that was
 * looked at in a window: .DS_Store on a Mac, desktop.ini and Thumbs.db on Windows. They are compared without
 * regard to case, since Windows does not tell upper from lower case in a name. In the folder of the delivery,
 * and nowhere else, such a name is not counted as a file that is not the tool's where a plain file lies there. A
 * link or a folder of that name is counted as before. The tool never reads, changes, removes or sends such a
 * file: the delivery copies by the names of its own four files and of its report, the upload takes its files from
 * the records of the check and of the delivery, and the zip of the records takes the report alone from the Desktop.
 */
const FILE_MANAGERS_OWN = ['.ds_store', 'desktop.ini', 'thumbs.db']
const fileManagersOwn = (folder, name) => FILE_MANAGERS_OWN.includes(String(name).toLowerCase()) && Place.whatLies(path.join(folder, name)) === 'file'

/**
 * The delivery line: the four checked files and the report go into one folder on the Desktop.
 * @param {any} ctx what the word works with (makeCtx of tools/handoff.mjs)
 * @param {(facts: any) => string} reportText makes the text of the report from what was delivered
 * @returns {Promise<Delivery>}
 */
export async function deliver(ctx, reportText) {
  const cfg = loadCfg()
  const mode = modeOf(ctx, cfg)
  const checked = readOr(path.join(ctx.H, 'check.json'))
  // order 392, SHOULD 2: a delivery that ends before anything was copied is a refusal, so that the word that writes
  // the records (carryOut of tools/handoff.mjs) leaves deliver.json of a delivery that passed as it was
  // order 392, SHOULD 4: where the check did not pass because film A is not of the pack the stamp names, the check
  // line would say the same again: the delivery says why, and names the status line
  const packHere = readStamp()?.opening?.files ?? null
  const otherWork = !checked?.pass ? A.otherPackOfWork({ checked, pack: packHere }) : ''
  if (otherWork) return { pass: false, refused: true, pack: packHere, why: `nothing is delivered: ${otherWork}. ${OTHER_PACK}` }
  if (!checked?.pass) return { pass: false, refused: true, why: 'the check has not passed here, so nothing is delivered. Run: node tools/handoff.mjs check' }
  if (checked.small !== mode.small) return { pass: false, refused: true, why: 'the check that passed was of another kind of run than this one. Run: node tools/handoff.mjs check' }
  // order 373, MUST 2: what the check passed with another opening pack than this clone holds now is not delivered
  if (!P.samePack(checked.pack, packHere)) return { pass: false, refused: true, pack: packHere, why: `nothing is delivered: the check passed with ${checked.pack ? `another opening pack (${P.packShort(checked.pack)})` : 'no opening pack named in its record'}, and the stamp of this clone names ${P.packShort(packHere)}. ${OTHER_PACK}` }
  const machine = X.readMachine()
  // Order 422, point 3 (the reader's line 54): the folder on the Desktop is taken once, here at the first look, by
  // its real path with every parent resolved. A link above it is the owner's own (a Desktop that is kept in another
  // place) and is resolved this once. Every copy, the report and the last look go by this path. The name of the
  // folder itself is a place of the tool: what lies there and is not a real folder is in the way. It is not
  // followed, not written and not removed, and the sentence says what lies there (the reader's line 33)
  const folder = path.join(Place.realFolder(machine.desktop), L.deliveryFolder(mode.small))
  const atFolder = Place.whatLies(folder)
  if (atFolder !== 'nothing' && atFolder !== 'folder') {
    const words = atFolder === 'file' ? 'a file lies at that path' : Place.IN_THE_WAY[atFolder]
    return { pass: false, refused: true, why: `nothing is delivered: ${folder} is where the tool makes the folder of the delivery, and ${words}. The tool does not follow what lies there, and does not write to it, empty it or remove it. No record of the tool was changed. Brandon moves or renames what lies at ${folder}, then the same line is run again` }
  }
  // Which folder it is: its device, its number on that device and its real path. It is noted at the first look,
  // or where nothing lay there then, as soon as the folder is made. Before each copy, before the report and at the
  // last look the path is read again: where it is not that folder any more, the line is refused and writes nothing
  // more
  const whichFolder = () => {
    try {
      const s = fs.lstatSync(folder, { bigint: true, throwIfNoEntry: false })
      return s?.isDirectory() ? { dev: s.dev, ino: s.ino, real: fs.realpathSync(folder) } : null
    } catch {
      return null
    }
  }
  let first = whichFolder()
  const layAtFirst = !!first
  /** '' where what lay at the path of the folder at the first look still lies there, else the words that say what lies there now. */
  const folderNow = () => {
    const is = whichFolder()
    const kind = Place.whatLies(folder)
    if (!first && kind === 'nothing') return ''
    if (first && is && is.dev === first.dev && is.ino === first.ino && is.real === first.real) return ''
    let real = ''
    try {
      real = fs.realpathSync(folder)
    } catch {}
    if (kind === 'nothing') return 'nothing lies there now'
    if (kind === 'link') return `a link lies there now${real ? `, which leads to ${real}` : ''}`
    if (kind !== 'folder') return 'what lies there now is not a folder'
    if (!first) return 'a folder lies there now that this run did not make'
    return real && real !== first.real ? `that path leads to ${real} now` : 'another folder lies there now'
  }
  // a record of an earlier line may name the folder or the report by a path that leads through a link above the
  // Desktop: it names the same place where its real path, with every parent resolved, is the path of this line
  const sameAs = (named, real) => typeof named === 'string' && !!named && (named === real || Place.realFolder(named) === real)
  const report = path.join(folder, `${L.TITLE} - Render Report.txt`)
  // order 418 d: the names in the folder that this delivery does not expect. A plain file under a name of a file
  // manager's own is not among them, at the first look, between the copies and at the last look alike
  const notExpected = (names) => unexpectedEntries(folder, names).filter((n) => !fileManagersOwn(folder, n))
  const targets = L.KINDS.map((kind) => ({ kind, from: checked.files[kind], to: path.join(folder, L.deliveryName(kind, mode.format.width, mode.format.height)) }))
  const other = notExpected([...targets.map(({ to }) => path.basename(to)), path.basename(report)])
  const previous = readOr(path.join(ctx.H, 'deliver.json'))
  // order 392, SHOULD 2: where the record of a delivery that passed names this folder and another opening pack than
  // the one here now, the refusal says so. It says what was measured and no more: the time and the pack the kept
  // record names, and the pack the stamp of this clone names now. The folder is never touched
  // Order 410, SHOULD 1: whose files these are is said only where it was measured. The folder holds exactly the
  // files that record names, each by its name, its size and its sha256, and nothing else: then they are the files
  // of that delivery, and the film With Prompt among them was made with the other pack. In every other case (a file
  // of another origin in the folder, a file of the record missing or changed) the sentence says what the record
  // names, and says that the tool does not say whose files these are
  let earlier = ''
  if (previous?.pass === true && sameAs(previous.folder, folder) && !P.samePack(previous.pack, packHere)) {
    const ended = readOr(path.join(ctx.H, 'ended.json'), {})?.deliver
    const when = previous.time ?? (ended?.state === 'PASS' ? ended.time : '')
    const of = when ? ` of ${when}` : ' before this one'
    // order 413 d: where the record names no pack, the tool does not know which pack that delivery was made with,
    // so it does not say that the film With Prompt is out of date: it says that the record does not name the pack
    const packWas = previous.pack ? `the opening pack ${P.packShort(previous.pack)}` : ''
    const here = P.packShort(packHere)
    const named = Array.isArray(previous.files) ? previous.files : []
    const inFolder = (f) => typeof f === 'string' && sameAs(path.dirname(f), folder)
    const theirs =
      named.some((f) => f?.kind === 'film-a') &&
      named.every((f) => inFolder(f?.file) && fileMatches(f.file, f.sha256, f.bytes)) &&
      (!previous.report || (inFolder(previous.report) && fileMatches(previous.report, previous.reportSha256))) &&
      notExpected([...named.map((f) => path.basename(f.file)), ...(previous.report ? [path.basename(previous.report)] : [])]).length === 0
    const NOT_EXACT = 'The folder does not hold exactly the files that record names, each by its name and SHA-256, so the tool does not say whose files these are'
    const MOVE = 'Move or rename this folder yourself and tell me, then I run the same line again.'
    if (theirs) {
      earlier = packWas
        ? `. These are the files of your delivery${of}, made with ${packWas}, and the opening pack of this clone is ${here} now; the film With Prompt among them is out of date. ${MOVE}`
        : `. These are the files of your delivery${of}. Its record does not name the opening pack they were made with, so the tool does not know whether the film With Prompt among them is of the pack this clone names now (${here}). ${MOVE}`
    } else {
      earlier = packWas
        ? `. The record of your delivery${of} names this folder. It was made with ${packWas}, and the opening pack of this clone is ${here} now. ${NOT_EXACT}`
        : `. The record of your delivery${of} names this folder. It does not name the opening pack that delivery was made with, and the opening pack of this clone is ${here} now. ${NOT_EXACT}`
    }
  }
  // Order 422, point 3 (the reader's line 58): what else was so when a line is refused for a file that is not the
  // tool's, where the delivery had stopped for another cause by then. That cause is said after the sentence of the
  // refusal, and is not recorded as a delivery that failed
  const ALSO = 'What else was so when the line stopped, and is not recorded either'
  const leave = (names, also = '') => ({ pass: false, refused: true, why: `left the Desktop folder alone at ${folder}. It contains other or changed files: ${names.join(', ')}${earlier}${also ? `. ${ALSO}: ${also}` : ''}` })
  // Order 410, MUST 7, as ruled: a file that another program holds open is found in the middle of the copies, so
  // this is no refusal. It stays a FAIL and its record is written. The record of a delivery that passed before it
  // lies aside by then (order 413 c, below), and the sentence says where it lies. It lies there until a delivery
  // passes again, so a second such FAIL in a row names it too
  const held = (name) => ({ pass: false, why: L.heldSentence(name) })
  // Order 413 e: what this run itself put into the folder. Where a file that is not this run's appears or changes
  // there after the first of them, the folder was not left alone, so the sentence does not say that it was. It
  // names what this run put there, says that it stays and that nothing was deleted, names the file that is not
  // this run's, and says what is done next. It stays a refusal: no record and no report of the tool changes
  /** @type {string[]} */
  const put = []
  // order 422, point 5 (the reader's line 63): whether this run wrote the record that names its report
  let recorded = false
  // Order 422, point 3 (the reader's line 57): what the tool notes of a file of the folder when it reads it back:
  // its size and its time of change, as they are before the reading and after it. At the last look every name that
  // the run expects is there, is a plain file, and has that size and that time. It is a look, and the bytes are not
  // read a second time: a file that was changed and given its old size and its old time again is not seen by it
  /** @type {Map<string, { size: bigint, changed: bigint }>} */
  const noted = new Map()
  const lookAt = (file) => {
    const s = fs.lstatSync(file, { bigint: true, throwIfNoEntry: false })
    return s?.isFile() ? { size: s.size, changed: s.mtimeNs } : null
  }
  const readBack = (file, sha256, bytes = null) => {
    const was = lookAt(file)
    if (!was || !fileMatches(file, sha256, bytes)) return false
    const is = lookAt(file)
    if (!is || is.size !== was.size || is.changed !== was.changed) return false
    noted.set(path.basename(file), was)
    return true
  }
  const GONE = 'it lay there when the tool read it back, and is not there any more'
  /** The names that are not as they were noted, each with what the look found, in brackets. */
  const notAsNoted = (names) =>
    names.flatMap((name) => {
      const was = noted.get(name)
      const s = fs.lstatSync(path.join(folder, name), { bigint: true, throwIfNoEntry: false })
      if (!s) return [`${name} (${GONE})`]
      if (!s.isFile()) return [`${name} (it was a plain file when the tool read it back, and is not one any more)`]
      if (!was || s.size !== was.size) return [`${name} (its size is not the one it had when the tool read it back)`]
      if (s.mtimeNs !== was.changed) return [`${name} (its time of change is not the one it had when the tool read it back)`]
      return []
    })
  // the one record that a run writes before its last look is the record of its report: where it was written,
  // the sentence names it, so that it does not say of every record what is not so of this one
  const recordsSay = () => `${recorded ? ` but the one that names the report of this run (${path.join(ctx.H, DESKTOP_REPORT)})` : ''}${put.includes(path.basename(report)) ? '' : ', and this run wrote no report there'}`
  /** Order 422, point 3 (the reader's line 54): null where the folder of the first look lies at its path, else the refusal that names both. */
  const notTheFolder = (also = '') => {
    const now = folderNow()
    if (!now) return null
    const had = put.length ? `This run had put these files into its folder: ${put.join(', ')}` : 'This run had put no file into its folder'
    const then = layAtFirst ? 'a folder lay there' : first ? 'nothing lay there, and this run made its folder there' : 'nothing lay there'
    return {
      pass: false,
      refused: true,
      why: `the delivery stopped and wrote nothing more: what lies at the path of its folder on the Desktop is not what lay there at the first look. The path is ${folder}. At the first look ${then}; ${now}. ${had}. Nothing was deleted. No record of the tool was changed${recordsSay()}. Tell Brandon this sentence whole, and do not delete, rename, or replace anything in either place. Brandon puts back at that path the folder that lay there before, or moves away what lies there now, then the same line is run again${also ? `. ${ALSO}: ${also}` : ''}`,
    }
  }
  const leaveAfter = (names, atLast = [], also = '') => {
    // where this run put nothing there, the folder was left alone: what the last look found is named with the rest
    if (!put.length) return leave([...names, ...atLast], also)
    const wrote = put.includes(path.basename(report))
    const records = recordsSay()
    // order 419 c Two: what the next delivery line does with a report that already lies there
    const next = wrote
      ? 'it holds each copy that lies there against the checked file and the report against that record, copies none of them again, and writes no second report'
      : priorReport
        ? 'it holds each copy that lies there against the checked file and the report that lies there against the record of it, copies none of them again, and writes no second report'
        : 'it holds each copy that lies there against the checked file, copies none of them again, and writes the report'
    const notOurs = names.filter((n) => !put.includes(n))
    const notAsWritten = names.filter((n) => put.includes(n))
    const found = [
      ...(notOurs.length ? [`the folder held what this run did not put there: ${notOurs.join(', ')}`] : []),
      ...(notAsWritten.length ? [`what this run wrote there does not read back as it was written: ${notAsWritten.join(', ')}`] : []),
      ...(atLast.length ? [`at the last look a file was not as the tool had read it back: ${atLast.join(', ')}`] : []),
    ].join(', and ')
    // where every file that the sentence names is gone, there is none to take out of the folder
    const act = !names.length && atLast.length && atLast.every((a) => a.endsWith(`(${GONE})`)) ? 'Brandon looks at the folder himself' : 'Brandon takes that file out of the folder himself'
    return {
      pass: false,
      refused: true,
      why: `stopped in the middle of the delivery to ${folder}: after the copies of this run began, ${found}. This run put these files there: ${put.join(', ')}. They stay as they are, and nothing was deleted. No record of the tool was changed${records}. Tell Brandon the folder and the file named first, and do not delete, rename, or replace anything there. ${act}, then the same line is run again: ${next}${also ? `. ${ALSO}: ${also}` : ''}`,
    }
  }
  if (other.length) return leave(other)
  const exists = (file) => !!fs.lstatSync(file, { throwIfNoEntry: false })
  const priorReport = exists(report)
  // Order 422, point 5 (the reader's line 63): a report that lies there is the tool's own by the record of the
  // delivery that passed, or by the record of the report that a delivery line wrote there (DESKTOP_REPORT). It is
  // held to the sha256 that record names, and to its size where the record names one
  const written = readOr(path.join(ctx.H, DESKTOP_REPORT))
  const ownReport = !priorReport
    ? ''
    : sameAs(previous?.report, report) && fileMatches(report, previous?.reportSha256)
      ? previous.reportSha256
      : sameAs(written?.report, report) && typeof written.bytes === 'number' && fileMatches(report, written.sha256, written.bytes)
        ? written.sha256
        : ''
  if (priorReport && !ownReport) return leave([path.basename(report)])
  // Order 419 c One, with order 422 point 3 (the reader's line 55): the first look, before the first copy. A name
  // of a copy that is filled now, by a plain file that is the checked file byte for byte, is a copy that lay there
  // (`lay`): it is held to the checked file and is not copied again. Every other name of a copy is empty now, and
  // is filled by this run's own exclusive copy or it is a refusal: a file that comes to such a name after this
  // look is a file that this run did not put there, whatever bytes it holds
  /** @type {Set<string>} */
  const lay = new Set()
  for (const { kind, from, to } of targets) {
    if (!from || !fileMatches(from.file, from.sha256, from.bytes)) return { pass: false, refused: true, why: `${kind} is not the file that was checked any more (${from ? short(from.file) : 'not named'}). Run the check again` }
    if (!exists(to)) continue
    if (!fileMatches(to, from.sha256, from.bytes)) return leave([path.basename(to)])
    lay.add(path.basename(to))
  }
  // the copies and the report, in a function of its own, so that every way it ends goes through the lines below it
  const copies = async () => {
    fs.mkdirSync(folder, { recursive: true })
    // nothing lay at the path at the first look: the folder is noted now, as this run made it
    first ??= whichFolder()
    const rows = []
    const files = []
    for (const { kind, from: f, to } of targets) {
      const name = path.basename(to)
      const moved = notTheFolder()
      if (moved) return moved
      if (!lay.has(name)) {
        // a name that was empty at the first look: what lies there now came in the meantime, and the copy itself
        // refuses what comes after this look (it is made exclusively)
        if (exists(to)) return leaveAfter([name])
        try {
          ctx.say(`copying ${name} (MEASURED: ${mb(f.bytes)})`)
          fs.copyFileSync(f.file, to, fs.constants.COPYFILE_EXCL)
          put.push(name)
        } catch (e) {
          if (e.code === 'EEXIST') return leaveAfter([name])
          if (L.heldOpen(e)) return held(name)
          throw e
        }
      }
      const same = readBack(to, f.sha256, f.bytes)
      // a copy that lay there at the first look and is not the checked file any more was changed by another: the
      // sentence of a copy that is not the checked file is kept for a copy that this run made
      if (!same && lay.has(name)) return leaveAfter([name])
      rows.push({ check: path.basename(to), found: same ? `MEASURED: ${mb(f.bytes)}, sha256 ${f.sha256}` : 'not the checked file', wanted: 'the checked file, byte for byte', pass: same })
      files.push({ kind, file: to, bytes: f.bytes, sha256: f.sha256 })
    }
    const pass = rows.every((r) => r.pass)
    if (!pass) return { pass, why: 'a copy on the Desktop is not the file that was checked', rows, folder, files, small: mode.small, pack: packHere }
    const moved = notTheFolder()
    if (moved) return moved
    const more = notExpected([...targets.map(({ to }) => path.basename(to)), ...(priorReport ? [path.basename(report)] : [])])
    if (more.length) return leaveAfter(more)
    let reportSha256
    try {
      if (priorReport) {
        reportSha256 = ownReport
        if (!readBack(report, reportSha256)) return leaveAfter([path.basename(report)])
      } else {
        const body = reportText({ machine, mode, checked, files, rows, folder })
        reportSha256 = crypto.createHash('sha256').update(body).digest('hex')
        // the record names the report before the report lies there (the reader's line 63)
        Place.putJson(path.join(ctx.H, DESKTOP_REPORT), { what: 'the report that the delivery line of this tool wrote into the folder on the Desktop, by its path, with its sha256 and its size', report, sha256: reportSha256, bytes: Buffer.byteLength(body), time: new Date().toISOString() })
        recorded = true
        fs.writeFileSync(report, body, { flag: 'wx' })
        put.push(path.basename(report))
        if (!readBack(report, reportSha256)) return leaveAfter([path.basename(report)])
      }
    } catch (e) {
      if (e.code === 'EEXIST') return leaveAfter([path.basename(report)])
      if (L.heldOpen(e)) return held(path.basename(report))
      throw e
    }
    // Order 419 c Two: the last look. After the report is written and read back the folder is listed once more,
    // and only then is a record or a report of the tool replaced and PASS said. A name that the tool did not put
    // there is the refusal of order 413 e: the records and the report of the run before stay as they were. What
    // comes into the folder after this look is after the delivery, and the PASS says what was so at this look
    // the last look reads the path of the folder again (the reader's line 54)
    const gone = notTheFolder()
    if (gone) return gone
    const expected = [...targets.map(({ to }) => path.basename(to)), path.basename(report)]
    const last = notExpected(expected)
    const changed = notAsNoted(expected)
    if (last.length || changed.length) return leaveAfter(last, changed)
    // order 418 d: what lies there under a name of a file manager's own is said in a line above the verdict, which
    // the report of this line holds. No record names it, and the sentence of the PASS is as it was
    try {
      const theirs = fs.readdirSync(folder).filter((n) => fileManagersOwn(folder, n)).sort()
      if (theirs.length) ctx.say(L.fileManagersSays(folder, theirs))
    } catch (e) {
      ctx.note(`the folder could not be listed for the names of a file manager's own files: ${String(e?.message ?? e)}`)
    }
    return { pass, why: `the four files and the report are in ${folder}. Next, only if Brandon says yes to sending them to the remote team: node tools/handoff.mjs upload. Then: node tools/handoff.mjs clean`, rows, folder, files, report, reportSha256, small: mode.small, pack: packHere, sources: checked.sources ?? null, time: new Date().toISOString() }
  }
  // Order 413 c: from here on the Desktop is written to. Wherever a delivery passed before, its record is made
  // safe first. Where that cannot be done the line is refused here, before any copy
  const aside = path.join(ctx.H, DELIVER_BEFORE)
  const before = keepPassedBefore(ctx, previous)
  if (before.why) return { pass: false, refused: true, why: before.why }
  // the ways a delivery ends are told apart by their fields, as before, and the fields are the ones of Delivery
  /** @type {Delivery} */
  let done
  try {
    done = await copies()
  } catch (e) {
    // an error of the tool itself in the middle of the copies is a FAIL with a record too, as carryOut of
    // tools/handoff.mjs says it: it is caught here so that its sentence names the record kept aside. A place of
    // the tool that is in the way is no fault of the tool, and is said as carryOut says it
    ctx.note(String(e?.stack ?? e))
    done = Place.isInTheWay(e) ? { pass: false, why: L.placeStopSays(e) } : { pass: false, why: `the tool itself stopped on an error, which is a fault of the tool and not of this machine: ${String(e?.message ?? e).split('\n')[0]}`, error: String(e?.stack ?? e) }
  }
  // Order 422, point 3 (the reader's line 58): before a FAIL of a delivery is recorded, the folder is listed. A
  // name there that neither lay there as a checked copy or as the tool's own report at the first look, nor was put
  // there by this run, gives the refusal of order 413 e, with what else was so: the records and the report of the
  // run before stay as they were
  if (!done.pass && !done.refused) {
    let strangers = []
    const moved = notTheFolder(done.why)
    try {
      if (!moved) strangers = notExpected([...lay, ...put, ...(priorReport ? [path.basename(report)] : [])])
    } catch (e) {
      ctx.note(`the folder could not be listed before the FAIL was recorded: ${String(e?.message ?? e)}`)
    }
    if (moved) done = moved
    else if (strangers.length) done = leaveAfter(strangers, [], done.why)
  }
  // Order 422 (the reader's line 65, three): the record kept aside stays where it lies until a new PASS is
  // recorded. It is not taken away here: this function ends before the record of this delivery is written. The
  // word that writes the records takes it away after it wrote the PASS (dropPassedBefore, below), and only where
  // the file at that path still is the record this line knows by its sha256. A refusal leaves the record as it
  // was and leaves the copy aside too. A FAIL takes the place of the record: its sentence and its record say where
  // the record that passed before it lies
  if (done.pass) ctx.passedBeforeKept = before.sha256
  else if (!done.refused && before.sha256) {
    done = { ...done, why: `${done.why}. The record of the delivery that passed here before this one is kept at ${aside}`, passedBefore: { file: aside, sha256: before.sha256 } }
  }
  return done
}

/**
 * Order 422 (the reader's line 65, three): after the PASS of a delivery is recorded, the record of the delivery
 * that passed before it, kept aside, is not needed any more and is taken away. Only a plain file that still is
 * that record by its sha256 is taken away, by its name alone: a link, a folder, or a file with other bytes at that
 * path is not the tool's copy, and is left where it lies.
 */
export function dropPassedBefore(ctx) {
  const aside = path.join(ctx.H, DELIVER_BEFORE)
  const sha256 = ctx.passedBeforeKept
  try {
    if (!sha256 || Place.whatLies(aside) !== 'file') return false
    if (L.sha256File(aside) !== sha256) {
      ctx.note(`the file at ${aside} is not the record this delivery kept aside (another sha256), so it is left where it lies`)
      return false
    }
    return Place.takeAway(aside)
  } catch (e) {
    ctx.note(`the record kept aside could not be taken away at ${aside}: ${L.whyNotAt(aside, e)}`)
    return false
  }
}

/** Order 422, point 3 (the reader's line 62): the list of what the clean removes, written before anything is removed. */
export const CLEAN_LIST = 'clean-list.json'
const CLEAN_KINDS = { file: 'a plain file', link: 'a link', folder: 'a folder', other: 'something that is no file, no link and no folder' }

/**
 * What lies at a path, by a look that follows no link: its kind, and for a folder the numbers that say which
 * folder it is, so that the clean sees whether the folder of its list lies there still. Null where nothing lies.
 * @returns {{ kind: 'file' | 'link' | 'folder' | 'other', id?: string } | null}
 */
function whatIs(p) {
  let st
  try {
    st = fs.lstatSync(p, { bigint: true })
  } catch (e) {
    if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') return null
    throw e
  }
  if (st.isSymbolicLink()) return { kind: 'link' }
  if (st.isDirectory()) return { kind: 'folder', id: `${st.dev}:${st.ino}` }
  return { kind: st.isFile() ? 'file' : 'other' }
}

/**
 * Removes a folder only where it is empty, and never what lies in it.
 * @returns {string[]} the names that lie in it still, where it could not go; none where it is gone
 */
function removeEmpty(dir) {
  for (let tries = 0; ; tries++) {
    try {
      fs.rmdirSync(dir)
      return []
    } catch (e) {
      if (e?.code === 'ENOENT') return []
      if (!['ENOTEMPTY', 'EEXIST', 'EBUSY', 'EPERM'].includes(e?.code)) throw e
      const names = fs.readdirSync(dir)
      if (names.length) return names
      // on Windows a folder can count as not empty for a moment after its last file went: it is tried again
      if (tries >= 20) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
    }
  }
}

/**
 * Whether the record of the render (render-state.json) holds a start of the render that is later than the delivery
 * on record: the words for it, or '' where it holds none or where a time is not on record. The time of the delivery
 * is the one in its own record, else the one in the record of how each word ended.
 * @param {{ H: string }} ctx
 * @param {any} delivered the record of the deliver word
 */
export function renderSinceDelivery(ctx, delivered) {
  const stateFile = path.join(ctx.H, 'render-state.json')
  const at = Date.parse(delivered?.time ?? readOr(path.join(ctx.H, 'ended.json'))?.deliver?.time ?? '')
  const sessions = readOr(stateFile)?.sessions
  if (!Number.isFinite(at) || !Array.isArray(sessions)) return ''
  const starts = sessions.map((s) => Date.parse(s?.start ?? '')).filter((t) => Number.isFinite(t) && t > at)
  if (!starts.length) return ''
  return `by the record of the render (${short(stateFile)}) a render was started here at ${new Date(Math.max(...starts)).toISOString()}, and the last delivery passed before that, at ${new Date(at).toISOString()}, so it is no delivery of that render`
}

/** @param {((ctx: any, mode: any) => {file: string, entries: number, bytes: number}) | null} recordsZip */
export function clean(ctx, recordsZip = null) {
  const delivered = readOr(path.join(ctx.H, 'deliver.json'))
  const packHere = readStamp()?.opening?.files ?? null
  // order 392, SHOULD 4: where no delivery passed because the finished work is of another opening pack than the stamp
  // names now, the delivery line would be refused: the clean says why, and names the status line. These two are
  // refusals: nothing was deleted, and the records of a clean that passed stay as they were
  const otherWork = !delivered?.pass ? A.otherPackOfWork({ checked: readOr(path.join(ctx.H, 'check.json')), pack: packHere }) : ''
  if (otherWork) return { pass: false, refused: true, why: `nothing is deleted, and the work files stay: no delivery has passed, and ${otherWork}. ${OTHER_PACK}` }
  if (!delivered?.pass) return { pass: false, refused: true, why: 'nothing is deleted before the delivery has passed. Run: node tools/handoff.mjs deliver' }
  // order 373, MUST 2: a delivery of films made with another opening pack than this clone holds now does not count
  if (!P.samePack(delivered.pack, packHere)) return { pass: false, refused: true, why: `the last delivery was of films made with ${delivered.pack ? `another opening pack (${P.packShort(delivered.pack)})` : 'an opening pack its record does not name'}, and the stamp of this clone names ${P.packShort(packHere)}, so the work files stay. ${OTHER_PACK}` }
  // Found on the real road after order 410 (three small renders, one after the other, in one clone): a delivery that
  // passed before a later render was started is no delivery of that render, and it let this line delete what the
  // later render had drawn and nobody had delivered. The record of the render holds each start of it and goes with
  // the clean that passes; a start in it that is later than the delivery on record ends the line here, as a refusal
  const later = renderSinceDelivery(ctx, delivered)
  if (later) return { pass: false, refused: true, why: `nothing is deleted, and the work files stay: ${later}. ${OTHER_PACK}` }
  const files = Array.isArray(delivered.files) ? delivered.files : []
  const bad = L.KINDS.find((kind) => files.filter((f) => f?.kind === kind).length !== 1)
  // order 410, MUST 7: the next four come before anything is deleted too, so they are refusals as well: the report
  // of a clean that passed and its row in the record of how each word ended stay as they were
  if (bad || files.length !== L.KINDS.length) return { pass: false, refused: true, why: 'the last delivery does not name all the checked files, so the work files stay. Run the delivery again' }
  for (const f of files) if (!fileMatches(f.file, f.sha256, f.bytes)) return { pass: false, refused: true, why: `${f.file} does not match the last delivery by SHA-256, so the work files stay. Run the delivery again` }
  if (delivered.report && !fileMatches(delivered.report, delivered.reportSha256)) return { pass: false, refused: true, why: `${delivered.report} does not match the last delivery by SHA-256, so the work files stay. Run the delivery again` }
  // Order 422, point 3 (the reader's lines 62 and 39): the roots of the clean, the folder on the Desktop, each
  // delivered file and the report are taken by their real paths, with every parent resolved, and none may lie in
  // another: nothing that was delivered in a root, and no root in the folder of the delivery
  const roots = [['master'], ['deliver'], ['work']].map((parts) => Place.realFolder(rel('out', ...parts)))
  const liesIn = (inner, outer) => {
    const part = path.relative(outer, inner)
    return !path.isAbsolute(part) && part !== '..' && !part.startsWith(`..${path.sep}`)
  }
  const inWork = (f) => roots.some((dir) => liesIn(Place.realFolder(f), dir))
  if (files.some((f) => inWork(f.file))) return { pass: false, refused: true, why: 'the Desktop copies are inside the render work folders, so the work files stay' }
  if (delivered.report && inWork(delivered.report)) return { pass: false, refused: true, why: `the report on the Desktop (${delivered.report}) is inside the render work folders, so the work files stay` }
  const desk = [...new Set([...(typeof delivered.folder === 'string' && delivered.folder ? [delivered.folder] : []), ...files.map((f) => path.dirname(f.file)), ...(delivered.report ? [path.dirname(delivered.report)] : [])].map((d) => Place.realFolder(d)))]
  const around = desk.find((d) => roots.some((dir) => liesIn(dir, d)))
  if (around) return { pass: false, refused: true, why: `the render work folders are inside the folder of the delivery (${around}), so the work files stay` }
  // Order 422, point 2 (the reader's lines 39 and 65): what the clean will remove is looked at first, with a look
  // that follows no link, before the zip of the records is written and before anything is deleted. Between the
  // clone and each of these places every folder is a real folder. A folder goes only where it is the tool's own by
  // the record of its trees (out/work/handoff/trees.json); a plain file goes by its name; a link goes as a link,
  // and what it points at is not touched. A folder that the record does not name, and what is neither a folder,
  // a plain file nor a link, is in the way: nothing is deleted, and the sentence names the path
  for (const place of [path.join(ctx.H, Place.TREES), rel('out', 'work', Place.TREES), rel('out', 'master'), rel('out', 'deliver')]) {
    const chain = Place.chainWhy(place)
    if (chain) return { pass: false, refused: true, why: L.placeCleanSays(path.dirname(place), chain) }
  }
  const namesIn = (dir) => {
    try {
      return fs.readdirSync(dir)
    } catch {
      return []
    }
  }
  // the reports stay, and so does what the doctor, the short test and the delivery found; the state of the render goes
  const keep = (n) => /^report-.*\.txt$/.test(n) || ['doctor.json', 'test.json', 'check.json', 'deliver.json', DESKTOP_REPORT, 'upload.json', 'upload-release.json', 'upload', 'job.json', 'job-seen.json', Place.TREES, BUNDLE_RECORDS, PREVIEWS, CLEAN_LIST].includes(n)
  const wanted = [rel('out', 'master'), rel('out', 'deliver'), ...namesIn(rel('out', 'work')).filter((n) => n !== 'handoff').map((n) => rel('out', 'work', n)), ...namesIn(ctx.H).filter((n) => !keep(n)).map((n) => path.join(ctx.H, n))]
  /** @type {{ p: string, kind: string }[]} */
  const tops = []
  for (const p of wanted) {
    const kind = Place.whatLies(p)
    if (kind === 'nothing') continue
    if (kind === 'other' || (kind === 'folder' && !Place.isOwnTree(ctx.H, p))) return { pass: false, refused: true, why: L.placeCleanSays(p, Place.treeWhy(ctx.H, p) ?? { path: p, words: 'what lies at that path is not a folder' }) }
    tops.push({ p, kind })
  }
  // Order 422, point 3 (the reader's lines 62 and 39): the list of what the clean removes, entry by entry, by a look
  // that follows no link, a folder before what lies in it. It is written to a file before anything is removed, and
  // only what stands on it is removed
  /** @type {{ p: string, kind: string, id?: string }[]} */
  const list = []
  const listAll = (p) => {
    const is = whatIs(p)
    if (!is) return
    list.push({ p, ...is })
    if (is.kind === 'folder') for (const n of fs.readdirSync(p).sort()) listAll(path.join(p, n))
  }
  for (const { p } of tops) listAll(p)
  const listFile = path.join(ctx.H, CLEAN_LIST)
  Place.putJson(listFile, {
    what: 'what the clean line removes, written before anything is removed. Each entry is named by its path in the clone, a folder before what lies in it. A link is taken away as a link, and what it points at is not touched. What is not on this list is not removed',
    time: new Date().toISOString(),
    clone: rel(),
    entries: list.map((e) => ({ path: short(e.p), is: e.kind })),
  })
  // the records of the render are kept as one zip before anything goes, so that an upload after this still has them
  let kept = ''
  if (recordsZip && fs.existsSync(path.join(ctx.H, 'render-state.json'))) {
    try {
      const z = recordsZip(ctx, modeOf(ctx, loadCfg()))
      kept = `${short(z.file)} (${z.entries} files, ${mb(z.bytes)})`
    } catch (e) {
      // order 422, point 2: a place that is in the way is said by its path, in the sentence of such a place
      if (Place.isInTheWay(e)) throw e
      return { pass: false, why: `the records of the render could not be kept as a zip (${e.message}), so the work files stay` }
    }
  }
  const before = X.freeBytes(rel())
  const folders = new Map(list.filter((e) => e.kind === 'folder').map((e) => [e.p, e.id]))
  const onList = new Set(list.map((e) => e.p))
  /** @type {string[]} */
  const left = []
  // from the end of the list, so that what lies in a folder goes before the folder
  for (const e of [...list].reverse()) {
    // the folder that holds the entry is the folder of the list still: where it is not, the entry is not touched
    const up = path.dirname(e.p)
    if (folders.has(up) && whatIs(up)?.id !== folders.get(up)) continue
    const now = whatIs(e.p)
    if (!now) continue
    if (now.kind !== e.kind || now.id !== e.id) {
      left.push(`${short(e.p)} (${CLEAN_KINDS[now.kind]} lies there now, and ${CLEAN_KINDS[e.kind]} lay there when the list was written)`)
      continue
    }
    if (e.kind !== 'folder') {
      // a plain file by its name; a link as a link, and what it points at is not touched
      fs.rmSync(e.p, { force: true })
      continue
    }
    const later = removeEmpty(e.p)
    for (const n of later) if (!onList.has(path.join(e.p, n))) left.push(`${short(path.join(e.p, n))} (it came after the list was written)`)
  }
  const gone = []
  for (const { p, kind } of tops) {
    if (Place.whatLies(p) !== 'nothing') continue
    if (kind === 'folder') Place.forgetTree(ctx.H, p)
    gone.push(short(p))
  }
  const after = X.freeBytes(rel())
  const leftSays = left.length ? `. Not deleted, because what lies there was not on the list that the tool wrote before it deleted anything (${short(listFile)}): ${left.slice(0, 5).join(', ')}${left.length > 5 ? `, and ${left.length - 5} more, which the report names` : ''}` : ''
  return {
    pass: true,
    why: `the work files are deleted and ${L.gb(Math.max(0, after - before)).toFixed(1)} GB of disk is regained (${L.gb(after).toFixed(1)} GB free now). The delivered files on the Desktop, the reports${kept ? `, the records of the render as one zip (${kept})` : ''} and the clone itself stay${leftSays}`,
    gone,
    left,
    regainedBytes: Math.max(0, after - before),
    rows: gone.map((g) => ({ check: g, found: 'deleted', wanted: 'a work folder of the render, which git does not track', pass: true })),
    look: left.map((l) => `not deleted, because what lies there was not on the list: ${l}`),
    where: [{ label: 'THE LIST OF WHAT WAS DELETED', path: listFile }],
    listed: { title: `THE LIST of what this line deleted, written to ${short(listFile)} before anything was deleted. ${list.length} ${list.length === 1 ? 'entry' : 'entries'}, a folder before what lay in it:`, lines: list.map((e) => `  ${e.kind.padEnd(6)} ${short(e.p)}`) },
  }
}

export { short, mb, round, sum, readOr, loadCfg, rgbOfFile }
