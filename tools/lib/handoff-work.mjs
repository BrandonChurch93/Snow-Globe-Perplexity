// The machine's part of the render handoff: the children a word starts, the doctor and the setup. tools/handoff.mjs
// calls these; tools/lib/handoff.mjs holds the rules they follow and tools/lib/handoff-machine.mjs what they read from
// the machine. The film's own words are in tools/lib/handoff-render.mjs.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { rel, readJson, writeJson } from './paths.mjs'
import { engineHash } from './hashes.mjs'
import * as L from './handoff.mjs'
import * as A from './handoff-approve.mjs'
import * as X from './handoff-machine.mjs'
import * as F from './handoff-film.mjs'
import { CARD_ENV, PROFILE_ENV, profileRoot, stopVerifiedTree } from './handoff-processes.mjs'

const WIN = process.platform === 'win32'
const short = (p) => path.relative(rel(), p).split(path.sep).join('/') || '.'
const mb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`
const round = (x, d = 2) => Math.round(x * 10 ** d) / 10 ** d
const sum = (list) => list.reduce((a, b) => a + b, 0)

const readOr = (file, fallback = null) => {
  try {
    return readJson(file)
  } catch {
    return fallback
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Children. Every child is a program by its full path or a name the system finds as an .exe: never npm, npx or a
// .cmd by a bare name, and never a shell.

/** The tools a run started and did not see end, by process number and start time. */
function trackChild(ctx, pid, on) {
  if (!pid) return null
  const started = on ? X.processStart(pid) : null
  if (!ctx.H) return started
  const f = path.join(ctx.H, 'children.json')
  const old = readOr(f, [])
  const list = Array.isArray(old) ? old.filter((r) => r?.pid && r.pid !== pid) : []
  if (started) list.push({ pid, started })
  try {
    fs.mkdirSync(ctx.H, { recursive: true })
    fs.writeFileSync(f, JSON.stringify(list))
  } catch {}
  return started
}

/**
 * Runs a program to its end. `silent` is the seconds without a line after which it is ended with all it started.
 * @param {any} ctx
 * @param {string} file
 * @param {string[]} args
 * @param {((line: string) => void) | null} onLine
 * @param {{ env?: NodeJS.ProcessEnv | null, silent?: number, onStart?: ((child: { pid: number, started: string | null }) => void) | null }} options
 * @returns {Promise<{ code: number | null, tail: string[], seconds: number, silent: boolean }>}
 */
export function runFile(ctx, file, args, onLine = null, { env = null, silent = 0, onStart = null } = {}) {
  return new Promise((resolve) => {
    const t0 = Date.now()
    let child
    try {
      // on macOS and Linux a tool leads a process group of its own, so that it can be ended with all it started
      child = spawn(file, args, { cwd: rel(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: env ?? process.env, detached: !WIN })
    } catch (e) {
      return resolve({ code: -1, tail: [e.message], seconds: 0, silent: false })
    }
    const started = trackChild(ctx, child.pid, true)
    onStart?.({ pid: child.pid, started })
    const tail = []
    let rest = ''
    let heard = Date.now()
    let ended = false
    const watch =
      silent > 0
        ? setInterval(() => {
            if (ended || Date.now() - heard < silent * 1000) return
            ended = true
            ctx.note(`  the tool wrote no line for ${Math.round(silent / 60)} min: it is ended here with all it started`)
            if (!stopVerifiedTree({ pid: child.pid, started })) child.kill()
          }, 5000)
        : null
    const line = (l) => {
      if (!l) return
      tail.push(l)
      if (tail.length > 80) tail.shift()
      ctx.note(`  | ${l}`)
      onLine?.(l)
    }
    const take = (d) => {
      heard = Date.now()
      const lines = (rest + d).split(/\r?\n/)
      rest = lines.pop() ?? ''
      lines.forEach(line)
    }
    const done = (code, more = []) => {
      if (watch) clearInterval(watch)
      trackChild(ctx, child.pid, false)
      resolve({ code, tail: [...tail, ...more], seconds: (Date.now() - t0) / 1000, silent: ended })
    }
    child.stdout.on('data', take)
    child.stderr.on('data', take)
    child.on('error', (e) => done(-1, [e.message]))
    child.on('close', (code) => {
      line(rest)
      done(code)
    })
  })
}
export const runTool = (ctx, tool, args, onLine = null, options = {}) => {
  ctx.note(`> node tools/${tool} ${args.join(' ')}`)
  return runFile(ctx, process.execPath, [rel('tools', tool), ...args], onLine, options)
}
const lastLines = (r, n = 12) => r.tail.slice(-n).join('\n')
/** The sentence a failed tool ended with: its own last line that starts with its name, or its last line. */
const whyOf = (r) => {
  const own = [...r.tail].reverse().find((l) => /^(\[\d+\] )?(animatic|final|handoff-run|handoff-stand-in-draw): /.test(l) || /^Error: /.test(l))
  return (own ?? r.tail[r.tail.length - 1] ?? `it ended with code ${r.code}`).replace(/^(\[\d+\] )?/, '')
}

// ---------------------------------------------------------------------------------------------------------------------
// Modes. The tool's own tests draw small and in software; a real run never does.

export function modeOf(ctx, marks = F.readMarks()) {
  const cfg = loadCfg()
  const small = ctx.T.small
  const byId = (id) => Object.values(cfg.formats).find((f) => f.id === id)
  const master = byId(marks.format)
  // On the Linux machines of the tool's own tests there is no installed Chrome and no card: the pinned browser draws.
  const local = !(ctx.T.linux && process.platform === 'linux')
  return { small, local, format: small ? byId('preview') : master, master, fps: marks.fps, tier: small ? 'draft' : marks.tier, plan: marks.planFile }
}

const loadCfg = () => readJson(rel('config', 'showcase.json'))

/** The Chrome switches of every local run: the graphics card by name, and what a test asked for. */
export function setChromeSwitches(ctx) {
  // a test switch may name the layer Chrome draws through; Chrome asks for a second word before it draws in SwiftShader
  const extra = ['--force_high_performance_gpu', ...(ctx.T.angle ? [`--use-angle=${ctx.T.angle}`] : []), ...(ctx.T.angle === 'swiftshader' ? ['--enable-unsafe-swiftshader'] : [])]
  process.env.SHOWCASE_LOCAL_ARGS = extra.join(' ')
  if (ctx.H) process.env[PROFILE_ENV] = profileRoot(ctx.H)
  // the film's own draw tool knows the software browser alone: this word puts the installed Chrome on the card in its place
  if (ctx.T.linux && process.platform === 'linux') delete process.env[CARD_ENV]
  else {
    process.env[CARD_ENV] = '1'
    // that tool looks for its pinned browser and its software renderer before it starts one: it is handed the installed Chrome and the renderer that needs no file
    const chrome = X.locate('chrome', 'chrome').file
    if (chrome && !(process.env.SHOWCASE_CHROME && fs.existsSync(process.env.SHOWCASE_CHROME))) process.env.SHOWCASE_CHROME = chrome
    process.env.SHOWCASE_RENDERER = 'swiftshader'
  }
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
      shaderFile = path.join(ctx.H, 'shader-messages-doctor.txt')
      fs.writeFileSync(shaderFile, S.shaderList(shaders, [`${L.TITLE}: what the shader compiler wrote, program by program`, `written   ${new Date().toISOString()}`, `drawn by  ${gl?.renderer ?? 'nothing'}`, `browser   ${session.browserVersion}`, `page      the build's own page, film B frame 0 at ${mode.format.width} x ${mode.format.height}, one sample`, ''], { srcDir: rel('src') }))
      fs.rmSync(path.join(ctx.H, 'shaders-doctor'), { recursive: true, force: true })
      S.writeShaders(shaders, path.join(ctx.H, 'shaders-doctor'))
    }
    const programs = shaders ? { linked: shaders.linked, withLog: shaders.logs.length, file: shaderFile, different: S.briefLogs(shaders) } : null
    return { browser: session.browserVersion, gl, caps, picture, drawProblem, loadSeconds, lost, maths, programs, errors: [...page.errors] }
  } finally {
    await session.close().catch(() => {})
  }
}

