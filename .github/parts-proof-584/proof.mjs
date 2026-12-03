// Order 584, Ruling 598 point 6: film-parts on a hosted Windows machine. This file lives on the rehearsal branch
// alone. It runs the tool as a hand would, by its command line, and writes down what it measured. It ends with
// code 0 whatever happened: a red run sends a mail. Every finding is a line that begins with MEASURED or PROBLEM.
// It prints no environment and no word of access, and of git's settings core.longpaths alone. (What git says of
// hooks in a git folder of the tool is asked and printed by order644.mjs beside this file.)
import { spawn, spawnSync } from 'node:child_process'
import { createCipheriv, createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = process.env.PROOF_ROOT || path.resolve(HERE, '..', '..')
const TOOL = path.join(ROOT, 'tools', 'film-parts.mjs')
const TEMP = process.env.RUNNER_TEMP || os.tmpdir()
const OUT = path.join(TEMP, 'parts-proof-584')
const NOTES = path.join(OUT, 'proof.txt')
const REPO = process.env.PROOF_REPO || 'https://github.com/BrandonChurch93/Snow-Globe-Perplexity'
const BRANCH = process.env.PROOF_BRANCH || 'rehearsal/584-windows-parts'
const AUTHOR = 'Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>'
const TRAILER = 'Co-authored-by: Perplexity <noreply@perplexity.ai>'
const PIN = '0123456789abcdef0123456789abcdef01234567'
const ENGINE = 'engine-584-proof'
const PLAN = 'a'.repeat(64)
const WIN = process.platform === 'win32'

fs.mkdirSync(OUT, { recursive: true })
const note = (line) => {
  console.log(line)
  fs.appendFileSync(NOTES, `${line}\n`)
}
const measured = (line) => note(`MEASURED: ${line}`)
const problem = (line) => note(`PROBLEM: ${line}`)
const short = (text, n = 600) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const sh = (file, args, o = {}) => {
  const r = spawnSync(file, args, { encoding: 'utf8', windowsHide: true, timeout: o.timeout ?? 120000, cwd: o.cwd, env: o.env })
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '', error: r.error?.message }
}

/** The tool by its command line. Answers its code, its lines, its last line as JSON, and the seconds it took. */
function tool(args, o = {}) {
  return new Promise((resolve) => {
    const t = Date.now()
    const child = spawn(process.execPath, [TOOL, ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, cwd: o.cwd })
    let out = ''
    let err = ''
    let broke = false
    let brokeAfterMs = 0
    const cap = setTimeout(() => {
      problem(`the call "${args[0]}" gave no end within ${o.cap ?? 600} s and was ended by this proof`)
      end()
    }, (o.cap ?? 600) * 1000)
    const end = () => {
      if (WIN) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
      else {
        try {
          process.kill(child.pid, 'SIGKILL')
        } catch {
          // gone already
        }
      }
    }
    child.stdout.on('data', (c) => {
      out += c
      if (o.breakAt && !broke && o.breakAt.test(out)) {
        broke = true
        // the hard break: the tool and all it started are ended at once, with no word to them
        brokeAfterMs = Math.round(typeof o.breakAfterMs === 'function' ? o.breakAfterMs(out) : (o.breakAfterMs ?? 0))
        setTimeout(end, brokeAfterMs)
      }
    })
    child.stderr.on('data', (c) => (err += c))
    child.on('close', (code, signal) => {
      clearTimeout(cap)
      const lines = out.split(/\r?\n/).filter(Boolean)
      let last = null
      try {
        last = JSON.parse(lines.at(-1) ?? '')
      } catch {
        last = null
      }
      resolve({ code: code ?? `signal ${signal}`, lines, last, err: short(err, 900), seconds: Math.round((Date.now() - t) / 100) / 10, broke, brokeAfterMs })
    })
  })
}

