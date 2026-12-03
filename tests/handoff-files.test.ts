import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter, once } from 'node:events'
import { spawn } from 'node:child_process'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as X from '../tools/lib/handoff-machine.mjs'
import * as Work from '../tools/lib/handoff-work.mjs'
import { pathToFileURL } from 'node:url'
import { CARD_ENV, PROFILE_ENV, browserTemp, launchHandoffBrowser, profileRoot, rememberBrowser, stopVerifiedProcess } from '../tools/lib/handoff-processes.mjs'
import { findBrowser } from '../tools/lib/browser.mjs'
import { redactRecordText } from '../tools/lib/handoff-record-privacy.mjs'
import { readChrome } from '../tools/lib/relay-doctor.mjs'

const roots: string[] = []
const temporary = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff files '))
  roots.push(root)
  return root
}
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})
const chrome = (() => {
  try {
    return findBrowser()
  } catch {
    return ''
  }
})()

describe("Chrome's own temporary files", () => {
  it('lie in the clone beside the folder of the handoff, and a clone too deep for the socket of Chrome is refused where Chrome lays one', () => {
    expect(browserTemp(path.join('r', 'film', 'out', 'work', 'handoff'))).toBe(path.join('r', 'film', 'out', 'work', 't'))
    const at = (n: number) => path.join(path.sep + 'a'.repeat(n), 'out', 'work', 'handoff')
    const temp = (n: number) => path.join(path.sep + 'a'.repeat(n), 'out', 'work', 't')
    expect(temp(50)).toHaveLength(62)
    expect(browserTemp(at(50), 'linux')).toBe(temp(50))
    expect(() => browserTemp(at(51), 'linux')).toThrow(`this folder lies too deep for Chrome's own temporary files: ${temp(51)} has 63 bytes and Chrome can take 62 on this system`)
    expect(browserTemp(at(46), 'darwin')).toBe(temp(46))
    expect(() => browserTemp(at(47), 'darwin')).toThrow('has 59 bytes and Chrome can take 58 on this system')
    expect(browserTemp(at(200), 'win32')).toBe(temp(200))
  })

  it('are given to every Chrome the handoff starts, in place of the temp folder of the user and with the rest of its environment as it was', async () => {
    vi.stubEnv(CARD_ENV, '')
    const work = path.join(fs.realpathSync(temporary()), 'out', 'work', 'handoff')
    const own = browserTemp(work)
    const names = ['TMPDIR', 'TMP', 'TEMP']
    const before = names.map((n) => process.env[n])
    const seen: any[] = []
    const chromium = {
      launch: async (o: any) => {
        seen.push({ env: o.env, args: o.args, playwright: os.tmpdir() })
        throw new Error('no browser in this test')
      },
    }
    await expect(launchHandoffBrowser(chromium, { args: ['--one'], env: { KEPT: 'yes', TEMP: 'elsewhere' } }, profileRoot(work), work)).rejects.toThrow('no browser in this test')
    await expect(launchHandoffBrowser(chromium, { args: ['--two'] }, profileRoot(work), work)).rejects.toThrow('no browser in this test')
    expect(seen[0].env).toEqual({ KEPT: 'yes', TMPDIR: own, TMP: own, TEMP: own })
    expect(seen[1].args).toEqual(['--two'])
    expect(seen[1].env).toMatchObject({ TMPDIR: own, TMP: own, TEMP: own })
    const rest = (env: any) => Object.fromEntries(Object.entries(env).filter(([k]) => !names.includes(k.toUpperCase())))
    expect(rest(seen[1].env)).toEqual(rest(process.env))
    for (const s of seen) expect(path.resolve(s.playwright)).toBe(path.resolve(profileRoot(work)))
    expect(fs.statSync(own).isDirectory()).toBe(true)
    expect(names.map((n) => process.env[n])).toEqual(before)
  })

  it.skipIf(!chrome)('leave an empty temp folder of the user empty when a Chrome is started and closed the way doctor, test and render start it', async () => {
    const empty = path.join(temporary(), 'temp')
    fs.mkdirSync(empty)
    const work = path.resolve('out', 'work', 'handoff')
    const script = `import fs from 'node:fs'
import { launch } from ${JSON.stringify(pathToFileURL(path.resolve('tools', 'lib', 'browser.mjs')).href)}
const browser = await launch()
const page = await browser.newPage()
await page.setContent('<canvas></canvas>')
console.log('drew ' + await page.evaluate(() => typeof document.querySelector('canvas').getContext('webgl2')))
console.log('while it is open ' + JSON.stringify(fs.readdirSync(${JSON.stringify(empty)})))
await browser.close()`
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, [PROFILE_ENV]: profileRoot(work), [CARD_ENV]: '', TMPDIR: empty, TMP: empty, TEMP: empty }, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    const [code] = await once(child, 'exit')
    expect(out).toContain('drew object')
    expect(out).toContain('while it is open []')
    expect(code).toBe(0)
    expect(fs.readdirSync(empty)).toEqual([])
    expect(fs.statSync(browserTemp(work)).isDirectory()).toBe(true)
  }, 120000)
})

