// The first doctor of the render PC: what is on the machine before a commit of the render is there.
// Node built ins and the handoff's own readings of the machine: it runs in a checkout that has no node_modules.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import crypto from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { atLeast, drawVerdict, ffmpegVersion, LEAST, NODE_WANTED, nodeOk, versionOf } from './handoff.mjs'
import { freeBytes, readMachine, readTools } from './handoff-machine.mjs'
import { redactRecordText } from './handoff-record-privacy.mjs'

/** What the render gives the installed Chrome: tools/lib/browser.mjs for a local run, and the handoff's word for the card. */
export const RENDER_SWITCHES = ['--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--force-color-profile=srgb', '--hide-scrollbars', '--mute-audio', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--force_high_performance_gpu']
export const OWN_SWITCHES = ['--no-first-run', '--no-default-browser-check']
export const ROOM_LEAST_GIB = 30
export const GL_KEYS = ['vendor', 'renderer', 'version', 'shading', 'maxTexture', 'maxRenderbuffer', 'maxViewport', 'maxSamples', 'maxDrawBuffers', 'max3d', 'floatBuffer', 'floatLinear']

export const PAGE = `<!doctype html>
<meta charset="utf-8">
<title>The first doctor of the render</title>
<body style="margin:0;background:#101418;color:#e8edf2;font:16px system-ui,sans-serif">
<p style="margin:24px">The first doctor of the render reads what this Chrome draws on. It closes this window by itself.</p>
<script>
(async () => {
  let gl
  try {
    const c = document.createElement('canvas').getContext('webgl2')
    if (!c) gl = { none: true }
    else {
      const e = c.getExtension('WEBGL_debug_renderer_info')
      gl = {
        vendor: String(c.getParameter(e ? e.UNMASKED_VENDOR_WEBGL : c.VENDOR)),
        renderer: String(c.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : c.RENDERER)),
        version: String(c.getParameter(c.VERSION)),
        shading: String(c.getParameter(c.SHADING_LANGUAGE_VERSION)),
        maxTexture: c.getParameter(c.MAX_TEXTURE_SIZE),
        maxRenderbuffer: c.getParameter(c.MAX_RENDERBUFFER_SIZE),
        maxViewport: Array.from(c.getParameter(c.MAX_VIEWPORT_DIMS)),
        maxSamples: c.getParameter(c.MAX_SAMPLES),
        maxDrawBuffers: c.getParameter(c.MAX_DRAW_BUFFERS),
        max3d: c.getParameter(c.MAX_3D_TEXTURE_SIZE),
        floatBuffer: !!c.getExtension('EXT_color_buffer_float'),
        floatLinear: !!c.getExtension('OES_texture_float_linear'),
      }
    }
  } catch (err) {
    gl = { error: String((err && err.message) || err) }
  }
  let brands = []
  try {
    brands = (await navigator.userAgentData.getHighEntropyValues(['fullVersionList'])).fullVersionList || []
  } catch (err) {}
  await fetch(location.pathname.replace('/doctor-', '/facts-'), { method: 'POST', body: JSON.stringify({ gl, brands, agent: navigator.userAgent }) })
})()
</script>
`

/**
 * The browser's own name and whole version from what the page sent: its list of brands first, its agent line else.
 * @param {{ brands?: { brand: string, version: string }[], agent?: string }} [said]
 */
export function chromeVersion({ brands = [], agent = '' } = {}) {
  const own = brands.find((b) => /chrome/i.test(b.brand)) ?? brands.find((b) => /chromium/i.test(b.brand))
  if (own?.version) return `${own.brand} ${own.version}`
  const m = /(?:Headless)?Chrome\/([0-9.]+)/.exec(agent)
  return m ? `Chrome ${m[1]}` : ''
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const gib = (bytes) => bytes / 1024 ** 3

/** Where the installed Google Chrome is looked for, in the order the render's own driver looks. */
export function chromePlaces(platform = process.platform, env = process.env, home = os.homedir()) {
  if (platform === 'win32') {
    const tail = ['Google', 'Chrome', 'Application', 'chrome.exe']
    const roots = [env.LOCALAPPDATA, env.PROGRAMFILES ?? env.ProgramFiles, env['PROGRAMFILES(X86)'] ?? env['ProgramFiles(x86)'], env.HOMEDRIVE ? `${env.HOMEDRIVE}\\Program Files` : '', env.HOMEDRIVE ? `${env.HOMEDRIVE}\\Program Files (x86)` : '']
    return [...new Set(roots.filter(Boolean).map((r) => path.win32.join(r, ...tail)))]
  }
  if (platform === 'darwin') return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', path.posix.join(home, 'Applications', 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome')]
  return ['/opt/google/chrome/chrome']
}

