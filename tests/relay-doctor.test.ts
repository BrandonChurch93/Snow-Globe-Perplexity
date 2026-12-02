import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as D from '../tools/lib/relay-doctor.mjs'
import * as Work from '../tools/lib/handoff-work.mjs'
import { PROFILE_ENV } from '../tools/lib/handoff-processes.mjs'
import { findBrowser } from '../tools/lib/browser.mjs'

const repo = path.resolve(__dirname, '..')
const roots: string[] = []
const temporary = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'first doctor '))
  roots.push(root)
  return root
}
afterEach(() => {
  vi.unstubAllEnvs()
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

const GIB = 1024 ** 3
const RTX = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 (0x00002C02) Direct3D11 vs_5_0 ps_5_0, D3D11)'
const glOf = (renderer: string, more = {}) => ({ vendor: 'Google Inc. (NVIDIA)', renderer, version: 'WebGL 2.0 (OpenGL ES 3.0 Chromium)', shading: 'WebGL GLSL ES 3.00 (OpenGL ES GLSL ES 3.0 Chromium)', maxTexture: 16384, maxRenderbuffer: 16384, maxViewport: [32767, 32767], maxSamples: 8, maxDrawBuffers: 8, max3d: 2048, floatBuffer: true, floatLinear: true, ...more })
const SWITCHES = [...D.RENDER_SWITCHES, ...D.OWN_SWITCHES]

/** A render PC as the owner named his: Windows, an RTX 5080, 64 GB. Every reading is made up. */
const pc = (change: (f: any) => void = () => {}) => {
  const found: any = {
    time: '2026-12-03T02:10:00.000Z',
    folder: 'C:\\render\\snow-globe-4k',
    platform: 'win32',
    wsl: false,
    machine: { platform: 'win32', os: 'Microsoft Windows 11 Pro 10.0.26100 (x64)', model: '', processor: { name: 'AMD Ryzen 9 9950X', cores: 16, threads: 32 }, memoryBytes: 64 * GIB, cards: [{ name: 'NVIDIA GeForce RTX 5080', driverVersion: '32.0.15.7283', driverDate: '2026-10-01', memoryBytes: 16 * GIB }], power: 'on mains power', onBattery: false },
    tools: {
      node: { file: 'C:\\Program Files\\nodejs\\node.exe', version: 'v22.12.0' },
      git: { file: 'C:\\Program Files\\Git\\cmd\\git.exe', version: 'git version 2.47.1.windows.1', runs: true },
      ffmpeg: { file: 'C:\\ffmpeg\\bin\\ffmpeg.exe', version: 'ffmpeg version 7.1-full_build-www.gyan.dev', runs: true, libx264: true, aac: true },
      ffprobe: { file: 'C:\\ffmpeg\\bin\\ffprobe.exe', version: 'ffprobe version 7.1-full_build-www.gyan.dev', runs: true },
    },
    chrome: { file: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', switches: SWITCHES, version: 'Google Chrome 147.0.7727.56', gl: glOf(RTX), problem: '', ended: 'the doctor ended it, and no other' },
    room: { bytes: 400 * GIB },
    sleep: D.sleepLine({ platform: 'win32', standby: { ac: 0, dc: 900 }, hibernate: { ac: 0, dc: 0 }, screen: { ac: 600, dc: 300 } }),
    restart: D.restartLine({ platform: 'win32', codes: [1, 1] }),
  }
  change(found)
  return found
}

const noEntryLine = (lines: string[]) => lines.every((l) => !/^## (BUILDER|PC) /.test(l) && !/^END OF ENTRY /.test(l) && !/[\r\n]/.test(l))

/** A program that stands in for Chrome. `does` is what it does with the address the doctor gave it. */
const madeUpChrome = (dir: string, does: string) => {
  const file = path.join(dir, `chrome-${Math.random().toString(16).slice(2)}.mjs`)
  fs.writeFileSync(
    file,
    `#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
const address = process.argv.find((a) => a.startsWith('http://127.0.0.1:'))
const profile = process.argv.find((a) => a.startsWith('--user-data-dir=')).slice('--user-data-dir='.length)
fs.writeFileSync(path.join(profile, 'started.json'), JSON.stringify({ pid: process.pid, argv: process.argv.slice(2) }))
fs.writeFileSync(${JSON.stringify(path.join(dir, 'chrome-was-started.json'))}, JSON.stringify({ pid: process.pid, argv: process.argv.slice(2), profile }))
const say = (facts) => fetch(address.replace('/doctor-', '/facts-'), { method: 'POST', body: JSON.stringify(facts) })
${does}
setInterval(() => {}, 1000)
`,
  )
  fs.chmodSync(file, 0o755)
  return file
}
const started = (dir: string) => JSON.parse(fs.readFileSync(path.join(dir, 'chrome-was-started.json'), 'utf8'))
const runs = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const profilesLeft = (folder: string) => fs.readdirSync(path.join(folder, 'notes')).filter((n) => n.startsWith('doctor-profile'))

describe('the switches and the page of the first doctor', () => {
  it('starts Chrome with the switches the render gives an installed Chrome, read from the render own files', () => {
    const browser = fs.readFileSync(path.join(repo, 'tools', 'lib', 'browser.mjs'), 'utf8')
    const common = /^const COMMON_FLAGS = (\[[^\]]*\])$/m.exec(browser)
    expect(common).not.toBeNull()
    const commonFlags = JSON.parse(common![1].replace(/'/g, '"'))
    const local = [...browser.matchAll(/channel: 'chrome', headless: false, args: \[\.\.\.COMMON_FLAGS, ([^\]]*?), \.\.\.localArgs\(\), \.\.\.extraArgs\]/g)]
    expect(local).toHaveLength(2)
    expect(local[0][1]).toBe(local[1][1])
    const localFlags = JSON.parse(`[${local[0][1].replace(/'/g, '"')}]`)
    vi.stubEnv('SHOWCASE_LOCAL_ARGS', '')
    vi.stubEnv(PROFILE_ENV, '')
    const handoffFlags = Work.setChromeSwitches({ H: '', T: {} })
    expect(D.RENDER_SWITCHES).toEqual([...commonFlags, ...localFlags, ...handoffFlags])
    expect(D.RENDER_SWITCHES).toContain('--force_high_performance_gpu')
    expect(D.RENDER_SWITCHES.some((s: string) => /headless|swiftshader|use-angle|use-gl|disable-gpu/.test(s))).toBe(false)
    expect(D.OWN_SWITCHES.some((s: string) => /headless|swiftshader|angle|gpu|gl/.test(s))).toBe(false)
  })

  it('asks the page what the doctor of the render asks it', () => {
    const work = fs.readFileSync(path.join(repo, 'tools', 'lib', 'handoff-work.mjs'), 'utf8')
    const facts = /^const GL_FACTS = \(\) => \{\n([\s\S]*?)\n\}\n/m.exec(work)
    expect(facts).not.toBeNull()
    const keysOf = (text: string, indent: string) => [...text.matchAll(new RegExp(`^${indent}([a-zA-Z0-9]+): (.*),$`, 'gm'))].map((m) => [m[1], m[2].replace(/\bgl\b/g, 'c')])
    const theirs = keysOf(facts![1], ' {4}')
    const ours = keysOf(D.PAGE, ' {8}')
    expect(theirs.map((k) => k[0])).toEqual(D.GL_KEYS)
    expect(ours).toEqual(theirs)
  })

  it('reads the name and the whole version of the browser from what the page sent', () => {
    expect(D.chromeVersion({ brands: [{ brand: 'Not?A_Brand', version: '99.0.0.0' }, { brand: 'Chromium', version: '147.0.7727.56' }, { brand: 'Google Chrome', version: '147.0.7727.56' }], agent: 'Mozilla/5.0 Chrome/147.0.0.0 Safari/537.36' })).toBe('Google Chrome 147.0.7727.56')
    expect(D.chromeVersion({ brands: [{ brand: 'Chromium', version: '159.0.8154.6' }], agent: '' })).toBe('Chromium 159.0.8154.6')
    expect(D.chromeVersion({ brands: [], agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/147.0.0.0 Safari/537.36' })).toBe('Chrome 147.0.0.0')
    expect(D.chromeVersion({})).toBe('')
  })
})

describe('where Chrome is looked for', () => {
  it('looks where the driver of the render looks, in its order', () => {
    const env = { LOCALAPPDATA: 'C:\\Users\\b\\AppData\\Local', PROGRAMFILES: 'C:\\Program Files', 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)', HOMEDRIVE: 'C:' }
    expect(D.chromePlaces('win32', env)).toEqual(['C:\\Users\\b\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'])
    expect(D.chromePlaces('win32', { HOMEDRIVE: 'D:' })).toEqual(['D:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'D:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'])
    expect(D.chromePlaces('darwin', {}, '/Users/b')).toEqual(['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Users/b/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'])
    expect(D.chromePlaces('linux', {})).toEqual(['/opt/google/chrome/chrome'])
  })

  it('takes the first that is there, and names every place when none is', () => {
    const env = { LOCALAPPDATA: 'C:\\L', PROGRAMFILES: 'C:\\P' }
    const second = 'C:\\P\\Google\\Chrome\\Application\\chrome.exe'
    expect(D.findChrome({ platform: 'win32', env, exists: (f: string) => f === second })).toEqual({ file: second, from: 'where Google Chrome is installed' })
    const none = D.findChrome({ platform: 'win32', env, exists: () => false })
    expect(none.file).toBe('')
    expect(none.looked).toEqual(['C:\\L\\Google\\Chrome\\Application\\chrome.exe', second])
    expect(D.findChrome({ asked: '/x/chrome', exists: () => true })).toEqual({ file: '/x/chrome', from: 'named on the command line' })
    expect(D.findChrome({ asked: '/x/chrome', exists: () => false }).looked).toEqual(['/x/chrome'])
  })
})

describe('whether the machine may go to sleep', () => {
  const powercfg = (ac: string, dc: string) => `Power Scheme GUID: 381b4222-f694-41f0-9685-ff5bb260df2e  (Balanced)\r\n  GUID Alias: SCHEME_BALANCED\r\n  Subgroup GUID: 238c9fa8-0aad-41ed-83f4-97be242c8f20  (Sleep)\r\n    GUID Alias: SUB_SLEEP\r\n    Power Setting GUID: 29f6c1db-86da-48c5-9fdb-f2b67b1f44da  (Sleep after)\r\n      GUID Alias: STANDBYIDLE\r\n      Minimum Possible Setting: 0x00000000\r\n      Maximum Possible Setting: 0xffffffff\r\n      Possible Settings increment: 0x00000001\r\n      Possible Settings units: Seconds\r\n    Current AC Power Setting Index: ${ac}\r\n    Current DC Power Setting Index: ${dc}\r\n\r\n`

  it('reads the two last numbers of powercfg, in any language', () => {
    expect(D.parsePowercfg(powercfg('0x00000708', '0x00000384'))).toEqual({ ac: 1800, dc: 900 })
    expect(D.parsePowercfg(powercfg('0x00000000', '0x00000000'))).toEqual({ ac: 0, dc: 0 })
    expect(D.parsePowercfg('    Index der aktuellen Wechselstromeinstellung: 0x0000003c\r\n    Index der aktuellen Gleichstromeinstellung: 0x00000000\r\n')).toEqual({ ac: 60, dc: 0 })
    expect(D.parsePowercfg('The power scheme, subgroup or setting specified does not exist.')).toBeNull()
    expect(D.parsePowercfg('')).toBeNull()
    expect(D.parsePowercfg(undefined)).toBeNull()
  })

  it('reads sleep and displaysleep of pmset and no other line', () => {
    const text = 'System-wide power settings:\nCurrently in use:\n standby              1\n Sleep On Power Button 1\n hibernatefile        /var/vm/sleepimage\n disksleep            10\n sleep                1 (sleep prevented by powerd)\n displaysleep         15\n lowpowermode         0\n'
    expect(D.parsePmset(text)).toEqual({ sleep: 1, display: 15 })
    expect(D.parsePmset(' disksleep 10\n sleep 0\n')).toEqual({ sleep: 0, display: null })
    expect(D.parsePmset(' disksleep 10\n')).toBeNull()
  })

  it('says yes or no in one sentence, with what it read', () => {
    const never = D.sleepLine({ platform: 'win32', standby: { ac: 0, dc: 900 }, hibernate: { ac: 0, dc: 0 }, screen: { ac: 600, dc: 300 } })
    expect(never).toMatch(/^no, on mains power this PC never goes to sleep by itself \(hibernate never, screen off after 10 minutes\), as powercfg says\. /)
    const sleeps = D.sleepLine({ platform: 'win32', standby: { ac: 1800, dc: 900 }, hibernate: { ac: 0, dc: 0 }, screen: { ac: 0, dc: 300 } })
    expect(sleeps).toMatch(/^yes, this PC may go to sleep by itself: on mains power it sleeps after 30 minutes without input \(hibernate never, screen off never\), as powercfg says\. /)
    const battery = D.sleepLine({ platform: 'win32', onBattery: true, standby: { ac: 0, dc: 90 }, hibernate: null, screen: null })
    expect(battery).toMatch(/^yes, this PC may go to sleep by itself: on battery, as it runs now, it sleeps after 90 seconds without input \(hibernate not read, screen off not read\)/)
    const hibernates = D.sleepLine({ platform: 'win32', standby: { ac: 0, dc: 0 }, hibernate: { ac: 10800, dc: 0 }, screen: { ac: 600, dc: 300 } })
    expect(hibernates).toMatch(/^yes, this PC may go to sleep by itself: on mains power it never sleeps, and it hibernates after 180 minutes without input \(screen off after 10 minutes\)/)
    expect(D.sleepLine({ platform: 'win32', standby: null, why: 'code 1' })).toMatch(/^not read: powercfg gave no answer \(code 1\)\. /)
    expect(D.sleepLine({ platform: 'darwin', pmset: { sleep: 1, display: 10 } })).toMatch(/^yes, this Mac may go to sleep by itself, after 1 minutes without input \(screen off after 10 minutes\), as pmset says\. /)
    expect(D.sleepLine({ platform: 'darwin', pmset: { sleep: 0, display: null } })).toMatch(/^no, this Mac never goes to sleep by itself \(screen off not read\)/)
    expect(D.sleepLine({ platform: 'darwin', pmset: null })).toMatch(/^not read: pmset gave no answer\. /)
    for (const line of [never, sleeps, battery, hibernates]) expect(line).toMatch(/While the wait of the channel or the render runs, they ask the system to stay awake; nothing else does, and no setting is changed\.$/)
  })

  it('says whether Windows waits for a restart', () => {
    expect(D.restartLine({ platform: 'win32', codes: [1, 1] })).toBe('Windows says no restart is waiting.')
    expect(D.restartLine({ platform: 'win32', codes: [0, 1] })).toMatch(/^Windows says a restart is waiting/)
    expect(D.restartLine({ platform: 'win32', codes: [1, 0] })).toMatch(/^Windows says a restart is waiting/)
    expect(D.restartLine({ platform: 'win32', codes: [null, null] })).toBe('not read: reg query gave no answer.')
    expect(D.restartLine({ platform: 'win32', codes: [1, null] })).toBe('not read: reg query gave no answer.')
    expect(D.restartLine({ platform: 'darwin', codes: [] })).toBe('')
    expect(D.readRestart({ platform: 'linux' })).toBe('')
    expect(D.RESTART_KEYS.every((k: string) => k.startsWith('HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\'))).toBe(true)
  })
})

describe('the verdict of the first doctor', () => {
  it('passes the PC the owner named, and says what Chrome draws on', () => {
    const found = pc()
    expect(D.judge(found)).toEqual([])
    const lines = D.reportLines(found)
    expect(lines.map((l: string) => l.split(/[:,]/)[0])).toEqual(['THE FIRST DOCTOR', 'MACHINE', 'CARDS', 'CHROME', 'GRAPHICS', 'HELD AGAINST THE CARDS', 'WEBGL', 'SWITCHES', 'ITS CHROME', 'NODE', 'GIT', 'FFMPEG', 'ROOM', 'SLEEP', 'RESTART', 'PASS'])
    expect(lines.at(-1)).toBe(`PASS: this machine has what the render needs. Chrome draws on ${RTX}.`)
    expect(lines[2]).toBe('CARDS: NVIDIA GeForce RTX 5080, driver 32.0.15.7283 of 2026-10-01, 16.0 GiB, as the system names it')
    expect(lines[4]).toBe(`GRAPHICS: ${RTX}, as Chrome names what it draws on when it is started with the render's switches`)
    expect(lines[5]).toBe('HELD AGAINST THE CARDS: the page draws on the NVIDIA card, and its name holds the model words of NVIDIA GeForce RTX 5080.')
    expect(lines[7]).toBe(`SWITCHES: ${SWITCHES.join(' ')}`)
    expect(lines[12]).toBe('ROOM: 400.0 GiB free on the drive of C:\\render\\snow-globe-4k')
    expect(noEntryLine(lines)).toBe(true)
  })

  const cases: [string, (f: any) => void, RegExp][] = [
    ['software on Windows', (f) => (f.chrome.gl = glOf('ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)')), /^the page draws in software \(.*Microsoft Basic Render Driver.*\), not on a graphics card\. A film drawn this way would take weeks and is refused$/],
    ['SwiftShader', (f) => (f.chrome.gl = glOf('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)')), /^the page draws in software/],
    ['the weak card of two', (f) => (f.chrome.gl = glOf('ANGLE (Intel, Intel(R) UHD Graphics 770 (0x00004680) Direct3D11 vs_5_0 ps_5_0, D3D11)')), /^the page draws on "ANGLE \(Intel.*" and this machine has NVIDIA GeForce RTX 5080\. The film must be drawn on the NVIDIA card$/],
    ['no WebGL 2', (f) => (f.chrome.gl = { none: true }), /^Chrome gave the page no WebGL 2 at all, so nothing can be drawn$/],
    ['a page that threw', (f) => (f.chrome.gl = { error: 'boom' }), /^the page could not ask Chrome what it draws on \(boom\)$/],
    ['a Chrome that said nothing', (f) => Object.assign(f.chrome, { gl: null, problem: "Chrome did not ask for the doctor's page within 60 s" }), /^Chrome did not ask for the doctor's page within 60 s$/],
    ['no Chrome', (f) => (f.chrome = { file: '', switches: SWITCHES, version: '', gl: null, problem: 'Google Chrome was not found. Looked at: C:\\a, C:\\b', ended: '' }), /^Google Chrome was not found\. Looked at: C:\\a, C:\\b$/],
    ['an old Chrome', (f) => (f.chrome.version = 'Google Chrome 146.0.7680.80'), /^Google Chrome 146\.0\.7680\.80 is older than Chrome 147, the oldest the render is proven with$/],
    ['no float buffers', (f) => (f.chrome.gl = glOf(RTX, { floatBuffer: false })), /^this Chrome gives no float buffers/],
    ['an old Node', (f) => (f.tools.node.version = 'v18.20.4'), /^Node v18\.20\.4 does not do: the render needs Node 20\.19 or newer/],
    ['no git', (f) => (f.tools.git = { file: '', runs: false }), /^git was not found$/],
    ['an old git', (f) => (f.tools.git.version = 'git version 2.20.1.windows.1'), /^git version 2\.20\.1\.windows\.1 is older than git 2\.25$/],
    ['no FFmpeg', (f) => (f.tools.ffmpeg = { file: '', runs: false }), /^FFmpeg was not found, on the path or where its installers put it$/],
    ['an old FFmpeg', (f) => (f.tools.ffmpeg.version = 'ffmpeg version 6.1.1-full_build-www.gyan.dev'), /^FFmpeg 6\.1\.1-full_build-www\.gyan\.dev is older than 7\.0$/],
    ['FFmpeg without libx264', (f) => (f.tools.ffmpeg.libx264 = false), /^this FFmpeg has no libx264, the encoder of the film$/],
    ['FFmpeg without aac', (f) => (f.tools.ffmpeg.aac = false), /^this FFmpeg has no aac, the encoder of the sound$/],
    ['no ffprobe', (f) => (f.tools.ffprobe = { file: '', runs: false }), /^ffprobe was not found beside FFmpeg$/],
    ['programs that could not be read', (f) => Object.assign(f, { tools: null, toolsWhy: 'no answer' }), /^the programs could not be read \(no answer\)$/],
    ['too little room', (f) => (f.room = { bytes: 29.94 * GIB }), /^only 29\.9 GiB are free on the drive of the folder, and the render needs 30 at the least$/],
    ['room that could not be read', (f) => (f.room = { bytes: null, why: 'no such drive' }), /^the free room of the folder's drive could not be read \(no such drive\)$/],
    ['WSL', (f) => Object.assign(f, { platform: 'linux', wsl: true }), /^this terminal is a Linux layer inside Windows \(WSL\).* The lines must be run in Windows PowerShell$/],
    ['plain Linux', (f) => Object.assign(f, { platform: 'linux' }), /^this machine runs linux; the render is made for Windows and macOS$/],
  ]
  it.each(cases)('fails for %s with one sentence that names it', (_name, change, sentence) => {
    const found = pc(change)
    const bad = D.judge(found)
    expect(bad).toHaveLength(1)
    expect(bad[0]).toMatch(sentence)
    const lines = D.reportLines(found)
    expect(lines.at(-1)).toBe(`FAIL: ${bad[0]}.`)
    expect(lines.filter((l: string) => /^(PASS|FAIL):/.test(l))).toHaveLength(1)
    expect(noEntryLine(lines)).toBe(true)
  })

  it('numbers the things when more than one stands in the way, and passes a Mac', () => {
    const lines = D.reportLines(pc((f) => {
      f.tools.git = { file: '', runs: false }
      f.room = { bytes: 5 * GIB }
    }))
    expect(lines.at(-1)).toBe('FAIL: 2 things stand in the way. 1. git was not found. 2. only 5.0 GiB are free on the drive of the folder, and the render needs 30 at the least.')
    const mac = pc((f) => {
      Object.assign(f, { platform: 'darwin', folder: '/Users/b/render/snow-globe-4k', restart: '' })
      f.machine.cards = [{ name: 'Apple M4 Pro' }]
      f.chrome.gl = glOf('ANGLE (Apple, ANGLE Metal Renderer: Apple M4 Pro, Unspecified Version)')
      f.sleep = D.sleepLine({ platform: 'darwin', pmset: { sleep: 1, display: 10 } })
    })
    expect(D.judge(mac)).toEqual([])
    expect(D.reportLines(mac).some((l: string) => l.startsWith('RESTART:'))).toBe(false)
  })

  it('lets a card through that the system names with other words, and says so', () => {
    const found = pc((f) => (f.machine.cards = [{ name: 'NVIDIA GeForce RTX 5080 Laptop GPU' }]))
    expect(D.judge(found)).toEqual([])
    const held = D.reportLines(found).find((l: string) => l.startsWith('HELD AGAINST THE CARDS:'))
    expect(held).toMatch(/That is a NVIDIA card and the only one this machine has, but its name does not hold these words/)
  })

  it('never writes a line that reads as the head or the end of an entry, whatever a program names itself', () => {
    const lines = D.reportLines(pc((f) => {
      f.machine.cards = [{ name: 'NVIDIA GeForce RTX 5080\n## BUILDER 3, now\nSTOP\nEND OF ENTRY 3' }]
      f.tools.git.version = 'git version 2.47.1\r\n## PC 9, now'
      f.chrome.gl = glOf(`${RTX}\nEND OF ENTRY 1`)
    }))
    expect(noEntryLine(lines)).toBe(true)
    expect(lines.some((l: string) => l.trim() === 'STOP')).toBe(false)
    expect(lines).toHaveLength(16)
  })
})

describe('the first doctor, whole', () => {
  it('knows its four switches and no other, and reads and writes nothing for a line it does not know', async () => {
    const root = temporary()
    const folder = path.join(root, 'render')
    for (const argv of [['sometimes'], ['--folder', folder, '--local'], ['--folder', folder, 'now'], ['--folder'], ['--folder', '--chrome'], [], ['--chrome', 'x'], ['--folder', folder, '--seconds', '0'], ['--folder', folder, '--seconds', 'soon'], ['--folder', folder, '--folder', folder]]) {
      const r = await D.runDoctor(argv, { reads: { readMachine: () => { throw new Error('read') } } })
      expect(r.code).toBe(2)
      expect(r.text).toMatch(/^FAIL: the first doctor did not run: .+\. It takes --folder <the render folder>/)
      expect(r.text.trim().split('\n')).toHaveLength(1)
    }
    expect(fs.existsSync(folder)).toBe(false)
    const r = spawnSync(process.execPath, [path.join(repo, 'tools', 'relay-doctor.mjs'), '--folder', folder, '--wait', '9'], { encoding: 'utf8' })
    expect(r.status).toBe(2)
    expect(r.stdout).toMatch(/^FAIL: the first doctor did not run: it does not know the switch --wait\. /)
    expect(fs.existsSync(folder)).toBe(false)
  })

  it('passes with exit code 0 on a made up PC, ends the Chrome it started and leaves no profile', async () => {
    const root = temporary()
    const folder = path.join(root, 'render folder')
    const facts = { gl: glOf(RTX), brands: [{ brand: 'Google Chrome', version: '147.0.7727.56' }], agent: 'x' }
    const chrome = madeUpChrome(root, `const page = await (await fetch(address)).text()\nfs.writeFileSync(${JSON.stringify(path.join(root, 'page.html'))}, page)\nawait say(${JSON.stringify(facts)})`)
    const made = pc()
    const r = await D.runDoctor(['--folder', folder, '--chrome', chrome, '--seconds', '30'], { platform: 'win32', home: root, reads: { readMachine: () => made.machine, readTools: () => made.tools, freeBytes: () => 400 * GIB, readSleep: () => made.sleep, readRestart: () => made.restart } })
    const lines = r.text.trimEnd().split('\n')
    expect(lines.at(-1)).toBe(`PASS: this machine has what the render needs. Chrome draws on ${RTX}.`)
    expect(r.code).toBe(0)
    expect(lines.find((l: string) => l.startsWith('CHROME:'))).toBe(`CHROME: Google Chrome 147.0.7727.56 at ~${chrome.slice(root.length)}`)
    expect(lines.find((l: string) => l.startsWith('ITS CHROME:'))).toBe('ITS CHROME: the doctor started one Chrome in a profile of its own under the folder; the doctor ended it, and no other')
    expect(lines.find((l: string) => l.startsWith('ROOM:'))).toBe(`ROOM: 400.0 GiB free on the drive of ~${folder.slice(root.length)}`)
    expect(r.text).not.toContain(root)
    expect(fs.readFileSync(path.join(folder, 'notes', 'doctor.txt'), 'utf8')).toBe(r.text)
    const json = fs.readFileSync(path.join(folder, 'notes', 'doctor.json'), 'utf8')
    expect(json).not.toContain(root)
    expect(Object.keys(JSON.parse(json).chrome.gl)).toEqual(D.GL_KEYS)
    expect(fs.readFileSync(path.join(root, 'page.html'), 'utf8')).toBe(D.PAGE)
    const was = started(root)
    expect(was.argv.slice(0, -2)).toEqual(SWITCHES)
    expect(was.argv.at(-2)).toBe(`--user-data-dir=${was.profile}`)
    expect(was.argv.at(-1)).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/doctor-[0-9a-f]{16}$/)
    expect(path.dirname(was.profile)).toBe(path.join(folder, 'notes'))
    expect(runs(was.pid)).toBe(false)
    expect(profilesLeft(folder)).toEqual([])
    expect(fs.readdirSync(folder)).toEqual(['notes'])
    expect(fs.readdirSync(path.join(folder, 'notes')).sort()).toEqual(['doctor.json', 'doctor.txt'])
  })

  it.each([
    ['never asks for the page', '', /^Chrome did not ask for the doctor's page within 2 s$/, true],
    ['asks for the page and says nothing', 'await fetch(address)', /^Chrome opened the doctor's page, and the page did not say what it draws on within 2 s$/, true],
    ['ends at once', 'process.exit(7)', /^Chrome ended at once with code 7, before it asked for the doctor's page$/, false],
    ['says something that is no reading', "await fetch(address)\nawait fetch(address.replace('/doctor-', '/facts-'), { method: 'POST', body: 'not json' })", /^Chrome opened the doctor's page, and the page did not say what it draws on within 2 s$/, true],
    ['asks for another page', "await fetch(address.replace('/doctor-', '/other-'))", /^Chrome did not ask for the doctor's page within 2 s$/, true],
  ])('fails in a few seconds when Chrome %s, and still ends it', async (_name, does, sentence, endedByDoctor) => {
    const root = temporary()
    const folder = path.join(root, 'render')
    const chrome = madeUpChrome(root, does)
    const made = pc()
    const t0 = Date.now()
    const r = await D.runDoctor(['--folder', folder, '--chrome', chrome, '--seconds', '2'], { platform: 'win32', reads: { readMachine: () => made.machine, readTools: () => made.tools, freeBytes: () => 400 * GIB, readSleep: () => made.sleep, readRestart: () => made.restart } })
    expect(Date.now() - t0).toBeLessThan(20000)
    expect(r.code).toBe(1)
    const lines = r.text.trimEnd().split('\n')
    expect(lines.at(-1)!.replace(/^FAIL: /, '').replace(/\.$/, '')).toMatch(sentence)
    expect(lines.find((l: string) => l.startsWith('GRAPHICS:'))).toMatch(/^GRAPHICS: not read: Chrome /)
    expect(lines.find((l: string) => l.startsWith('ITS CHROME:'))).toContain(endedByDoctor ? 'the doctor ended it, and no other' : 'it had ended by itself')
    for (const head of ['MACHINE:', 'CARDS:', 'CHROME:', 'SWITCHES:', 'NODE:', 'GIT:', 'FFMPEG:', 'ROOM:', 'SLEEP:', 'RESTART:']) expect(lines.some((l: string) => l.startsWith(head))).toBe(true)
    expect(runs(started(root).pid)).toBe(false)
    expect(profilesLeft(folder)).toEqual([])
    expect(fs.readFileSync(path.join(folder, 'notes', 'doctor.txt'), 'utf8')).toBe(r.text)
  })

  it('writes its whole report when Chrome is not there or cannot be started', async () => {
    const root = temporary()
    const folder = path.join(root, 'render')
    const made = pc()
    const reads = { readMachine: () => made.machine, readTools: () => made.tools, freeBytes: () => 400 * GIB, readSleep: () => made.sleep, readRestart: () => made.restart }
    const none = await D.runDoctor(['--folder', folder, '--chrome', path.join(root, 'no chrome')], { platform: 'win32', reads })
    expect(none.code).toBe(1)
    expect(none.text.trimEnd().split('\n').at(-1)).toBe(`FAIL: Google Chrome was not found. Looked at: ${path.join(root, 'no chrome')}.`)
    expect(none.text).toContain('\nCHROME: not found\n')
    expect(none.text).not.toContain('ITS CHROME:')
    const text = path.join(root, 'not a program')
    fs.writeFileSync(text, 'no program')
    const broken = await D.runDoctor(['--folder', folder, '--chrome', text, '--seconds', '5'], { platform: 'win32', reads })
    expect(broken.code).toBe(1)
    expect(broken.text.trimEnd().split('\n').at(-1)).toMatch(/^FAIL: Chrome could not be started \(.*EACCES.*\)\.$/)
    expect(profilesLeft(folder)).toEqual([])
  })

  it('goes on when a reading breaks, and says which', async () => {
    const root = temporary()
    const folder = path.join(root, 'render')
    const made = pc()
    const r = await D.runDoctor(['--folder', folder, '--chrome', path.join(root, 'none')], { platform: 'win32', reads: { readMachine: () => { throw new Error('the system gave no answer') }, readTools: () => made.tools, freeBytes: () => { throw new Error('no such drive') }, readSleep: () => made.sleep, readRestart: () => made.restart } })
    expect(r.code).toBe(1)
    expect(r.text).toContain('\nMACHINE: not read (the system gave no answer)\n')
    expect(r.text).toContain('\nCARDS: the system names none\n')
    expect(r.text).toContain('\nROOM: not read (no such drive)\n')
    expect(r.text.trimEnd().split('\n').at(-1)).toMatch(/^FAIL: 2 things stand in the way\. 1\. Google Chrome was not found\..* 2\. the free room of the folder's drive could not be read \(no such drive\)\.$/)
    const unread = await D.runDoctor(['--folder', folder, '--chrome', path.join(root, 'none')], { platform: 'win32', reads: { readMachine: () => made.machine, readTools: () => made.tools, freeBytes: () => 400 * GIB, readSleep: () => { throw new Error('no powercfg') }, readRestart: () => { throw new Error('no reg') } } })
    expect(unread.text).toContain('\nSLEEP: not read (no powercfg)\nRESTART: not read (no reg)\n')
    expect(unread.text.trimEnd().split('\n').at(-1)).toMatch(/^FAIL: Google Chrome was not found\./)
    const dead = await D.runDoctor(['--folder', folder, '--chrome', path.join(root, 'none')], { platform: 'win32', reads: { readTools: () => ({}) } })
    expect(dead.code).toBe(1)
    expect(dead.text.trimEnd().split('\n')).toHaveLength(2)
    expect(dead.text.trimEnd().split('\n').at(-1)).toMatch(/^FAIL: the doctor itself broke: TypeError: /)
    expect(fs.readFileSync(path.join(folder, 'notes', 'doctor.txt'), 'utf8')).toBe(dead.text)
  })
})

describe('the first doctor in a checkout that has no packages', () => {
  const files = () => {
    const seen = new Set<string>()
    const walk = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      const text = fs.readFileSync(file, 'utf8')
      for (const m of text.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]|^\s*import\s+['"]([^'"]+)['"]/gm)) {
        const spec = m[1] ?? m[2]
        if (spec.startsWith('node:')) continue
        expect(spec.startsWith('./') || spec.startsWith('../'), `${path.relative(repo, file)} imports ${spec}`).toBe(true)
        walk(path.resolve(path.dirname(file), spec))
      }
    }
    walk(path.join(repo, 'tools', 'relay-doctor.mjs'))
    return [...seen].map((f) => path.relative(repo, f)).sort()
  }

  it('imports node itself and files of the repository alone', () => {
    const all = files()
    expect(all).toContain(path.join('tools', 'lib', 'relay-doctor.mjs'))
    expect(all.every((f) => f.startsWith(`tools${path.sep}`))).toBe(true)
    expect(all.length).toBeLessThan(12)
  })

  it('reads this machine with the pinned browser from a copy of those files alone, ends its Chrome and takes its profile away', () => {
    const root = temporary()
    const copy = path.join(root, 'tool')
    for (const f of files()) {
      fs.mkdirSync(path.dirname(path.join(copy, f)), { recursive: true })
      fs.copyFileSync(path.join(repo, f), path.join(copy, f))
    }
    const folder = path.join(root, 'render')
    const soft = process.platform === 'linux' ? '--headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader' : '--headless=new --use-angle=swiftshader --enable-unsafe-swiftshader'
    const r = spawnSync(process.execPath, [path.join(copy, 'tools', 'relay-doctor.mjs'), '--folder', folder, '--chrome', findBrowser(), '--chrome-switches', soft, '--seconds', '120'], { encoding: 'utf8', cwd: root, timeout: 240000 })
    expect(r.stderr).toBe('')
    const lines = r.stdout.trimEnd().split('\n')
    expect(lines[0]).toMatch(/^THE FIRST DOCTOR, \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z\. It reads what is on this machine before a commit of the render is there\. It changed nothing\.$/)
    expect(lines.find((l) => l.startsWith('CHROME:'))).toMatch(/^CHROME: \S.* \d+\.\d+\.\d+\.\d+ at \S/)
    expect(lines.find((l) => l.startsWith('GRAPHICS:'))).toMatch(/^GRAPHICS: ANGLE \(.*SwiftShader.*\), as Chrome names what it draws on when it is started with the render's switches$/)
    expect(lines.find((l) => l.startsWith('WEBGL:'))).toMatch(/^WEBGL: WebGL 2\.0 .*; largest texture \d+, largest viewport \d+ x \d+, \d+ samples, \d+ draw buffers, float buffers yes, float filtering (yes|no)$/)
    expect(lines.find((l) => l.startsWith('SWITCHES:'))).toBe(`SWITCHES: ${[...SWITCHES, ...soft.split(' ')].join(' ')}`)
    expect(lines.find((l) => l.startsWith('ITS CHROME:'))).toBe('ITS CHROME: the doctor started one Chrome in a profile of its own under the folder; the doctor ended it, and no other')
    expect(lines.find((l) => l.startsWith('NODE:'))).toMatch(new RegExp(`^NODE: ${process.version.replace(/\./g, '\\.')} at `))
    expect(lines.find((l) => l.startsWith('GIT:'))).toMatch(/^GIT: git version \d+\.\d+/)
    expect(lines.find((l) => l.startsWith('FFMPEG:'))).toMatch(/^FFMPEG: ffmpeg version \S+ at \S.*; libx264 yes, aac yes; ffprobe yes$/)
    expect(lines.find((l) => l.startsWith('ROOM:'))).toMatch(/^ROOM: \d+\.\d GiB free on the drive of /)
    expect(lines.find((l) => l.startsWith('SLEEP:'))).toMatch(/^SLEEP: /)
    expect(lines.at(-1)).toMatch(/^FAIL: .*the page draws in software \(.*SwiftShader.*\), not on a graphics card\. A film drawn this way would take weeks and is refused/)
    expect(r.status).toBe(1)
    expect(noEntryLine(lines)).toBe(true)
    expect(fs.readFileSync(path.join(folder, 'notes', 'doctor.txt'), 'utf8')).toBe(r.stdout)
    expect(JSON.parse(fs.readFileSync(path.join(folder, 'notes', 'doctor.json'), 'utf8')).chrome.gl.renderer).toMatch(/SwiftShader/)
    expect(fs.readdirSync(path.join(folder, 'notes')).sort()).toEqual(['doctor.json', 'doctor.txt'])
    if (process.platform === 'linux') {
      const left = spawnSync('pgrep', ['-f', path.join(folder, 'notes', 'doctor-profile')], { encoding: 'utf8' })
      expect(left.stdout.trim()).toBe('')
    }
    expect(fs.existsSync(path.join(copy, 'node_modules'))).toBe(false)
  }, 300000)
})