/** The renderer and the browser's version alone, from a blank page: what is read again before every render process. */
export async function readRenderer(mode) {
  const { launch } = await import('./browser.mjs')
  const browser = await launch({ local: mode.local })
  try {
    const page = await browser.newPage()
    const gl = await page.evaluate(GL_FACTS)
    return { browser: browser.version(), renderer: gl ? gl.renderer : 'no WebGL', vendor: gl ? gl.vendor : '' }
  } finally {
    await browser.close().catch(() => {})
  }
}

/** The bytes of everything under a folder, counted lightly. */
export function bytesUnder(dir) {
  let total = 0
  let names = []
  try {
    names = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const n of names) {
    const f = path.join(dir, n.name)
    if (n.isDirectory()) total += bytesUnder(f)
    else {
      try {
        total += fs.statSync(f).size
      } catch {}
    }
  }
  return total
}

/**
 * The room the render needs at its fullest, and what of it lies on the drive already.
 * @param {any} ctx
 * @param {any} mode
 * @param {any} marks
 * @param {{ pngBytes?: number, rate?: number } | null} measured
 */
export function roomPlan(ctx, mode, marks, measured = null) {
  const test = measured ?? readOr(path.join(ctx.H, 'test.json'))
  const scale = mode.small ? (mode.format.width * mode.format.height) / (marks.width * marks.height) : 1
  const need = F.roomNeed({ pngBytes: test?.pngBytes > 0 ? test.pngBytes : F.PNG_BYTES * scale, pieceMost: F.PIECE_MOST, rate: test?.rate ?? F.RATES[0], marks })
  const all = mode.small ? Math.round((need.pictures + need.witnesses + (need.pieces + need.films) * scale) * 1.1) : need.all
  const mine = `-${mode.format.id}-${mode.tier}-${mode.fps}`
  const final = rel('out', 'work', 'final')
  let pieces = 0
  try {
    for (const n of fs.readdirSync(final)) if (n.endsWith(mine)) pieces += bytesUnder(path.join(final, n))
  } catch {}
  const there = pieces + bytesUnder(path.join(ctx.H, 'films')) + bytesUnder(path.join(ctx.H, 'frames'))
  return { need: all, there, left: Math.max(0, all - there), spare: mode.small ? 64 * 1024 ** 2 : 3 * 1024 ** 3 }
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

export async function doctor(ctx, { draw = true } = {}) {
  const rows = []
  const row = (check, found, wanted, pass) => rows.push({ check, found, wanted, pass })
  const out = { pass: false, why: '', rows, time: new Date().toISOString() }
  const after = []
  // what stops nothing and must still be looked at by the Builder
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
  for (const c of machine.cards) ctx.say(`video card ${c.name}${c.driverVersion ? `, driver ${c.driverVersion}` : ''}${c.driverDate ? ` of ${c.driverDate}` : ''}${c.memoryBytes ? `, ${L.gb(c.memoryBytes).toFixed(1)} GB (${c.memoryFrom})` : ''}`)
  ctx.say(`power      ${machine.power}`)
  ctx.say(`read with  ${machine.readWith}`)
  if (machine.onBattery) row('power', machine.power, 'mains power for a render of hours', null)
  // the driver of the card that draws: a part of the build a short test passes on
  const driver = A.driverText({ platform: process.platform, os: machine.os, cards: machine.cards, wanted: L.wantedCard(machine.cards) })
  out.driver = driver.text
  ctx.say(`driver     ${driver.text}`)
  // what bears on a render of hours and stops nothing here: each is a LOOK line of the report that goes into the channel
  const restart = pendingRestart()
  out.pendingRestart = restart
  ctx.say(`restart    ${restart.read ? (restart.why ? `Windows waits for one: ${restart.why}` : 'Windows waits for none') : restart.said}`)
  out.longRun = A.longRunLines({ onBattery: machine.onBattery, power: machine.power, pendingRestart: restart.why, driverMissing: driver.missing })
  for (const l of out.longRun) look.push(l.text)

  // the tools
  const tools = X.readTools()
  out.tools = tools
  const plat = process.platform
  const need = (tool, ok, found, wanted) => {
    if (ok) return row(tool, found, wanted, true)
    fail(tool, found, wanted, `${tool} ${found}. ${L.missingProgram(tool === 'ffprobe' ? 'ffmpeg' : tool)}`)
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

  // the clone, the film's marks and the build
  const marks = F.readMarks()
  const bad = F.marksProblems(marks)
  if (bad.length) fail("the film's marks", bad.join('; '), 'render/film/MARKS.json, whole', `the film's marks are not whole: ${bad.join('; ')}. The checkout is damaged or not at the pin`)
  const hash = engineHash()
  out.engineHash = hash
  const git = (args) => {
    const r = spawnSync('git', args, { cwd: rel(), encoding: 'utf8', windowsHide: true })
    return r.status === 0 ? r.stdout.trim() : ''
  }
  out.commit = git(['rev-parse', 'HEAD'])
  out.head = out.commit
  const edited = git(['status', '--porcelain']).split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  ctx.say(`clone      ${rel()} at commit ${out.commit || 'not read'}${edited.length ? `, ${edited.length} ${edited.length === 1 ? 'path is' : 'paths are'} changed or new: ${edited.slice(0, 6).join(', ')}` : ', the tree is clean'}`)
  if (!bad.length) {
    if (hash === marks.engine) row('engine mark', hash, `${marks.engine}, the mark of the delivered finals`, true)
    else fail('engine mark', hash, `${marks.engine}, the mark of the delivered finals`, `the engine here is ${hash} and the delivered finals were drawn on ${marks.engine}: ${L.hashCause()}${edited.length ? `. Changed here: ${edited.slice(0, 6).join(', ')}` : ''}`)
  }
  const built = readOr(rel('dist', 'build.json'))
  const hasModules = fs.existsSync(rel('node_modules', 'playwright-core')) && fs.existsSync(rel('node_modules', 'sharp'))
  if (!hasModules || built?.engineHash !== hash) fail('the build', !hasModules ? 'the packages are not installed' : built ? `made for engine ${built.engineHash}` : 'not made', 'made by setup for this engine', 'the build is not made for this engine yet. Run this line first, then the doctor again: node tools/handoff.mjs setup')

  // the disk
  const mode = bad.length ? null : modeOf(ctx, marks)
  const free = X.freeBytes(rel())
  out.freeBytes = free
  if (mode) {
    out.mode = { small: mode.small, local: mode.local, format: mode.format.id, width: mode.format.width, height: mode.format.height, tier: mode.tier }
    const room = roomPlan(ctx, mode, marks)
    out.diskNeedBytes = room.left + room.spare
    out.diskWholeBytes = room.need
    const text = `${L.gb(free).toFixed(1)} GB free on the drive of the clone`
    const want = `${L.gb(room.left + room.spare).toFixed(1)} GB: the render at its fullest ${L.gb(room.need).toFixed(1)} GB, ${L.gb(room.there).toFixed(1)} GB of it on the drive already, and ${L.gb(room.spare).toFixed(1)} GB to spare`
    if (free >= room.left + room.spare) row('free disk', text, want, true)
    else fail('free disk', text, want, `${text}, and what is still to do of the render needs ${L.gb(room.left + room.spare).toFixed(1)} GB at its fullest. Make room on that drive`)
    out.longRun.push(...A.longRunLines({ freeBytes: free, needBytes: room.left + room.spare }))
    for (const l of out.longRun.filter((l) => l.kind === 'disk')) look.push(l.text)
  }

  // the browser, opened as the render opens it
  if (rows.some((r) => r.pass === false) || !mode) return done('')
  const switches = setChromeSwitches(ctx)
  let seen
  try {
    seen = await readPage(ctx, mode)
  } catch (e) {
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
    after.push(`what the shader compiler of this machine wrote (it stops nothing; the Builder reads it). Each place and each shader in full: ${short(progs.file)} and the folder shaders-doctor beside it`)
    for (const e of progs.different) {
      const each = new Map()
      for (const m of e.messages) each.set(`${m.code} ${m.text}`, (each.get(`${m.code} ${m.text}`) ?? 0) + 1)
      after.push(`  fragment shader "${e.fragment}", vertex shader "${e.vertex}", ${e.programs} ${e.programs === 1 ? 'program' : 'programs'}:`)
      for (const [text, times] of each) after.push(`      ${times} x  ${text}`)
    }
  }
  if (other.length) {
    row('page warnings', `${other.length} different ${other.length === 1 ? 'warning' : 'warnings'}, in full under this table`, 'noted only', null)
    after.push('the warnings the page wrote while it loaded and drew, each once (they stop nothing; the Builder reads them):')
    for (const w of other) after.push(`  ${w.times} x  ${w.text.replace(/\s*\n\s*/g, ' | ')}`)
  }
  // the maths probe of the tree: what this card and its compiler answer where the shading language leaves it open
  const maths = seen.maths
  out.maths = maths
  if (maths?.lines) {
    const S = await import('./handoff-shaders.mjs')
    const isnan = S.mathsAnswer(maths.lines, 'isnan(nan)')
    row('maths probe', `${maths.lines.length} questions answered${isnan === null ? '' : `; isnan of a value that is not a number answers ${isnan} (1.00 is yes)`}`, 'noted only: the answers are for the Builder', null)
    after.push('what this card and its shader compiler answer to the maths probe of the tree (src/core/maths.ts):')
    after.push(`  ${maths.lines.join('; ')}`)
  } else row('maths probe', maths?.problem ?? 'not asked', 'noted only: the answers are for the Builder', null)
  if (seen.drawProblem) fail('one picture', 'not drawn', 'one picture of one sample, drawn and read back', `the page could not draw its first picture: ${seen.drawProblem}`)
  else if (draw && seen.picture) {
    if (seen.picture.problem) fail('one picture', seen.picture.problem, 'a picture that is not flat', `the first picture came back wrong: ${seen.picture.problem}`)
    else row('one picture', `frame 0 of the page's own film track at ${mode.format.width} x ${mode.format.height}, 1 sample, drawn and read back in ${seen.picture.seconds.toFixed(1)} s (${mb(seen.picture.bytes)} as a PNG); the page loaded in ${seen.loadSeconds.toFixed(1)} s`, 'drawn, read back, not flat', true)
  }
  if (seen.lost) fail('graphics context', `lost ${seen.lost} ${seen.lost === 1 ? 'time' : 'times'}`, 'never lost', `the graphics context of the page was lost ${seen.lost} ${seen.lost === 1 ? 'time' : 'times'} while one picture was drawn. The card or its driver gave up`)
  return done(`this machine can draw the film: ${gl?.renderer ?? ''}, Chrome ${seen.browser}, engine ${hash}, ${L.gb(free).toFixed(0)} GB free${look.length ? `. ${look.length} ${look.length === 1 ? 'thing is' : 'things are'} marked LOOK in the report for the Builder` : ''}`)
}

// ---------------------------------------------------------------------------------------------------------------------
// Setup: the packages and the build, with this node alone.

export async function setup(ctx) {
  if (!L.nodeOk(process.version)) return { pass: false, why: `this is Node ${process.version}, and the build needs ${L.NODE_WANTED}. ${L.missingProgram('node')}` }
  X.readTools()
  const npm = X.npmCli()
  if (!npm) return { pass: false, why: `npm was not found beside ${process.execPath}. This Node came without its npm. ${L.missingProgram('node')}` }
  ctx.say(`installing the packages the lock file names (npm ci, with ${short(npm) === npm ? npm : npm})`)
  const cache = X.programsDir() ? ['--cache', path.join(X.programsDir(), 'npm-cache')] : []
  const ci = await runFile(ctx, process.execPath, [npm, 'ci', '--no-audit', '--no-fund', ...cache])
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
  const marks = F.readMarks()
  const bad = F.marksProblems(marks)
  if (bad.length) return { pass: false, why: `the build is made (engine ${hash}), and the film's marks are not whole: ${bad.join('; ')}` }
  ctx.say(`engine mark here            ${hash}`)
  ctx.say(`engine mark of the finals   ${marks.engine}`)
  if (marks.engine !== hash) return { pass: false, why: `the build is made, and its engine is ${hash} where the delivered finals were drawn on ${marks.engine}: ${L.hashCause()}` }
  return { pass: true, why: `the packages are installed and the build is made, engine ${hash}, the mark of the delivered finals` }
}

export { short, mb, round, sum, readOr, loadCfg, lastLines, whyOf }