/** @param {{ asked?: string, platform?: string, env?: Record<string, string | undefined>, home?: string, exists?: (file: string) => boolean }} [o] */
export function findChrome({ asked = '', platform = process.platform, env = process.env, home = os.homedir(), exists = fs.existsSync } = {}) {
  if (asked) return exists(asked) ? { file: asked, from: 'named on the command line' } : { file: '', from: '', looked: [asked] }
  const looked = chromePlaces(platform, env, home)
  const file = looked.find((f) => exists(f)) ?? ''
  return file ? { file, from: 'where Google Chrome is installed' } : { file: '', from: '', looked }
}

/** The two numbers at the end of a powercfg query: the setting on mains power and on battery, in seconds. */
export function parsePowercfg(text) {
  const hex = String(text ?? '').match(/0x[0-9a-fA-F]{8}\b/g) ?? []
  if (hex.length < 2) return null
  const [ac, dc] = hex.slice(-2).map((h) => parseInt(h, 16))
  return { ac, dc }
}

/** The minutes of `pmset -g`: sleep and displaysleep, 0 for never. */
export function parsePmset(text) {
  const one = (name) => {
    const m = new RegExp(`^\\s*${name}\\s+(\\d+)`, 'm').exec(String(text ?? ''))
    return m ? Number(m[1]) : null
  }
  const sleepMin = one('sleep')
  return sleepMin === null ? null : { sleep: sleepMin, display: one('displaysleep') }
}

const after = (seconds) => (seconds === 0 ? 'never' : seconds % 60 === 0 ? `after ${seconds / 60} minutes` : `after ${seconds} seconds`)

/**
 * One sentence: whether the machine may go to sleep by itself, from what the system said, or why it said nothing.
 * @typedef {{ ac: number, dc: number } | null} Setting
 * @param {{ platform: string, onBattery?: boolean, standby?: Setting, hibernate?: Setting, screen?: Setting, pmset?: { sleep: number, display: number | null } | null, why?: string }} read
 */
export function sleepLine({ platform, onBattery = false, standby = null, hibernate = null, screen = null, pmset = null, why = '' }) {
  const held = 'While the wait of the channel or the render runs, they ask the system to stay awake; nothing else does, and no setting is changed.'
  if (platform === 'win32') {
    if (!standby) return `not read: powercfg gave no answer${why ? ` (${why})` : ''}. ${held}`
    const side = onBattery ? 'dc' : 'ac'
    const power = onBattery ? 'on battery, as it runs now,' : 'on mains power'
    const sleeps = standby[side]
    const hibernates = hibernate ? hibernate[side] : null
    const screenOff = `screen off ${screen ? after(screen[side]) : 'not read'}`
    if (sleeps !== 0) return `yes, this PC may go to sleep by itself: ${power} it sleeps ${after(sleeps)} without input (hibernate ${hibernates === null ? 'not read' : after(hibernates)}, ${screenOff}), as powercfg says. ${held}`
    if (hibernates) return `yes, this PC may go to sleep by itself: ${power} it never sleeps, and it hibernates ${after(hibernates)} without input (${screenOff}), as powercfg says. ${held}`
    return `no, ${power} this PC never goes to sleep by itself (hibernate ${hibernates === null ? 'not read' : 'never'}, ${screenOff}), as powercfg says. ${held}`
  }
  if (platform === 'darwin') {
    if (!pmset) return `not read: pmset gave no answer${why ? ` (${why})` : ''}. ${held}`
    const rest = `screen off ${pmset.display === null ? 'not read' : after(pmset.display * 60)}`
    return `${pmset.sleep !== 0 ? `yes, this Mac may go to sleep by itself, ${after(pmset.sleep * 60)} without input` : 'no, this Mac never goes to sleep by itself'} (${rest}), as pmset says. ${held}`
  }
  return `not read on ${platform}. ${held}`
}

