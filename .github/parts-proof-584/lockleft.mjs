// What a fetch with --depth leaves in a git folder when it is ended hard in the middle, and what the next fetch
// there says. On Windows the fetch is ended as the tool ends it (taskkill /T /F), elsewhere by the signal that
// cannot be refused, sent to its group. After those rounds, a few in which the lock is asked for while the fetch
// that holds it still runs: does the system let that file go? This file starts git alone, not the tool. It ends
// with code 0 whatever it finds; every finding is a line that begins with MEASURED or PROBLEM.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const WIN = process.platform === 'win32'
const ROUNDS = Number(process.argv[2] || 5)
const HELD_ROUNDS = Number(process.argv[3] || 3)
const MIB = 1024 * 1024
const BASE = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'lockleft-'))
const lines = []
const note = (line) => {
  lines.push(line)
  console.log(line)
}
const git = (args, o = {}) => spawnSync('git', args, { encoding: 'utf8', windowsHide: true, timeout: 300000, input: o.input, maxBuffer: 16 * MIB })
const must = (args, o) => {
  const r = git(args, o)
  if (r.status !== 0) throw new Error(`git ${args.slice(0, 4).join(' ')}: code ${r.status}: ${r.stderr || r.error?.message}`)
  return r.stdout.trim()
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const short = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)