// A folder of Chrome with every file of the browser's own and without the names in `leave`: hard links where the
// drive allows them, copies where it does not.
function coldChrome(from: string, to: string, leave: string[] = []) {
  fs.mkdirSync(to, { recursive: true })
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (leave.includes(e.name)) continue
    const a = path.join(from, e.name)
    const b = path.join(to, e.name)
    if (e.isDirectory()) coldChrome(a, b)
    else if (e.isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(a), b)
    else {
      try {
        fs.linkSync(a, b)
      } catch {
        fs.copyFileSync(a, b)
      }
    }
  }
}

describe("Node's cache of compiled code", () => {
  const major = Number(process.versions.node.split('.')[0])
  const machine = pathToFileURL(path.resolve('tools', 'lib', 'handoff-machine.mjs')).href
  // what a child of this process finds in an empty temp folder after it asked npm for its version, as doctor and setup do
  const after = async (first: string) => {
    const temp = path.join(temporary(), 'temp')
    fs.mkdirSync(temp)
    const script = `const X = await import(${JSON.stringify(machine)})\n${first}\nconsole.log('npm ' + X.readTools().npm.version)`
    const env: Record<string, string | undefined> = { ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp }
    delete env.NODE_DISABLE_COMPILE_CACHE
    delete env.NODE_COMPILE_CACHE
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    const [code] = await once(child, 'exit')
    return { code, out, names: fs.readdirSync(temp) }
  }

  it('is turned off for every node process the tool starts, before the tool starts one', () => {
    const env: Record<string, string> = {}
    expect(X.keepNoCompileCache(env)).toBe('NODE_DISABLE_COMPILE_CACHE')
    expect(env).toEqual({ NODE_DISABLE_COMPILE_CACHE: '1' })
    // the switch is added and replaces nothing: what the environment held it holds still
    const held = { Path: 'C:\\a;C:\\b', TEMP: 'C:\\t', NODE_OPTIONS: '--import=x', HANDOFF_TEST: 'small' }
    const mine: Record<string, string> = { ...held }
    X.keepNoCompileCache(mine)
    expect(mine).toEqual({ ...held, NODE_DISABLE_COMPILE_CACHE: '1' })
    const tool = fs.readFileSync(path.resolve('tools', 'handoff.mjs'), 'utf8')
    expect(tool).toContain("import './lib/handoff-win-fs.mjs'\n\n// npm, tsc and vite, started from here, lay no cache of compiled code into the temp folder of the user\nX.keepNoCompileCache()\n")
    expect(tool.indexOf('X.keepNoCompileCache()')).toBeLessThan(tool.indexOf('spawn('))
    // the tools start their children with the environment of the tool, or with one made from it
    const work = fs.readFileSync(path.resolve('tools', 'lib', 'handoff-work.mjs'), 'utf8')
    expect(work).toContain("child = spawn(file, args, { cwd: rel(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, env: env ?? process.env, detached: !WIN })")
  })

  it('reaches a child of the tool with the rest of its environment as it was', async () => {
    // a process that turns the cache off as the tool does and then starts a child as the tool starts one
    const script = `const X = await import(${JSON.stringify(machine)})
const { spawnSync } = await import('node:child_process')
const before = { ...process.env }
X.keepNoCompileCache()
const r = spawnSync(process.execPath, ['-e', 'console.log(JSON.stringify(process.env))'], { encoding: 'utf8', env: process.env })
console.log(JSON.stringify({ before, child: JSON.parse(r.stdout) }))`
    const env: Record<string, string | undefined> = { ...process.env, HANDOFF_MARK_OF_THE_TEST: 'kept as it was' }
    delete env.NODE_DISABLE_COMPILE_CACHE
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    const [code] = await once(child, 'exit')
    expect(code).toBe(0)
    const { before, child: got } = JSON.parse(out.trim().split('\n').at(-1) as string)
    expect(before.NODE_DISABLE_COMPILE_CACHE).toBeUndefined()
    expect(got.NODE_DISABLE_COMPILE_CACHE).toBe('1')
    expect(got.HANDOFF_MARK_OF_THE_TEST).toBe('kept as it was')
    // every name the tool's own environment held, the child holds with the same value, and one name more
    for (const [name, value] of Object.entries(before)) expect(got[name], name).toBe(value)
    expect(Object.keys(got).filter((k) => !(k in before))).toEqual(['NODE_DISABLE_COMPILE_CACHE'])
  })

  it.skipIf(major < 22)('lays nothing into the temp folder when npm is asked for its version, where the Node at hand keeps such a cache', async () => {
    const off = await after('X.keepNoCompileCache()')
    expect(off.out).toMatch(/^npm \d+\.\d+\.\d+/m)
    expect(off.code).toBe(0)
    expect(off.names).toEqual([])
    // without the switch npm lays its cache there: so this test can fail
    const on = await after('')
    expect(on.out).toMatch(/^npm \d+\.\d+\.\d+/m)
    expect(on.names).toEqual(['node-compile-cache'])
  }, 120000)
})