function ask(file, args) {
  const r = spawnSync(file, args, { encoding: 'utf8', windowsHide: true, timeout: 30000 })
  return { ok: !r.error && r.status === 0, out: String(r.stdout ?? ''), why: r.error ? r.error.message : r.status !== 0 ? `code ${r.status}` : '' }
}

export function readSleep({ platform = process.platform, onBattery = false } = {}) {
  if (platform === 'win32') {
    const q = (group, name) => {
      const r = ask('powercfg', ['/query', 'SCHEME_CURRENT', group, name])
      return { value: r.ok ? parsePowercfg(r.out) : null, why: r.why }
    }
    const standby = q('SUB_SLEEP', 'STANDBYIDLE')
    return sleepLine({ platform, onBattery, standby: standby.value, hibernate: q('SUB_SLEEP', 'HIBERNATEIDLE').value, screen: q('SUB_VIDEO', 'VIDEOIDLE').value, why: standby.why })
  }
  if (platform === 'darwin') {
    const r = ask('/usr/bin/pmset', ['-g'])
    return sleepLine({ platform, pmset: r.ok ? parsePmset(r.out) : null, why: r.why })
  }
  return sleepLine({ platform })
}

export const RESTART_KEYS = ['HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired', 'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending']

/**
 * One sentence: whether Windows waits for a restart, which it may then make by itself in the night. `codes` are the
 * exit codes of reg query for RESTART_KEYS: 0 the key is there, 1 it is not.
 * @param {{ platform: string, codes?: (number | null)[] }} read
 */
export function restartLine({ platform, codes = [] }) {
  if (platform !== 'win32') return ''
  if (codes.some((c) => c === 0)) return 'Windows says a restart is waiting (updates were installed). It may restart this PC by itself outside its active hours, and a restart ends the render until someone starts Claude Code again.'
  if (codes.length && codes.every((c) => c === 1)) return 'Windows says no restart is waiting.'
  return 'not read: reg query gave no answer.'
}

export function readRestart({ platform = process.platform } = {}) {
  if (platform !== 'win32') return ''
  return restartLine({ platform, codes: RESTART_KEYS.map((key) => spawnSync('reg', ['query', key], { stdio: 'ignore', windowsHide: true, timeout: 30000 }).status) })
}

async function endChrome(child) {
  const gone = () => child.exitCode !== null || child.signalCode !== null
  const wait = async (ms) => {
    for (let t = 0; t < ms && !gone(); t += 100) await sleep(100)
    return gone()
  }
  if (gone()) return 'it had ended by itself'
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 20000 })
  else child.kill()
  if (await wait(5000)) return 'the doctor ended it, and no other'
  child.kill('SIGKILL')
  return (await wait(5000)) ? 'the doctor ended it, and no other' : `it did not end: process ${child.pid} is the doctor's own Chrome and may be closed`
}

/**
 * Starts the installed Chrome once, with the render's switches, in a profile of its own under the folder, on a page
 * the doctor serves to this machine alone, as the render serves the film. The page says what Chrome draws on. The
 * doctor ends the Chrome it started and no other.
 */
export async function readChrome({ file, folder, more = [], seconds = 60 }) {
  const profile = path.join(folder, 'notes', `doctor-profile-${process.pid}`)
  const switches = [...RENDER_SWITCHES, ...OWN_SWITCHES, ...more]
  const out = { file, switches, version: '', gl: null, problem: '', ended: '', profile }
  const key = crypto.randomBytes(8).toString('hex')
  let said = null
  let asked = false
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === `/doctor-${key}`) {
      asked = true
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      return res.end(PAGE)
    }
    if (req.method === 'POST' && req.url === `/facts-${key}`) {
      let body = ''
      req.setEncoding('utf8')
      req.on('data', (d) => (body.length < 100000 ? (body += d) : null))
      req.on('end', () => {
        try {
          said = JSON.parse(body)
        } catch {}
        res.writeHead(204)
        res.end()
      })
      return
    }
    res.writeHead(404)
    res.end()
  })
  let child
  try {
    await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
    fs.mkdirSync(profile, { recursive: true })
    let failed = ''
    child = spawn(file, [...switches, `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/doctor-${key}`], { stdio: 'ignore' })
    child.on('error', (e) => (failed = e.message))
    const until = Date.now() + seconds * 1000
    while (Date.now() < until && !said && !failed && (asked || child.exitCode === null)) await sleep(200)
    if (said) {
      out.gl = said.gl ?? null
      out.version = chromeVersion(said)
    } else if (failed) out.problem = `Chrome could not be started (${failed})`
    else if (!asked && child.exitCode !== null) out.problem = `Chrome ended at once with code ${child.exitCode}, before it asked for the doctor's page`
    else if (!asked) out.problem = `Chrome did not ask for the doctor's page within ${seconds} s`
    else out.problem = `Chrome opened the doctor's page, and the page did not say what it draws on within ${seconds} s`
  } catch (e) {
    out.problem = `Chrome could not be read (${e.message})`
  } finally {
    server.close()
    server.closeAllConnections?.()
    if (child?.pid) out.ended = await endChrome(child)
    try {
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 })
    } catch (e) {
      out.leftBehind = `${profile} could not be taken away (${e.code ?? e.message}); it is the doctor's own folder`
    }
  }
  return out
}