try {
  // the far end: a folder of this disk that takes git's filter, and a branch whose last commit carries 60 MiB of
  // words that do not shrink much
  const origin = path.join(BASE, 'origin.git')
  must(['init', '--quiet', '--bare', origin])
  must(['--git-dir', origin, 'config', 'uploadpack.allowFilter', 'true'])
  const blob = must(['--git-dir', origin, 'hash-object', '-w', '--stdin'], { input: 'a file\n' })
  const tree = must(['--git-dir', origin, 'mktree'], { input: `100644 blob ${blob}\tREADME.md\n` })
  const who = 'test <test@example.invalid> 1700000000 +0000'
  const text = `tree ${tree}\nauthor ${who}\ncommitter ${who}\n\n${randomBytes(45 * MIB).toString('base64')}\n`
  const commit = must(['--git-dir', origin, '-c', 'core.compression=0', 'hash-object', '-t', 'commit', '-w', '--stdin'], { input: text })
  must(['--git-dir', origin, 'update-ref', 'refs/heads/big', commit])
  note(`  git: ${short(git(['--version']).stdout)}; the head of the far end carries ${text.length} bytes`)

  const fetchArgs = (gitDir) => ['--git-dir', gitDir, 'fetch', '--quiet', '--depth', '1', '--filter=blob:none', '--no-tags', 'origin', '+refs/heads/big:refs/film-parts/origin']
  let stayed = 0
  let blocked = 0
  let wentOn = 0
  let ended = 0
  let asked = 0
  let refusedHeld = 0
  let letGo = 0
  const heldCodes = new Set()
  for (let i = 1; i <= ROUNDS + HELD_ROUNDS; i++) {
    // the last rounds ask for the lock while the fetch that holds it still runs
    const held = i > ROUNDS
    const dir = path.join(BASE, `folder-${i}`)
    must(['init', '--quiet', '--template=', dir])
    const gitDir = path.join(dir, '.git')
    must(['--git-dir', gitDir, 'config', 'remote.origin.url', origin])
    const lock = path.join(gitDir, 'shallow.lock')
    const packs = path.join(gitDir, 'objects', 'pack')
    const child = spawn('git', fetchArgs(gitDir), { stdio: 'ignore', windowsHide: true, detached: !WIN })
    let code = null
    const gone = new Promise((r) => child.once('exit', (c, s) => r((code = c ?? s))))
    const t0 = Date.now()
    let lockAt = null
    let half = 0
    // until the pack that arrives holds 8 MiB: the fetch is in the middle then
    while (code === null && Date.now() - t0 < 120000) {
      if (lockAt === null && fs.existsSync(lock)) lockAt = Date.now() - t0
      half = 0
      try {
        for (const n of fs.readdirSync(packs)) if (n.startsWith('tmp_pack_')) half = Math.max(half, fs.statSync(path.join(packs, n)).size)
      } catch {
        // a file that went away between the two looks
      }
      if (half >= 8 * MIB) break
      await wait(2)
    }
    if (code !== null) {
      note(`PROBLEM: round ${i}: the fetch had ended by itself (${code}) before its pack held 8 MiB`)
      continue
    }
    const lockAtTheEnd = fs.existsSync(lock)
    let answer = null
    if (held && lockAtTheEnd) {
      asked += 1
      try {
        fs.unlinkSync(lock)
        letGo += 1
        answer = 'the system let it go'
      } catch (e) {
        refusedHeld += 1
        heldCodes.add(String(e?.code))
        answer = `the system refused (${e?.code})`
      }
    }
    const t1 = Date.now()
    let how = 'SIGKILL to its group'
    if (WIN) {
      const k = spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 30000 })
      how = `taskkill /T /F, its code ${k.status}`
    } else process.kill(-child.pid, 'SIGKILL')
    await Promise.race([gone, wait(30000)])
    const endMs = Date.now() - t1
    await wait(500)
    const left = fs.existsSync(lock)
    if (held) {
      note(`  round ${i}: the lock was asked for while the fetch that held it ran (pack ${half} bytes): ${answer ?? 'the lock was not there'}; then the fetch was ended hard (${how}; gone ${endMs} ms later, ${code}); the lock ${left ? 'is there' : 'is not there'} after that`)
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
      } catch (e) {
        note(`  round ${i}: its folder stays for the moment (${e?.code})`)
      }
      continue
    }
    ended += 1
    if (left) stayed += 1
    const again = git(fetchArgs(gitDir))
    const said = short(again.stderr)
    const stops = again.status !== 0 && /shallow\.lock/.test(again.stderr)
    if (stops) blocked += 1
    let after = null
    if (left) {
      try {
        fs.rmSync(lock, { force: true, maxRetries: 5, retryDelay: 100 })
      } catch (e) {
        note(`  round ${i}: the lock could not be taken away (${e?.code})`)
      }
      after = git(fetchArgs(gitDir))
      if (after.status === 0) wentOn += 1
    }
    note(`  round ${i}: git's lock was there ${lockAt === null ? 'not at all' : `${lockAt} ms after the start`}${lockAtTheEnd ? ' and when the fetch was ended' : ''}; pack ${half} bytes; ended hard (${how}; the fetch was gone ${endMs} ms later, ${code}); the lock ${left ? 'STAYED' : 'did not stay'}; the next fetch there: code ${again.status}${again.status !== 0 ? ` (${said})` : ''}${after ? `; with the lock taken away: code ${after.status}` : ''}`)
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch (e) {
      note(`  round ${i}: its folder stays for the moment (${e?.code})`)
    }
  }
  note(`MEASURED: a fetch with --depth, ended hard in the middle of its pack (${WIN ? 'taskkill /T /F' : 'SIGKILL to its group'}), ${ended} times: git's lock shallow.lock stayed in its folder ${stayed} times; the next fetch there stopped at that lock ${blocked} times; with the lock taken away it went through ${wentOn} of ${stayed} times`)
  note(`MEASURED: git's lock asked for while the fetch that held it still ran, ${asked} times: the system refused to take that file away ${refusedHeld} times${heldCodes.size ? ` (${[...heldCodes].join(', ')})` : ''} and let it go ${letGo} times`)
} catch (e) {
  note(`PROBLEM: ${short(e?.message)}`)
} finally {
  try {
    fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  } catch {
    // what the system holds for the moment stays in the temp folder of the run
  }
  if (process.env.LOCKLEFT_OUT) fs.writeFileSync(process.env.LOCKLEFT_OUT, lines.join('\n') + '\n')
}
