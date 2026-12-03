// A measure of the proof that makes no verdict: what Node does with a file that another process holds open, first
// by itself and then with the patience of the film's tools/lib/handoff-win-fs.mjs.
//   node held.mjs <the folder of the film> <a folder to work in>
// A second PowerShell opens a file with no sharing and keeps it for some seconds. It prints one line, MEASURED or
// NOT MEASURED, and its exit code is always 0. PROOF_POWERSHELL names another PowerShell than powershell.exe.
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const HOLD_SECONDS = 4
const LIMIT_SECONDS = 180
const shell = process.env.PROOF_POWERSHELL || (process.platform === 'win32' ? 'powershell.exe' : '')

/** Starts the process that holds `file`. Resolves when it says that it holds it, with a promise of its end. */
function hold(file) {
  return new Promise((resolve, reject) => {
    const script = `$f = [System.IO.File]::Open('${file}', 'Open', 'ReadWrite', 'None'); Write-Output 'held'; Start-Sleep -Seconds ${HOLD_SECONDS}; $f.Close()`
    const child = spawn(shell, ['-NoProfile', '-Command', script], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    const gone = new Promise((done) => child.on('exit', done))
    const late = setTimeout(() => {
      child.kill()
      reject(new Error('the second PowerShell did not say within 60 s that it holds the file'))
    }, 60000)
    child.on('error', (e) => {
      clearTimeout(late)
      reject(e)
    })
    child.on('exit', () => {
      clearTimeout(late)
      reject(new Error('the second PowerShell ended before it held the file'))
    })
    child.stdout.on('data', (d) => {
      if (!String(d).includes('held')) return
      clearTimeout(late)
      resolve({ gone, kill: () => child.kill() })
    })
  })
}

/** One call on a held file: how long it took and how it ended. */
function timed(fn) {
  const t0 = Date.now()
  try {
    fn()
    return `ended after ${Date.now() - t0} ms and passed`
  } catch (e) {
    return `ended after ${Date.now() - t0} ms with ${e?.code ?? e?.message}`
  }
}

async function whileHeld(file, fn) {
  const holder = await hold(file)
  const said = timed(fn)
  const limit = setTimeout(holder.kill, 30000)
  await holder.gone
  clearTimeout(limit)
  return said
}

async function measure(film, work) {
  if (!shell) return 'NOT MEASURED: the file that another process holds. This system has no PowerShell to hold one.'
  fs.rmSync(work, { recursive: true, force: true })
  fs.mkdirSync(work, { recursive: true })
  const file = (name) => {
    const f = path.join(work, name)
    fs.writeFileSync(f, 'a file of the proof\n')
    return f
  }
  const bareCopy = await whileHeld(file('a.txt'), () => fs.copyFileSync(path.join(work, 'a.txt'), path.join(work, 'a-copy.txt')))
  const bareRm = await whileHeld(file('b.txt'), () => fs.rmSync(path.join(work, 'b.txt')))
  const tool = await import(pathToFileURL(path.join(film, 'tools', 'lib', 'handoff-win-fs.mjs')).href)
  const how = tool.install()
  const copy = await whileHeld(file('c.txt'), () => fs.copyFileSync(path.join(work, 'c.txt'), path.join(work, 'c-copy.txt')))
  const rm = await whileHeld(file('d.txt'), () => fs.rmSync(path.join(work, 'd.txt')))
  return (
    `MEASURED, no verdict: a file that a second PowerShell holds open with no sharing for ${HOLD_SECONDS} s, under Node ${process.version} on ${process.platform}. ` +
    `By itself, fs.copyFileSync of it ${bareCopy} and fs.rmSync of it ${bareRm}. ` +
    `With tools/lib/handoff-win-fs.mjs of the film loaded (${how}), fs.copyFileSync ${copy} and fs.rmSync ${rm}.`
  )
}

const end = (line) => {
  fs.writeSync(1, `${line}\n`)
  process.exit(0)
}
setTimeout(() => end(`NOT MEASURED: the file that another process holds. The measure did not end within ${LIMIT_SECONDS} s.`), LIMIT_SECONDS * 1000).unref()
const [film, work] = process.argv.slice(2)
try {
  if (!film || !work) throw new Error('it wants the folder of the film and a folder to work in')
  end(await measure(path.resolve(film), path.resolve(work)))
} catch (e) {
  end(`NOT MEASURED: the file that another process holds. ${String(e?.message ?? e).split(/\r?\n/)[0]}`)
}