describe('the child that keeps the machine awake', () => {
  // what stands in for the PowerShell child: it answers awake, and it ends when it is told to
  const child = () => {
    const c: any = new EventEmitter()
    c.stdout = new EventEmitter()
    c.pid = 4242
    c.exitCode = null
    c.kill = () => {
      c.killed = true
      setImmediate(() => c.emit('exit', null, 'SIGTERM'))
    }
    return c
  }

  it('has its temp folder in the clone where the render names one, made new before it starts and gone when it has ended', async () => {
    const temp = path.join(temporary(), 'out', 'work', 't', 'awake')
    fs.mkdirSync(path.join(temp, 'left by a run that was ended'), { recursive: true })
    const c = child()
    const calls: any[] = []
    const start: any = (file: string, args: string[], options: any) => {
      calls.push({ file, args, options, there: fs.readdirSync(options.env.TEMP) })
      // what .NET lays when the child compiles its two lines
      fs.mkdirSync(path.join(options.env.TEMP, 'gj5itn5h'))
      setImmediate(() => c.stdout.emit('data', Buffer.from('awake\r\n')))
      return c
    }
    const awake = await X.keepAwake(1234, { temp, platform: 'win32', start })
    expect(awake.how).toBe('a PowerShell child holds SetThreadExecutionState (system and display required)')
    expect(awake.pid).toBe(4242)
    expect(calls).toHaveLength(1)
    expect(calls[0].file.toLowerCase().endsWith('powershell.exe')).toBe(true)
    expect(calls[0].args.slice(0, 5)).toEqual(['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand'])
    expect(Buffer.from(calls[0].args[5], 'base64').toString('utf16le')).toContain('Get-Process -Id 1234 ')
    expect(calls[0].there).toEqual([])
    expect(calls[0].options.env.TEMP).toBe(temp)
    expect(calls[0].options.env.TMP).toBe(temp)
    const rest = (env: any) => Object.fromEntries(Object.entries(env).filter(([k]) => !['TEMP', 'TMP'].includes(k)))
    expect(rest(calls[0].options.env)).toEqual(rest(process.env))
    expect(fs.readdirSync(temp)).toEqual(['gj5itn5h'])
    awake.stop()
    expect(c.killed).toBe(true)
    expect(fs.existsSync(temp)).toBe(false)
    expect(fs.existsSync(path.dirname(temp))).toBe(true)
    // a child that ends by itself takes the folder with it as well
    const d = child()
    const again = await X.keepAwake(1234, { temp, platform: 'win32', start: ((_f: string, _a: string[], o: any) => (fs.mkdirSync(path.join(o.env.TEMP, 'kk2irvf3')), setImmediate(() => d.stdout.emit('data', 'awake')), d)) as any })
    expect(again.pid).toBe(4242)
    expect(fs.readdirSync(temp)).toEqual(['kk2irvf3'])
    d.emit('exit', 0, null)
    expect(fs.existsSync(temp)).toBe(false)
  })

  it('has the temp folder of the user where none is named, as the wait of the channel has it, and the render names one', async () => {
    const c = child()
    const calls: any[] = []
    const start: any = (_file: string, _args: string[], options: any) => {
      calls.push(options)
      setImmediate(() => c.stdout.emit('data', 'awake'))
      return c
    }
    const awake = await X.keepAwake(1234, { platform: 'win32', start })
    expect(calls[0]).toEqual({ stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    awake.stop()
    expect(c.killed).toBe(true)
    const render = fs.readFileSync(path.resolve('tools', 'lib', 'handoff-render.mjs'), 'utf8')
    expect(render).toContain("const awake = await X.keepAwake(process.pid, { temp: path.join(browserTemp(ctx.H, 'win32'), 'awake') })")
    expect(render.match(/X\.keepAwake\(/g)).toHaveLength(1)
    expect(fs.readFileSync(path.resolve('tools', 'relay.mjs'), 'utf8')).toContain('const awake = await keepAwake(process.pid)')
    expect(browserTemp(path.join('r', 'film', 'out', 'work', 'handoff'), 'win32')).toBe(path.join('r', 'film', 'out', 'work', 't'))
    // nothing keeps a system awake that the tool knows no way for, and no child is started there
    expect(await X.keepAwake(1234, { temp: path.join(temporary(), 'awake'), platform: 'linux', start: (() => { throw new Error('no child here') }) as any })).toMatchObject({ pid: null, how: 'nothing keeps this system awake (the tool knows no way here)' })
  })
})

describe('the folder of the Chrome binary', () => {
  // Chrome lays an empty folder extensions beside its binary when it is asked for its outside extensions and none
  // is there, as in a Chrome unpacked from an archive. The handoff starts Chrome with the switches that keep it from asking.
  it.skipIf(!chrome)('holds no new name after a Chrome is started and closed the way doctor, test and render start it', async () => {
    const cold = path.join(temporary(), 'chrome')
    coldChrome(path.dirname(chrome), cold, ['extensions', 'Extensions'])
    const before = fs.readdirSync(cold).sort()
    expect(before).toContain(path.basename(chrome))
    expect(before.map((n) => n.toLowerCase())).not.toContain('extensions')
    const work = path.resolve('out', 'work', 'handoff')
    const script = `import { launch } from ${JSON.stringify(pathToFileURL(path.resolve('tools', 'lib', 'browser.mjs')).href)}
const browser = await launch()
const page = await browser.newPage()
await page.setContent('<canvas></canvas>')
console.log('drew ' + await page.evaluate(() => typeof document.querySelector('canvas').getContext('webgl2')))
await browser.close()`
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, SHOWCASE_CHROME: path.join(cold, path.basename(chrome)), [PROFILE_ENV]: profileRoot(work), [CARD_ENV]: '' }, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    const [code] = await once(child, 'exit')
    expect(out).toContain('drew object')
    expect(code).toBe(0)
    expect(fs.readdirSync(cold).sort()).toEqual(before)
    // the same Chrome, started the way the first doctor of the kickoff starts it, lays the folder: this test can fail
    if (process.platform === 'linux') {
      const folder = temporary()
      const start = readChrome as unknown as (o: { file: string; folder: string; more: string[]; seconds: number }) => Promise<{ problem: string }>
      const read = await start({ file: path.join(cold, path.basename(chrome)), folder, more: ['--headless=new', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'], seconds: 90 })
      expect(read.problem).toBe('')
      expect(fs.readdirSync(cold).sort()).toEqual([...before, 'extensions'].sort())
      expect(fs.readdirSync(path.join(cold, 'extensions'))).toEqual([])
    }
  }, 240000)

  it('is left alone by every Chrome the handoff starts: the switches of the driver are kept, and no line of the tools takes one away', () => {
    const tools = fs.readdirSync(path.resolve('tools', 'lib')).filter((n) => n.endsWith('.mjs')).map((n) => fs.readFileSync(path.resolve('tools', 'lib', n), 'utf8')).join('\n') + fs.readFileSync(path.resolve('tools', 'handoff.mjs'), 'utf8')
    expect(tools).not.toMatch(/ignoreDefaultArgs|ignoreAllDefaultArgs/)
    const driver = fs.readFileSync(path.resolve('node_modules', 'playwright-core', 'lib', 'server', 'chromium', 'chromiumSwitches.js'), 'utf8')
    for (const keeps of ['"--disable-default-apps"', '"--disable-extensions"']) expect(driver.replace(/'/g, '"'), keeps).toContain(keeps)
    // the first doctor of the kickoff starts Chrome by itself, with the render's switches and two of its own
    const doctor = fs.readFileSync(path.resolve('tools', 'lib', 'relay-doctor.mjs'), 'utf8')
    expect(doctor).toContain("export const OWN_SWITCHES = ['--no-first-run', '--no-default-browser-check']")
    expect(doctor).toContain('child = spawn(file, [...switches, `--user-data-dir=${profile}`,')
  })
})

describe('process ownership', () => {
  it('puts only this handoff profile option in its child environment without changing its graphics switches', () => {
    for (const name of [PROFILE_ENV, 'SHOWCASE_LOCAL_ARGS', CARD_ENV, 'SHOWCASE_RENDERER']) vi.stubEnv(name, '')
    vi.stubEnv('SHOWCASE_CHROME', process.execPath)
    const H = temporary()
    const switches = Work.setChromeSwitches({ H, T: { angle: 'swiftshader' } })
    expect(switches).toEqual(['--force_high_performance_gpu', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
    expect(process.env[PROFILE_ENV]).toBe(profileRoot(H))
    expect(process.env[CARD_ENV]).toBe('1')
  })

  it('does not end another or unrecorded browser profile or a reused process number', async () => {
    const root = temporary()
    const H = path.join(root, 'clone work')
    const owned = path.join(profileRoot(H), 'playwright_chromiumdev_profile-owned')
    const other = path.join(root, 'other work', 'playwright_chromiumdev_profile-other')
    const unrecorded = path.join(profileRoot(H), 'playwright_chromiumdev_profile-unrecorded')
    const children = [owned, other, unrecorded].map((profile) => {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', `--user-data-dir=${profile}`], { stdio: 'ignore' })
      return { child, exited: once(child, 'exit') }
    })
    const [ours, theirs, fresh] = children
    try {
      expect(X.stopLeftBrowsers(H)).toBe(0)
      const ownPid = ours.child.pid as number
      const theirPid = theirs.child.pid as number
      rememberBrowser(H, ownPid, owned)
      const started = X.processStart(theirPid)
      expect(started).toBeTruthy()
      expect(stopVerifiedProcess({ pid: theirPid, started: `${started}-old` })).toBe(false)
      expect(stopVerifiedProcess({ pid: theirPid })).toBe(false)
      fs.writeFileSync(path.join(H, 'browser-processes', `${theirPid}.json`), JSON.stringify({ pid: theirPid, started, profile: owned }))
      expect(X.stopLeftBrowsers(H)).toBe(1)
      await ours.exited
      expect(X.alive(theirPid)).toBe(true)
      expect(X.alive(fresh.child.pid)).toBe(true)
    } finally {
      for (const { child } of children) child.kill()
      await Promise.all(children.map(({ exited }) => exited))
    }
  }, 15_000)

  it('records an operating system start token for a tool and drops it only after that tool closes', async () => {
    const H = temporary()
    let saw: unknown
    const r = await Work.runFile({ H, note: (line: string) => {
      if (line.includes('child ready')) saw = JSON.parse(fs.readFileSync(path.join(H, 'children.json'), 'utf8'))
    } }, process.execPath, ['-e', "console.log('child ready'); setTimeout(() => {}, 100)"])
    expect(r.code).toBe(0)
    expect(saw).toEqual([{ pid: expect.any(Number), started: expect.any(String) }])
    expect(JSON.parse(fs.readFileSync(path.join(H, 'children.json'), 'utf8'))).toEqual([])
  })
})


describe('the records keep the home folder to themselves', () => {
  it('redacts a home root in plain text, file URLs and escaped JSON without touching sibling paths', () => {
    const windows = String.raw`C:\Users\Case Name`
    const output = redactRecordText(JSON.stringify({ path: `${windows}\\Desktop\\render.txt`, similar: `${windows}-other\\Desktop` }), windows)
    expect(JSON.parse(output)).toEqual({ path: '~\\Desktop\\render.txt', similar: `${windows}-other\\Desktop` })
    expect(redactRecordText('from c:/USERS/case name/Desktop and file:///C:/Users/Case%20Name/Desktop', windows)).toBe('from ~/Desktop and file:///~/Desktop')
    const posix = '/home/left'
    const inputs = `exact "${posix}"; nested ${posix}/render; file://${posix}/report; other ${posix}2/report; under /tmp${posix}/report`
    expect(redactRecordText(inputs, posix)).toBe('exact "~"; nested ~/render; file://~/report; other /home/left2/report; under /tmp/home/left/report')
  })

})