/** The names of the programs of git (and of ssh) that run on this machine now. Nothing else of a process is read. */
function gitPrograms() {
  const r = WIN ? sh('tasklist', ['/FO', 'CSV', '/NH'], { timeout: 30000 }) : sh('ps', ['-eo', 'comm='], { timeout: 30000 })
  if (r.code !== 0) return { names: [], error: short(r.error || r.err || `code ${r.code}`, 200) }
  const names = r.out
    .split(/\r?\n/)
    .map((l) => (WIN ? (/^"([^"]+)"/.exec(l)?.[1] ?? '') : l.trim()))
    .filter((n) => /^(git|ssh)/i.test(n))
  return { names }
}

/** The stand in for the render checkout: one film, the record of its check, and the pin word. */
function makeFilm(dir, films) {
  fs.mkdirSync(path.join(dir, 'tools'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out', 'deliver'), { recursive: true })
  fs.mkdirSync(path.join(dir, 'out', 'work', 'handoff'), { recursive: true })
  fs.writeFileSync(
    path.join(dir, 'tools', 'handoff.mjs'),
    `// the stand in for tools/handoff.mjs: the word pin alone\nconst args = process.argv.slice(2)\nconst expect = args[args.indexOf('--expect') + 1]\nif (args[0] === 'pin' && expect === '${PIN}') {\n  console.log('PASS: the head is the pin ' + expect + ', engine ${ENGINE}')\n  process.exit(0)\n}\nconsole.log('FAIL: the head is not the pin')\nprocess.exit(1)\n`,
  )
  const files = []
  for (const [name, bytes] of films) {
    // bytes that do not shrink, as a film's do not: a key stream, the same on every machine
    const file = path.join(dir, 'out', 'deliver', name)
    const fd = fs.openSync(file, 'w')
    const hash = createHash('sha256')
    const stream = createCipheriv('aes-256-ctr', createHash('sha256').update(name).digest(), Buffer.alloc(16))
    const zeros = Buffer.alloc(1024 * 1024)
    for (let left = bytes; left > 0; ) {
      const chunk = stream.update(zeros.subarray(0, Math.min(left, zeros.length)))
      fs.writeSync(fd, chunk)
      hash.update(chunk)
      left -= chunk.length
    }
    fs.closeSync(fd)
    files.push({ name, path: `out/deliver/${name}`, bytes, sha256: hash.digest('hex') })
  }
  fs.writeFileSync(path.join(dir, 'out', 'work', 'handoff', 'check.json'), JSON.stringify({ pin: PIN, engine: ENGINE, planSha256: PLAN, verdict: 'PASS', files }, null, 1))
  return files
}

/** Every file under a folder: how many, how many bytes, the largest, and how many may not be written. */
function folder(dir) {
  let files = 0
  let bytes = 0
  let largest = 0
  let readOnly = 0
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else {
        const st = fs.statSync(p)
        files++
        bytes += st.size
        largest = Math.max(largest, st.size)
        if (!(st.mode & 0o200)) readOnly++
      }
    }
  }
  walk(dir)
  return { files, bytes, largest, readOnly }
}

const steps = {
  machine() {
    note(`--- the machine, ${new Date().toISOString()}`)
    measured(`${os.type()} ${os.release()} ${os.arch()}, node ${process.version}`)
    const git = sh('git', ['--version'])
    measured(`git says: ${short(git.out)}`)
    const where = sh(WIN ? 'where' : 'which', ['git'])
    measured(`git stands at: ${short(where.out, 300)}`)
    for (const dir of [TEMP, ROOT]) {
      try {
        const s = fs.statfsSync(dir)
        measured(`free room as node reads it at ${dir}: ${s.bavail * s.bsize} bytes (${Math.round((s.bavail * s.bsize) / 2 ** 30)} GiB)`)
      } catch (e) {
        problem(`the free room at ${dir} cannot be read by node: ${e.message}`)
      }
    }
    if (WIN) {
      const reg = sh('reg', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem', '/v', 'LongPathsEnabled'])
      measured(`long paths of Windows itself (LongPathsEnabled): ${short(reg.out.split(/\r?\n/).filter((l) => /LongPathsEnabled/.test(l)).join(' ')) || `not readable (code ${reg.code})`}`)
    }
    const lp = sh('git', ['config', '--system', '--get', 'core.longpaths'])
    measured(`git's own setting core.longpaths in the system file: ${lp.code === 0 ? short(lp.out) : `not set (code ${lp.code})`}; the tool hands git core.longpaths=true on every call`)
  },

  async plan() {
    note('--- plan with two sizes')
    const r = await tool(['plan', '--bytes', '8589934592,60000000'])
    for (const l of r.lines.slice(0, -1)) note(`  ${l}`)
    if (r.code === 0 && r.last?.files?.length === 2) measured(`plan --bytes 8589934592,60000000: code 0, ${r.last.files.map((f) => `${f.bytes} bytes in ${f.parts} parts`).join(' and ')}, ${r.last.pushes.length} pushes`)
    else problem(`plan ended with code ${r.code}: ${r.err}`)
  },

  /** Without access: the tool must end by itself with code 20 and ask nothing. */
  async silent() {
    note('--- without access: does anything ask, and does the call end by itself?')
    const a = await tool(['sums', '--repo', 'https://github.com/BrandonChurch93/no-such-repository-584', '--branch', 'film/4k-parts'], { cap: 180 })
    note(`  sums at a repository that needs a sign in: code ${a.code} after ${a.seconds} s: ${a.err}`)
    if (a.code === 20) measured(`reading without access ends by itself: code 20 after ${a.seconds} s, nothing asked`)
    else problem(`reading without access ended with code ${a.code} after ${a.seconds} s, not with 20`)
    const dir = path.join(OUT, 'silent')
    fs.rmSync(dir, { recursive: true, force: true })
    makeFilm(path.join(dir, 'film'), [['Silent Proof 584.mp4', 3000]])
    const b = await tool(['send', '--film', path.join(dir, 'film'), '--clone', path.join(dir, 'parts'), '--repo', REPO, '--branch', `${BRANCH}-no-access`, '--minutes', '0', '--author', AUTHOR, '--trailer', TRAILER], { cap: 300 })
    note(`  send without leave to write: code ${b.code} after ${b.seconds} s: ${b.err}`)
    if (b.code === 20) measured(`sending without access ends by itself: code 20 after ${b.seconds} s, nothing asked, nothing on origin`)
    else problem(`sending without access ended with code ${b.code} after ${b.seconds} s, not with 20`)
  },

  /** The real sending: at most 60,000,000 bytes in two parts, one hard break in the middle, then the same line. */
  async sending() {
    note(`--- the real sending to ${BRANCH}`)
    const dir = path.join(OUT, 'sending')
    fs.rmSync(dir, { recursive: true, force: true })
    const film = path.join(dir, 'film')
    const parts = path.join(dir, 'parts')
    const bytes = Number(process.env.PROOF_BYTES || 59_000_000)
    const part = Number(process.env.PROOF_PART || 45 * 1024 * 1024)
    const files = makeFilm(film, [['Snow Globe Proof 584 - 3840x2160.mp4', bytes]])
    note(`  the film: "${files[0].name}", ${files[0].bytes} bytes, SHA-256 ${files[0].sha256}`)
    // one part a push, so that a break can fall between the two parts
    const line = ['send', '--film', film, '--clone', parts, '--repo', REPO, '--branch', BRANCH, '--part-bytes', String(part), '--push-bytes', String(part), '--minutes', '0', '--author', AUTHOR, '--trailer', TRAILER, '--pin', PIN, '--names', files[0].name]
    // the break falls into the work for the second part: pushes start at least 10 s apart, so it waits for what is
    // left of those 10 s after the push of the first part, and PROOF_BREAK_MS more (one second where none is named)
    const extra = Number(process.env.PROOF_BREAK_MS || 1000)
    const gitBefore = gitPrograms()
    const first = await tool(line, { breakAt: /^push \d+: [^\n]*\b1 part, [^\n]*\n/m, breakAfterMs: (out) => Math.max(0, 10 - Number(/\b1 part, \d+ bytes, ([0-9.]+) s/.exec(out)?.[1] ?? 0)) * 1000 + extra, cap: 900 })
    const ended = Date.now()
    // does a program of git live on after the hard end? (the names alone are read, nothing else of a process)
    const gitAfter = gitPrograms()
    for (const l of first.lines) note(`  call 1: ${short(l, 300)}`)
    if (first.broke) measured(`call 1 was ended hard (the tool and all it started, with no word to it) ${first.brokeAfterMs} ms after its first part was on origin, ${extra} ms into the work for the second; it ended with code ${first.code} after ${first.seconds} s`)
    else problem(`call 1 was not broken: code ${first.code} after ${first.seconds} s: ${first.err}`)
    if (/00002\.part/.test(first.lines.join('\n'))) problem('the break came too late for this machine: the call had already said that the push of its second part was over')
    if (gitAfter.error) note(`  the programs on the machine cannot be listed: ${gitAfter.error}`)
    else if (gitAfter.names.length <= gitBefore.names.length) measured(`right after the hard end no program of git is left from the call (programs of git on the machine before the call: ${gitBefore.names.length}, after its end: ${gitAfter.names.length})`)
    else problem(`after the hard end programs of git are still there: ${gitAfter.names.join(' ')} (before the call: ${gitBefore.names.join(' ') || 'none'})`)
    const mid = await tool(['sums', '--repo', REPO, '--branch', BRANCH, '--unfinished'], { cap: 600 })
    note(`  between the calls, sums --unfinished: code ${mid.code}: ${mid.last ? `state ${mid.last.state}, finished ${mid.last.finished}, ${mid.last.partsProven} of ${mid.last.parts} parts proven` : mid.err}`)
    if (mid.last && mid.last.finished === false && mid.last.partsProven >= 1 && mid.last.partsProven < mid.last.parts) measured(`after the break origin holds ${mid.last.partsProven} of ${mid.last.parts} parts and no finished mark`)
    else problem(`after the break origin is not half way: ${short(JSON.stringify(mid.last), 300)} ${mid.err}`)
    // the push that the hard end fell into: does it still reach origin, with no program of git left to carry it?
    let later = mid
    let laterMs = Date.now() - ended
    const halfWay = Boolean(mid.last && mid.last.partsProven < mid.last.parts)
    for (let i = 0; i < 4 && later.last && later.last.partsProven < later.last.parts; i++) {
      await new Promise((r) => setTimeout(r, 1500))
      later = await tool(['sums', '--repo', REPO, '--branch', BRANCH, '--unfinished'], { cap: 600 })
      laterMs = Date.now() - ended
      note(`  ${laterMs} ms after the hard end, sums --unfinished: code ${later.code}: ${later.last ? `${later.last.partsProven} of ${later.last.parts} parts proven, head ${later.last.head}` : later.err}`)
    }
    const gitLater = gitPrograms()
    if (!halfWay) note('  the first look after the hard end found every part on origin already; no later look was needed')
    else if (later.last && later.last.partsProven >= later.last.parts) measured(`the push that the hard end fell into reached origin all the same: ${laterMs} ms after the end origin holds ${later.last.partsProven} of ${later.last.parts} parts, and ${gitLater.error ? 'the programs cannot be listed' : `${Math.max(0, gitLater.names.length - gitBefore.names.length)} programs of git are left from the call`}; the next call must find the part there and send it no second time`)
    else if (later.last) measured(`the push that the hard end fell into did not reach origin: ${laterMs} ms after the end origin still holds ${later.last.partsProven} of ${later.last.parts} parts; the next call must send the rest`)
    // what the call that was ended hard left in the parts folder: its mark of a send at work, and in the tool's own
    // folder there the git folder of that call with its record (since 1.4.0 every call has a git folder of its own)
    const lib = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'film-parts.mjs')).href)
    const home = path.join(parts, lib.SCRATCH_HOME)
    const names = (d) => {
      try {
        return fs.readdirSync(d).sort()
      } catch {
        return []
      }
    }
    const locksOf = (d) => {
      const out = []
      const walk = (x, rel) => {
        for (const e of fs.readdirSync(x, { withFileTypes: true })) {
          if (e.isDirectory()) walk(path.join(x, e.name), `${rel}${e.name}/`)
          else if (e.name.endsWith('.lock')) out.push(`${rel}${e.name}`)
        }
      }
      try {
        walk(d, '')
      } catch {
        // a folder that cannot be read holds no lock that can be named
      }
      return out
    }
    try {
      const mark = fs.readFileSync(path.join(parts, 'film-parts.at-work'), 'utf8').trim()
      measured(`the call that was ended hard left its mark of a send at work in the parts folder (${mark.split(' ').length} words, a process that is gone); the next call must take it over`)
    } catch (e) {
      note(`  no mark of a send at work stands in the parts folder after the hard end (${e.code})`)
    }
    const left = names(home)
    const dead = left.filter((n) => !n.endsWith('.owner'))
    if (dead.length === 1 && left.includes(`${dead[0]}.owner`)) {
      try {
        const f = folder(path.join(home, dead[0]))
        const all = folder(parts)
        measured(`ON DISK AFTER THE HARD END: the parts folder holds ${names(parts).join(', ')} (${all.files} files, ${all.bytes} bytes in all). In ${lib.SCRATCH_HOME} lie the git folder of the dead call and its record: ${f.files} files, ${f.bytes} bytes, the largest ${f.largest} bytes; locks of git in it: ${locksOf(path.join(home, dead[0])).join(', ') || 'none at this moment'}`)
      } catch (e) {
        problem(`the git folder of the dead call cannot be read: ${e.message}`)
      }
    } else problem(`after the hard end ${lib.SCRATCH_HOME} in the parts folder holds ${left.join(', ') || 'nothing'}: one git folder of a call and its record were expected`)
    const second = await tool(line, { cap: 900 })
    for (const l of second.lines.slice(0, -1)) note(`  call 2: ${short(l, 300)}`)
    note(`  call 2 ended with code ${second.code} after ${second.seconds} s: ${short(JSON.stringify(second.last), 700)} ${second.err}`)
    if (second.code === 0 && second.last?.state === 'DONE') measured(`the same line again went on from what origin held and ended DONE: sent ${JSON.stringify(second.last.sent)}, head ${second.last.head}, manifest ${second.last.manifestSha256}`)
    else problem(`the second call ended with code ${second.code}, not DONE`)
    // what the same line did with what the dead call had left, with no act by hand between the two calls
    const afterSecond = names(parts)
    if (second.last?.leftoversRemoved === 1 && afterSecond.join(' ') === 'film-parts.json') measured(`ON DISK AFTER THE NEXT CALL: call 2 took the git folder of the dead call away at its start, by its record (leftoversRemoved 1), and at its end the parts folder holds its mark alone (${afterSecond.join(', ')})`)
    else if (second.code === 0) measured(`ON DISK AFTER THE NEXT CALL: call 2 says leftoversRemoved ${second.last?.leftoversRemoved}, and at its end the parts folder holds ${afterSecond.join(', ')}; in ${lib.SCRATCH_HOME}: ${names(home).join(', ') || 'nothing'}. What the system did not let go then goes with a later call`)
    else problem(`after call 2 the parts folder holds ${afterSecond.join(', ')}; in ${lib.SCRATCH_HOME}: ${names(home).join(', ') || 'nothing'}`)
    const third = await tool(line, { cap: 600 })
    if (third.code === 0 && third.last?.state === 'DONE' && third.last?.sent?.pushes === 0) measured(`the same line a third time pushed nothing (code 0, DONE, ${third.seconds} s)`)
    else problem(`the third call: code ${third.code}, ${short(JSON.stringify(third.last?.sent))} ${third.err}`)
    const afterThird = names(parts)
    if (afterThird.join(' ') === 'film-parts.json') measured('after the third call the parts folder holds its mark alone (film-parts.json): nothing of a call stays between calls')
    else problem(`after the third call the parts folder holds ${afterThird.join(', ')}; in ${lib.SCRATCH_HOME}: ${names(home).join(', ') || 'nothing'}`)
    // what the parts folder holds after the sending: git writes its files read only; the parts must be gone again
    try {
      const f = folder(parts)
      measured(`the parts folder after the sending: ${f.files} files, ${f.bytes} bytes, the largest ${f.largest} bytes, ${f.readOnly} of them read only`)
      if (f.largest >= part / 2) problem('a part still stands in the parts folder after its push: the read only file was not taken away')
      else measured('no part is left in the parts folder: the read only files git wrote for them were taken away after their push')
    } catch (e) {
      problem(`the parts folder cannot be read: ${e.message}`)
    }
    // the receiving words on this machine too (the join that counts is made on Linux)
    const handed = second.last?.manifestSha256 ? ['--manifest-sha256', second.last.manifestSha256] : []
    const sums = await tool(['sums', '--repo', REPO, '--branch', BRANCH, ...handed], { cap: 900 })
    if (sums.code === 0 && sums.last?.state === 'DONE') measured(`sums on this machine: code 0, DONE, ${sums.last.partsProven} of ${sums.last.parts} parts proven, filter ${sums.last.filter}, ${sums.seconds} s`)
    else problem(`sums on this machine: code ${sums.code}: ${sums.err}`)
    const out = path.join(dir, 'joined.mp4')
    const join = await tool(['join', '--repo', REPO, '--branch', BRANCH, '--name', files[0].name, '--out', out, ...handed], { cap: 900 })
    if (join.code === 0 && join.last?.sha256 === files[0].sha256 && fs.statSync(out).size === files[0].bytes) measured(`join on this machine: code 0, ${join.last.bytes} bytes, SHA-256 ${join.last.sha256}, the film's own; ${join.seconds} s`)
    else problem(`join on this machine: code ${join.code}: ${join.err}`)
    note(`FOR THE JOIN ON LINUX: branch ${BRANCH}, name "${files[0].name}", bytes ${files[0].bytes}, sha256 ${files[0].sha256}, manifest ${second.last?.manifestSha256}`)
  },

  /** The first sending, read again by the tool as it stands at this commit: sums and join on this machine. */
  async again() {
    const branch = process.env.PROOF_FIRST || 'rehearsal/584-windows-parts'
    const want = { name: 'Snow Globe Proof 584 - 3840x2160.mp4', bytes: 59_000_000, sha256: '62769091f06ecf008fff80b2aa486941b110c7135f7cacdf7cb92e84416ef984' }
    note(`--- the first sending on ${branch}, read by the tool of this commit`)
    const dir = path.join(OUT, 'again')
    fs.rmSync(dir, { recursive: true, force: true })
    fs.mkdirSync(dir, { recursive: true })
    // the sending that was handed over is named by its manifest, as send's last line gave it in the first run
    const handed = process.env.PROOF_FIRST_MANIFEST || '786ada38ea21cba43bc1bfb8582fef85d44f7dce0acfdc1e70f62fa22a7f973d'
    const sums = await tool(['sums', '--repo', REPO, '--branch', branch, '--manifest-sha256', handed], { cap: 900 })
    if (sums.code === 0 && sums.last?.state === 'DONE') measured(`sums of the first sending, named by its manifest: code 0, DONE, ${sums.last.partsProven} of ${sums.last.parts} parts proven, filter ${sums.last.filter}, manifest ${sums.last.manifestSha256}, ${sums.seconds} s`)
    else problem(`sums of the first sending: code ${sums.code}: ${sums.err}`)
    const out = path.join(dir, 'joined.mp4')
    const join = await tool(['join', '--repo', REPO, '--branch', branch, '--name', want.name, '--out', out, '--manifest-sha256', handed], { cap: 900 })
    if (join.code === 0 && join.last?.sha256 === want.sha256 && fs.statSync(out).size === want.bytes) measured(`join of the first sending, named by its manifest: code 0, ${join.last.bytes} bytes, SHA-256 ${join.last.sha256}, the film's own; ${join.seconds} s`)
    else problem(`join of the first sending: code ${join.code}: ${join.err}`)
    // another manifest than the one that was handed over: nothing is fetched
    const other = await tool(['sums', '--repo', REPO, '--branch', branch, '--manifest-sha256', 'f'.repeat(64)], { cap: 900 })
    if (other.code === 30) measured(`sums that names another manifest than the branch holds: code 30 after ${other.seconds} s`)
    else problem(`sums that names another manifest: code ${other.code}, not 30: ${other.err}`)
  },

  /**
   * Long paths. How deep a folder git can work in is found by trying; then the tool is called with one deep folder
   * at a time (the films, the parts folder, the target, the scratch place), to a folder of this machine.
   */
  async deep() {
    note('--- long paths')
    const base = path.join(OUT, 'deep')
    fs.rmSync(base, { recursive: true, force: true })
    fs.mkdirSync(base, { recursive: true })
    /** A folder path of exactly n characters under the base; it is not made. */
    const ofLength = (n, tag) => {
      let p = path.join(base, tag)
      while (p.length + 2 <= n) {
        let seg = Math.min(40, n - p.length - 1)
        if (n - (p.length + 1 + seg) === 1) seg--
        p = path.join(p, 'd'.repeat(seg))
      }
      return p
    }
    const init = (p) => sh('git', ['-c', 'core.longpaths=true', 'init', '--quiet', '--bare', p])
    try {
      const d = ofLength(330, 'node')
      fs.mkdirSync(d, { recursive: true })
      fs.writeFileSync(path.join(d, 'a file.txt'), 'x')
      measured(`node made a folder of ${d.length} characters and wrote a file in it`)
    } catch (e) {
      problem(`node cannot work in a folder of 330 characters: ${e.message}`)
    }
    // the deepest folder git itself can be told to work in, found by halving
    let lo = Math.max(base.length + 12, 120)
    let hi = 400
    let limit = null
    const least = init(ofLength(lo, `git-${lo}`))
    if (least.code !== 0) problem(`git init --bare in a folder of ${lo} characters: code ${least.code}: ${short(least.err || least.error, 200)}`)
    else if (init(ofLength(hi, `git-${hi}`)).code === 0) measured(`git init --bare works in a folder of ${hi} characters: this machine sets no end to the depth here`)
    else {
      let said = ''
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2)
        const r = init(ofLength(mid, `git-${mid}`))
        if (r.code === 0) lo = mid
        else {
          hi = mid
          said = short(r.err || r.error, 80)
        }
      }
      limit = lo
      measured(`git init --bare (with core.longpaths=true, as the tool calls git) works in a folder of ${lo} characters and not in one of ${hi}: ${said}`)
    }
    // git told its git folder by name, as the tool tells it on every call: how long may that name be?
    const named = (n) => {
      const p = ofLength(n, `named-${n}`)
      if (init(p).code !== 0) return { ok: false, said: 'git init --bare did not work there' }
      const r = sh('git', ['-c', 'core.longpaths=true', '--git-dir', p, 'rev-parse', '--is-bare-repository'])
      return { ok: r.code === 0 && /true/.test(r.out), said: short(r.err || r.error, 80) }
    }
    {
      let a = Math.max(base.length + 14, 120)
      let b = limit ?? 400
      if (!named(a).ok) problem(`git --git-dir <a folder of ${a} characters> does not work`)
      else if (named(b).ok) measured(`git, told its git folder by name, works with a name of ${b} characters: no end found below what git init takes`)
      else {
        let said = ''
        while (b - a > 1) {
          const mid = Math.floor((a + b) / 2)
          const r = named(mid)
          if (r.ok) a = mid
          else {
            b = mid
            said = r.said
          }
        }
        measured(`git, told its git folder by name (as the tool tells it), works with a name of ${a} characters and not with one of ${b}: ${said}`)
      }
    }
    // a program started in a folder, as the pin check is started in the render checkout: how deep may it lie?
    const startsIn = (n) => {
      const p = ofLength(n, `start-${n}`)
      fs.mkdirSync(p, { recursive: true })
      const r = sh(process.execPath, ['-e', 'process.exit(0)'], { cwd: p })
      return { ok: r.code === 0, said: short(r.error || r.err, 80) }
    }
    {
      let a = Math.max(base.length + 14, 120)
      let b = 330
      if (!startsIn(a).ok) problem(`no program can be started in a folder of ${a} characters`)
      else if (startsIn(b).ok) measured(`a program can be started in a folder of ${b} characters: this machine sets no end to the depth here`)
      else {
        let said = ''
        while (b - a > 1) {
          const mid = Math.floor((a + b) / 2)
          const r = startsIn(mid)
          if (r.ok) a = mid
          else {
            b = mid
            said = r.said
          }
        }
        measured(`a program can be started in a folder of ${a} characters and not in one of ${b}: ${said}`)
      }
    }
    const origin = path.join(base, 'origin.git')
    const made = sh('git', ['init', '--quiet', '--bare', origin])
    if (made.code !== 0) return problem(`git init --bare ${origin}: code ${made.code}: ${short(made.err || made.error)}`)
    sh('git', ['--git-dir', origin, 'config', 'uploadpack.allowFilter', 'true'])
    const send = (film, clone, branch) => tool(['send', '--film', film, '--clone', clone, '--repo', origin, '--branch', branch, '--part-bytes', '1000', '--push-bytes', '2000', '--gap', '0', '--minutes', '0', '--author', AUTHOR, '--trailer', TRAILER], { cap: 600 })
    const films = [['Deep One.mp4', 3500], ['Deep Two.mp4', 300]]
    // the tool's own bounds for Windows, read from the tool itself
    const { WIN_GIT_MOST, WIN_START_MOST } = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'film-parts.mjs')).href)
    note(`  the tool's own bounds on Windows: a git folder of at most ${WIN_GIT_MOST} characters, a render checkout of at most ${WIN_START_MOST}`)
    /** One finding: it works, or it is refused with a code and a line of the tool's own, or it is a problem. */
    const say = (what, r, works, want) => {
      const refused = typeof r.code === 'number' && r.code > 1 && r.last && r.last.ok === false
      if (want === 'works' && !works) return problem(`${what}: was to work, and ended with code ${r.code} after ${r.seconds} s: ${short(r.err, 420)}`)
      if (typeof want === 'number' && r.code !== want) return problem(`${what}: was to be refused with code ${want}, and ended with code ${r.code} after ${r.seconds} s: ${short(r.err, 420)}`)
      if (works) measured(`${what}: works (code 0, ${r.seconds} s)`)
      else if (refused) measured(`${what}: refused with code ${r.code} after ${r.seconds} s: ${short(r.err, 420)}`)
      else problem(`${what}: code ${r.code} after ${r.seconds} s: ${short(r.err, 420)}`)
    }
    const sent = (r) => r.code === 0 && r.last?.state === 'DONE'
    // on another system than Windows the tool sets no bound: there every one of these works
    const refusal = WIN ? 2 : 'works'
    // 1. the render checkout deep, all else short
    let files
    let r
    let k = 0
    for (const [n, tag, want] of [[305, 'far beyond the bound', refusal], [WIN_START_MOST + 1, 'one character beyond the bound', refusal], [WIN_START_MOST, 'at the bound', 'works']]) {
      const film = ofLength(n, `film-${n}`)
      files = makeFilm(film, films)
      r = await send(film, path.join(base, `parts-f${++k}`), `film/deep-f${k}`)
      say(`send with the render checkout in a path of ${film.length} characters (${tag})`, r, sent(r), want)
    }
    // 2. the parts folder deep, all else short
    const shortFilm = path.join(base, 'film')
    files = makeFilm(shortFilm, films)
    // (since 1.4.0 the deepest git folder of a call lies under the parts folder: the tool's own folder, the folder of
    // the call by machine, process number and 8 hex, and in it the folder for the manifest that is read. The
    // process number of the call is not known here: one digit is taken for "beyond", seven for "within")
    const { HOST, SCRATCH_HOME } = await import(pathToFileURL(path.join(ROOT, 'tools', 'lib', 'film-parts.mjs')).href)
    const under = (digits) => 1 + SCRATCH_HOME.length + 1 + HOST.length + 1 + digits + 1 + 8 + 1 + 'film-parts-read'.length
    note(`  under a parts folder the deepest git folder of a call has ${under(1)} to ${under(7)} characters more (the machine's name has ${HOST.length})`)
    for (const [n, tag, want] of [[300, 'far beyond the bound', refusal], [WIN_GIT_MOST - under(1) + 1, 'its deepest git folder beyond the bound', refusal], [WIN_GIT_MOST - under(7), 'its deepest git folder within the bound', 'works']]) {
      const clone = ofLength(n, `parts-${n}`)
      fs.mkdirSync(path.dirname(clone), { recursive: true })
      r = await send(shortFilm, clone, `film/deep-${n}`)
      say(`send with the parts folder in a path of ${clone.length} characters (${tag})`, r, sent(r), want)
    }
    // a sending to read from, made with short paths
    r = await send(shortFilm, path.join(base, 'parts-0'), 'film/deep')
    if (!sent(r)) return problem(`send with short paths: code ${r.code}: ${r.err}`)
    const join = (out, scratch) => tool(['join', '--repo', origin, '--branch', 'film/deep', '--name', 'Deep One.mp4', '--out', out, ...(scratch ? ['--scratch', scratch] : [])], { cap: 600 })
    const whole = (r2, out) => r2.code === 0 && r2.last?.sha256 === files[0].sha256 && fs.statSync(out).size === files[0].bytes
    // 3. the target deep, the scratch place the machine's own
    let out = path.join(ofLength(300, 'out'), 'joined one.mp4')
    r = await join(out, null)
    say(`join into a path of ${out.length} characters, the scratch place the machine's own`, r, whole(r, out), 'works')
    // 4. the scratch place deep, the target short. The tool's own folder and a part's folder come on top of it.
    for (const [n, tag, want] of [[300, 'far beyond the bound', refusal], [WIN_GIT_MOST - 15, 'a part\'s folder in it beyond the bound', refusal], [WIN_GIT_MOST - 80, 'a part\'s folder in it within the bound', 'works']]) {
      const scratch = ofLength(n, `scratch-${n}`)
      out = path.join(base, `joined-${n}.mp4`)
      r = await join(out, scratch)
      say(`join with the scratch place in a path of ${scratch.length} characters (${tag})`, r, whole(r, out), want)
    }
    // 5. a scratch place that cannot be made: a file stands in its way
    const inTheWay = path.join(base, 'a file in the way')
    fs.writeFileSync(inTheWay, 'x')
    out = path.join(base, 'joined-in-the-way.mp4')
    r = await join(out, path.join(inTheWay, 'scratch'))
    say('join with a scratch place that cannot be made (a file stands in its way)', r, whole(r, out), 42)
  },

  /**
   * How git and all it started are ended on this machine: what the name git starts (Git for Windows puts a small
   * starter at cmd\\git.exe, which starts the real git), what node's own hold on that program ends of it, and how
   * long Windows' taskkill takes from its start to its end. The tool ends a tree by taskkill and never by node's
   * hold alone; these lines say what that choice rests on.
   */
  async tree() {
    note(`--- the end of git and all it started, ${new Date().toISOString()}`)
    const where = sh(WIN ? 'where' : 'which', ['git'])
    measured(`the name git gives first: ${short(where.out.split(/\r?\n/)[0], 200)}`)
    const count = () => {
      const g = gitPrograms()
      if (g.error) throw new Error(`the programs on the machine cannot be listed: ${g.error}`)
      return g.names.filter((n) => /^git/i.test(n)).length
    }
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const within = (p, ms) => Promise.race([p, wait(ms).then(() => false)])
    /** git that waits for words on its input: it runs until its input is closed. */
    const waiting = async () => {
      const child = spawn('git', ['hash-object', '--stdin'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
      child.on('error', () => {})
      child.stdin.on('error', () => {})
      child.stdout.resume()
      child.stderr.resume()
      const exited = new Promise((r) => child.once('exit', () => r(true)))
      const closed = new Promise((r) => child.once('close', () => r(true)))
      await wait(1500)
      return { child, exited, closed }
    }
    const before = count()
    // 1. what the name starts
    const a = await waiting()
    const during = count() - before
    measured(`node starts one program for the name git, and ${during} program(s) of git run for it${during > 1 ? ': a starter and the git it starts' : ''}`)
    // 2. node's own hold on the program it started, without taskkill
    a.child.kill()
    const exitSeen = await within(a.exited, 5000)
    await wait(500)
    const left = count() - before
    measured(`ended through node's own hold alone: node saw the end of what it had started: ${exitSeen}; program(s) of git running half a second later: ${left}${left > 0 ? ': the git that the starter had started runs on' : ''}`)
    a.child.stdin.end()
    const closedA = await within(a.closed, 10000)
    await wait(300)
    measured(`after its input was closed: its pipes are at their end: ${closedA}; program(s) of git left: ${count() - before}`)
    // 3. taskkill, as the tool calls it
    if (!WIN) return
    const TASKKILL = path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'taskkill.exe')
    const times = []
    for (let i = 0; i < 5; i++) {
      const b = await waiting()
      const t0 = Date.now()
      const k = spawn(TASKKILL, ['/pid', String(b.child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
      const code = await new Promise((r) => {
        k.once('error', () => r(-1))
        k.once('exit', (c) => r(c))
      })
      const t1 = Date.now()
      const closedB = await within(b.closed, 10000)
      const t2 = Date.now()
      times.push(`${t1 - t0} ms (code ${code}; the pipes of git at their end ${closedB ? `${t2 - t0} ms after the start of taskkill` : 'not within 10 s'})`)
      if (!closedB) b.child.stdin.end()
    }
    await wait(300)
    measured(`taskkill /T /F for git and all it started, from its start to its end, five times: ${times.join('; ')}. Program(s) of git left after: ${count() - before}`)
  },
}

const wanted = process.argv.slice(2)
for (const name of wanted) {
  try {
    if (!steps[name]) problem(`this proof has no step "${name}"`)
    else await steps[name]()
  } catch (e) {
    problem(`the step ${name} of the proof itself threw: ${short(e?.stack ?? e, 900)}`)
  }
}
process.exit(0)