const isWsl = (release, env) => /microsoft|wsl/i.test(String(release)) || !!env.WSL_DISTRO_NAME || !!env.WSL_INTEROP

/** Every reading of the machine. Each one that cannot be made says why, and none ends the doctor. `reads` are the readers, which a test may replace. */
export async function readAll({ folder, chrome = '', more = [], seconds = 60, platform = process.platform, env = process.env, reads = {} }) {
  const R = { readMachine, readTools, freeBytes, readSleep, readRestart, readChrome, ...reads }
  const found = { time: new Date().toISOString(), folder, platform, wsl: platform === 'linux' && isWsl(os.release(), env) }
  try {
    found.machine = R.readMachine()
  } catch (e) {
    found.machine = null
    found.machineWhy = e.message
  }
  try {
    found.tools = R.readTools()
  } catch (e) {
    found.tools = null
    found.toolsWhy = e.message
  }
  const at = findChrome({ asked: chrome, platform, env })
  found.chrome = at.file ? await R.readChrome({ file: at.file, folder, more, seconds }) : { file: '', switches: [...RENDER_SWITCHES, ...OWN_SWITCHES, ...more], version: '', gl: null, problem: `Google Chrome was not found. Looked at: ${at.looked.join(', ')}`, ended: '' }
  found.chrome.from = at.from
  try {
    found.room = { bytes: R.freeBytes(folder) }
  } catch (e) {
    found.room = { bytes: null, why: e.message }
  }
  try {
    found.sleep = R.readSleep({ platform, onBattery: !!found.machine?.onBattery })
  } catch (e) {
    found.sleep = `not read (${e.message})`
  }
  try {
    found.restart = R.readRestart({ platform })
  } catch (e) {
    found.restart = `not read (${e.message})`
  }
  return found
}

/** How the page's name for what it draws on stands against the cards the system names: the handoff's own verdict. */
export function cardVerdict(found) {
  const gl = found.chrome?.gl
  if (!gl || gl.none || gl.error || found.chrome?.problem) return null
  return drawVerdict({ renderer: gl.renderer, cards: found.machine?.cards ?? [] })
}

/** What is missing for the render, one sentence each. An empty list is a PASS. */
export function judge(found) {
  const bad = []
  if (found.wsl) bad.push('this terminal is a Linux layer inside Windows (WSL), and from there the film would be drawn without the graphics card. The lines must be run in Windows PowerShell')
  else if (found.platform !== 'win32' && found.platform !== 'darwin') bad.push(`this machine runs ${found.platform}; the render is made for Windows and macOS`)
  const c = found.chrome ?? {}
  if (c.problem) bad.push(c.problem)
  else if (!c.gl || c.gl.none) bad.push('Chrome gave the page no WebGL 2 at all, so nothing can be drawn')
  else if (c.gl.error) bad.push(`the page could not ask Chrome what it draws on (${c.gl.error})`)
  else {
    const v = cardVerdict(found)
    if (!v.ok) bad.push(v.why)
    const cv = versionOf(c.version)
    if (cv && !atLeast(cv, LEAST.chrome)) bad.push(`${c.version} is older than Chrome ${LEAST.chrome[0]}, the oldest the render is proven with`)
    if (!c.gl.floatBuffer) bad.push('this Chrome gives no float buffers (EXT_color_buffer_float), which the film draws into')
  }
  const t = found.tools
  if (!t) bad.push(`the programs could not be read (${found.toolsWhy})`)
  else {
    if (!nodeOk(t.node.version)) bad.push(`Node ${t.node.version} does not do: the render needs ${NODE_WANTED}`)
    if (!t.git?.runs) bad.push('git was not found')
    else if (!atLeast(versionOf(t.git.version), LEAST.git)) bad.push(`${t.git.version} is older than git ${LEAST.git.slice(0, 2).join('.')}`)
    if (!t.ffmpeg?.runs) bad.push('FFmpeg was not found, on the path or where its installers put it')
    else {
      const fv = ffmpegVersion(t.ffmpeg.version)
      if (fv && !fv.dated && !atLeast(fv.numbers, LEAST.ffmpeg)) bad.push(`FFmpeg ${fv.text} is older than ${LEAST.ffmpeg[0]}.0`)
      if (!t.ffmpeg.libx264) bad.push('this FFmpeg has no libx264, the encoder of the film')
      if (!t.ffmpeg.aac) bad.push('this FFmpeg has no aac, the encoder of the sound')
    }
    if (!t.ffprobe?.runs) bad.push('ffprobe was not found beside FFmpeg')
  }
  const r = found.room ?? {}
  if (r.bytes === null || r.bytes === undefined) bad.push(`the free room of the folder's drive could not be read (${r.why})`)
  else if (gib(r.bytes) < ROOM_LEAST_GIB) bad.push(`only ${gib(r.bytes).toFixed(1)} GiB are free on the drive of the folder, and the render needs ${ROOM_LEAST_GIB} at the least`)
  return bad
}

/** The report, line by line. Its last line begins PASS or FAIL. No line reads as the head or the end of an entry. */
export function reportLines(found) {
  const m = found.machine
  const t = found.tools
  const c = found.chrome ?? {}
  const g = c.gl && !c.gl.none && !c.gl.error ? c.gl : null
  const yes = (b) => (b ? 'yes' : 'no')
  const lines = [`THE FIRST DOCTOR, ${found.time}. It reads what is on this machine before a commit of the render is there. It changed nothing.`]
  lines.push(m ? `MACHINE: ${m.os}${m.model ? `; ${m.model}` : ''}; ${m.processor.name}, ${m.processor.cores ? `${m.processor.cores} cores, ` : ''}${m.processor.threads} threads; ${gib(m.memoryBytes).toFixed(1)} GiB of memory; ${m.power}` : `MACHINE: not read (${found.machineWhy})`)
  const cards = m?.cards ?? []
  lines.push(`CARDS: ${cards.length ? `${cards.map((k) => `${k.name}${k.driverVersion ? `, driver ${k.driverVersion}${k.driverDate ? ` of ${k.driverDate}` : ''}` : ''}${k.memoryBytes ? `, ${gib(k.memoryBytes).toFixed(1)} GiB` : ''}`).join(' | ')}, as the system names ${cards.length === 1 ? 'it' : 'them'}` : 'the system names none'}`)
  lines.push(`CHROME: ${c.file ? `${c.version || 'version not read'} at ${c.file}` : 'not found'}`)
  lines.push(`GRAPHICS: ${g ? `${g.renderer}, as Chrome names what it draws on when it is started with the render's switches` : `not read: ${c.problem || (c.gl?.none ? 'the page got no WebGL 2' : c.gl?.error) || 'nothing was said'}`}`)
  const v = cardVerdict(found)
  if (v?.ok) lines.push(`HELD AGAINST THE CARDS: ${v.look ?? v.why}.`.replace(/\.\.$/, '.'))
  if (g) lines.push(`WEBGL: ${g.version}; ${g.shading}; largest texture ${g.maxTexture}, largest viewport ${(g.maxViewport ?? []).join(' x ')}, ${g.maxSamples} samples, ${g.maxDrawBuffers} draw buffers, float buffers ${yes(g.floatBuffer)}, float filtering ${yes(g.floatLinear)}`)
  lines.push(`SWITCHES: ${(c.switches ?? []).join(' ')}`)
  if (c.ended) lines.push(`ITS CHROME: the doctor started one Chrome in a profile of its own under the folder; ${c.ended}${c.leftBehind ? `. ${c.leftBehind}` : ''}`)
  lines.push(t ? `NODE: ${t.node.version} at ${t.node.file}` : `NODE: ${process.version} at ${process.execPath}`)
  lines.push(`GIT: ${t?.git?.runs ? `${t.git.version} at ${t.git.file}` : 'not found'}`)
  lines.push(`FFMPEG: ${t?.ffmpeg?.runs ? `${t.ffmpeg.version} at ${t.ffmpeg.file}; libx264 ${yes(t.ffmpeg.libx264)}, aac ${yes(t.ffmpeg.aac)}; ffprobe ${yes(t.ffprobe?.runs)}` : 'not found'}`)
  lines.push(`ROOM: ${found.room?.bytes === null || found.room?.bytes === undefined ? `not read (${found.room?.why})` : `${gib(found.room.bytes).toFixed(1)} GiB free on the drive of ${found.folder}`}`)
  lines.push(`SLEEP: ${found.sleep}`)
  if (found.restart) lines.push(`RESTART: ${found.restart}`)
  const bad = judge(found)
  if (!bad.length) lines.push(`PASS: this machine has what the render needs. Chrome draws on ${g.renderer}.`)
  else lines.push(`FAIL: ${bad.length === 1 ? bad[0] : `${bad.length} things stand in the way. ${bad.map((b, i) => `${i + 1}. ${b}`).join('. ')}`}.`.replace(/\.\.$/, '.'))
  return lines.map((l) => l.replace(/[\r\n]+/g, ' '))
}

export const TAKES = 'It takes --folder <the render folder>, and for its tests --chrome <a Chrome to start>, --chrome-switches "<more switches for it>" and --seconds <how long Chrome may take>.'
const KNOWN = ['folder', 'chrome', 'chrome-switches', 'seconds']

export function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) return { problem: `it does not know the word "${a}"` }
    const key = a.slice(2)
    if (!KNOWN.includes(key)) return { problem: `it does not know the switch ${a}` }
    if (key in out) return { problem: `${a} is given twice` }
    const value = argv[i + 1]
    if (value === undefined || (value.startsWith('--') && key !== 'chrome-switches')) return { problem: `${a} needs a value` }
    out[key] = value
    i++
  }
  if (!out.folder) return { problem: 'the folder is not named' }
  if (out.seconds !== undefined && !(Number(out.seconds) > 0)) return { problem: '--seconds needs a number above 0' }
  return { args: out }
}

/** The whole doctor: reads, judges, writes notes/doctor.txt and notes/doctor.json under the folder. Returns the text for the screen and the exit code: 0 PASS, 1 FAIL, 2 a line it does not know. */
export async function runDoctor(argv, { platform = process.platform, env = process.env, reads = {}, home = os.homedir() } = {}) {
  const { args, problem } = parseArgs(argv)
  if (problem) return { code: 2, text: `FAIL: the first doctor did not run: ${problem}. ${TAKES}\n` }
  const folder = path.resolve(args.folder)
  const notes = path.join(folder, 'notes')
  let lines
  let found = null
  try {
    fs.mkdirSync(notes, { recursive: true })
    found = await readAll({ folder, chrome: args.chrome ? path.resolve(args.chrome) : '', more: String(args['chrome-switches'] ?? '').split(/\s+/).filter(Boolean), seconds: Number(args.seconds ?? 60), platform, env, reads })
    lines = reportLines(found)
  } catch (e) {
    lines = [`THE FIRST DOCTOR, ${new Date().toISOString()}.`, `FAIL: the doctor itself broke: ${String(e?.stack ?? e).split(/\r?\n/).slice(0, 4).join(' | ')}`]
  }
  lines = lines.map((l) => redactRecordText(l, home))
  let unwritten = ''
  try {
    fs.writeFileSync(path.join(notes, 'doctor.txt'), `${lines.join('\n')}\n`)
    if (found) fs.writeFileSync(path.join(notes, 'doctor.json'), `${JSON.stringify(found, (k, v) => (k === 'desktop' ? undefined : typeof v === 'string' ? redactRecordText(v, home) : v), 2)}\n`)
  } catch (e) {
    unwritten = redactRecordText(`NOT WRITTEN: the report could not be written to ${path.join(notes, 'doctor.txt')} (${e.message}).`, home)
  }
  const shown = unwritten ? [...lines.slice(0, -1), unwritten, lines.at(-1)] : lines
  return { code: lines.at(-1).startsWith('PASS:') ? 0 : 1, text: `${shown.join('\n')}\n`, found }
}
