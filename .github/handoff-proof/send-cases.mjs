// The cases of the sending on the machine of a hosted run: the launcher tools/send-films.mjs with the sender itself,
// tools/film-parts.mjs, both as the run's own checkout has them.
//   node send-cases.mjs lay <folder>     lays the film of the cases and writes the line of the whole sending
//   node send-cases.mjs cases <folder>   runs the cases and writes one row for each into results.tsv
// A SUBSTITUTION OF THE PROOF, said in the notes too: the film of the cases is laid by this program, two files of
// random bytes with a record check.json of the shape the render's check writes and a stand in for the word pin of
// the render's tool; and the place of GitHub is a bare folder of this machine, one for each case. The launcher and
// the sender are the real ones. The job that sends by the page proves the film, the pin and GitHub.
// The cases: stop (the pin of another commit), no line of JSON (the word --version of the sender), new-clone (a
// folder for --clone that holds a file of another; a mark of another machine in the parts folder), wait (a second
// line while a first sender is at work), a call that runs out of time (a push that the receiving end holds), and a
// hard end of the launcher and of everything it started, after which the same line goes on.
// Every line carries --most-places 0, as the line of the page does, so a way that asks for a new place ends STOPPED
// (the case new-clone-stopped); the two cases that go on in a new place carry --most-places 3 and say so.
// The film is a checkout of git with a tracked file written at another hour than its index knows, and the stand in
// for the word pin runs a plain git status there, as the render's tool does. The SHA-256 of the index is read when
// the film is laid, before the cases and after them; last of all the same look at the pin, without the switch that
// the launcher gives every call, is the control.
import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const TOOLS = path.resolve(HERE, '..', '..', 'tools')
const CLI = path.join(TOOLS, 'send-films.mjs')
const WINDOWS = process.platform === 'win32'
const PIN = '0123456789abcdef0123456789abcdef01234567'
const BRANCH = 'film/4k-parts'
const NAMES = ['A Film - With Prompt.mp4', 'A Film - Without Prompt.mp4']
const SIZES = [6_300_000, 4_100_000]
const AUTHOR = 'Some One <some.one@example.invalid>'
const TRAILER = 'Co-authored-by: Another <another@example.invalid>'
const ROOM = '1024'
const OUT = process.env.PROOF_OUT ?? path.resolve('proof-out')
const [word, baseArg] = process.argv.slice(2)
const BASE = path.resolve(baseArg ?? 'send-cases')
const FILM = path.join(BASE, 'film')
const INDEX = path.join(FILM, '.git', 'index')

fs.mkdirSync(OUT, { recursive: true })
const add = (file, text) => fs.appendFileSync(path.join(OUT, file), `${text}\n`)
const note = (text) => {
  console.log(text)
  add('notes.txt', text)
}
const flat = (s) => String(s ?? '').replace(/[\r\n\t]+/g, ' ')
const row = (name, line, code, want, ok, calls, last) => add('results.tsv', [name, flat(line), code, want, ok ? 'yes' : 'no', calls, flat(last).slice(0, 600), ''].join('\t'))
const git = (dir, args, input) => {
  const r = spawnSync('git', args, { cwd: dir, input, encoding: 'utf8', windowsHide: true })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout
}
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const indexSha = () => {
  try {
    return sha(fs.readFileSync(INDEX))
  } catch {
    return 'not read'
  }
}
const lives = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e.code === 'EPERM'
  }
}
const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
/** Every file below a folder with its length and its SHA-256, as one text. */
const listing = (dir) => {
  const all = []
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else all.push(`${path.relative(dir, p)} ${fs.statSync(p).size} ${sha(fs.readFileSync(p))}`)
    }
  }
  walk(dir)
  return all.join('\n')
}
const digest = () => {
  const r = spawnSync(process.execPath, [CLI, 'digest'], { encoding: 'utf8', windowsHide: true })
  const d = r.stdout.trim()
  if (!/^[0-9a-f]{64}$/.test(d)) throw new Error(`the digest of the sender could not be read: ${r.stdout} ${r.stderr}`)
  return d
}

const PIN_STAND_IN = `import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
const args = process.argv.slice(2)
const answer = JSON.parse(fs.readFileSync(new URL('../pin-answer.json', import.meta.url), 'utf8'))
const expect = args[args.indexOf('--expect') + 1]
const status = spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8', windowsHide: true })
fs.appendFileSync(new URL('../../pin-saw.jsonl', import.meta.url), JSON.stringify({ locks: process.env.GIT_OPTIONAL_LOCKS ?? null, status: status.status, said: status.stdout }) + '\\n')
if (args[0] === 'pin' && answer.pass && expect === answer.pin) {
  console.log('PASS: the head is the pin ' + expect + ', engine ' + answer.engine)
  process.exit(0)
}
console.log('FAIL: the head is not the pin')
process.exit(1)
`

function layFilm() {
  fs.mkdirSync(path.join(FILM, 'tools'), { recursive: true })
  fs.mkdirSync(path.join(FILM, 'out', 'deliver'), { recursive: true })
  fs.mkdirSync(path.join(FILM, 'out', 'work', 'handoff'), { recursive: true })
  fs.writeFileSync(path.join(FILM, 'tools', 'handoff.mjs'), PIN_STAND_IN)
  fs.writeFileSync(path.join(FILM, 'pin-answer.json'), JSON.stringify({ pass: true, pin: PIN, engine: '62116dac6f36b935' }))
  const files = NAMES.map((name, i) => {
    const bytes = randomBytes(SIZES[i])
    const file = path.join(FILM, 'out', 'deliver', name)
    fs.writeFileSync(file, bytes)
    return { name, path: file, bytes: bytes.length, sha256: sha(bytes) }
  })
  fs.writeFileSync(path.join(FILM, 'out', 'work', 'handoff', 'check.json'), JSON.stringify({ pin: PIN, engine: '62116dac6f36b935', planSha256: 'f2af03666bd6ac307fce62e618dae395e2b28eab2a642dec1e8edd7ffdc1e5d8', verdict: 'PASS', files }, null, 1))
  // the folder of the film as a checkout of git, with one tracked file written at another hour than the index knows
  fs.writeFileSync(path.join(FILM, '.gitignore'), '/out/\n')
  git(FILM, ['init', '--quiet'])
  git(FILM, ['config', 'core.autocrlf', 'false'])
  git(FILM, ['add', '.gitignore', 'tools/handoff.mjs', 'pin-answer.json'])
  git(FILM, ['-c', 'user.name=Some One', '-c', 'user.email=some.one@example.invalid', 'commit', '--quiet', '-m', 'the film'])
  const hour = new Date('2020-01-02T03:04:05Z')
  fs.utimesSync(path.join(FILM, 'pin-answer.json'), hour, hour)
  fs.writeFileSync(path.join(BASE, 'index-laid.txt'), `${indexSha()}\n`)
}

/** One case: a bare folder that stands where GitHub stands, a parts folder and a record of its own. */
function place(name) {
  const dir = path.join(BASE, name)
  const origin = path.join(dir, 'origin.git')
  fs.mkdirSync(dir, { recursive: true })
  if (!fs.existsSync(origin)) {
    spawnSync('git', ['init', '--quiet', '--bare', origin], { windowsHide: true })
    git(origin, ['config', 'uploadpack.allowFilter', 'true'])
    const blob = git(origin, ['hash-object', '-w', '--stdin'], 'the page itself\n').trim()
    const tree = git(origin, ['mktree'], `100644 blob ${blob}\tREADME.md\n`).trim()
    git(origin, ['update-ref', 'refs/heads/main', git(origin, ['-c', 'user.name=Some One', '-c', 'user.email=some.one@example.invalid', 'commit-tree', tree, '-m', 'main']).trim()])
  }
  const clone = path.join(dir, 'parts')
  const record = path.join(dir, 'send', 'out', 'work', 'send-films')
  const line = (o = {}) => ['send', '--film', FILM, '--clone', o.clone ?? clone, '--repo', origin, '--branch', BRANCH, '--author', AUTHOR, '--trailer', TRAILER, '--pin', o.pin ?? PIN, '--names', NAMES.join('/'), '--part-bytes', '1000000', '--push-bytes', '3000000', '--gap', '0', ...(o.plain ? [] : ['--minutes', '7'])]
  const argv = (more, words, rec = record) => [CLI, 'run', '--sender-sha256', DIGEST, '--record', rec, '--room-mib', ROOM, ...(more.includes('--most-places') ? [] : ['--most-places', '0']), ...more, '--', ...words]
  const text = (more, words, rec = record) => ['node', ...argv(more, words, rec)].map((a) => (/[\s<>]/.test(a) ? `"${a}"` : a)).join(' ')
  /** The line as the page has it run: again while the launcher says GOES ON. */
  const go = (more, words, rec = record) => {
    let r
    let calls = 0
    do {
      const p = spawnSync(process.execPath, argv(more, words, rec), { timeout: 590_000, windowsHide: true })
      const out = (p.stdout ?? Buffer.alloc(0)).toString('utf8')
      const lines = out.split(/\r?\n/)
      if (lines[lines.length - 1] === '') lines.pop()
      r = { code: p.status, out, lines, last: lines.slice(-3), err: (p.stderr ?? Buffer.alloc(0)).toString('utf8') }
      calls++
    } while (r.code === 3 && calls < 20)
    return { ...r, calls, text: text(more, words, rec) }
  }
  const noted = (folder, rec = record) => {
    try {
      return fs.readFileSync(path.join(rec, folder, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    } catch {
      return []
    }
  }
  // the receiving end holds a push: a hook of the bare folder that writes its own number and then stays until a
  // file named release lies beside it, or until its seconds are over. Git for Windows starts the program that the
  // first line of a hook names by its last word, so the hook is a child of the receiving git like any other.
  const hold = (seconds) => {
    fs.mkdirSync(path.join(origin, 'hooks'), { recursive: true })
    fs.rmSync(path.join(origin, 'release'), { force: true })
    fs.rmSync(path.join(origin, 'hook.pid'), { force: true })
    const body = [
      "const fs = require('fs')",
      "fs.writeFileSync('hook.pid', String(process.pid) + '\\n')",
      `const until = Date.now() + ${seconds * 1000}`,
      "setInterval(() => { if (fs.existsSync('release') || Date.now() > until) process.exit(0) }, 200)",
    ].join('\n')
    fs.writeFileSync(path.join(origin, 'hooks', 'pre-receive'), `${WINDOWS ? '#!/bin/node' : '#!/usr/bin/env node'}\n${body}\n`, { mode: 0o755 })
  }
  const free = () => {
    fs.rmSync(path.join(origin, 'hooks', 'pre-receive'), { force: true })
    fs.writeFileSync(path.join(origin, 'release'), 'go on\n')
  }
  const hookPid = () => {
    try {
      return Number(fs.readFileSync(path.join(origin, 'hook.pid'), 'utf8'))
    } catch {
      return 0
    }
  }
  /** The receiver on this machine: sums, then each name joined, through the launcher with the same digest. */
  const receive = (manifestSha256, round, bad) => {
    const out = path.join(dir, `joined-${round}`)
    fs.mkdirSync(out, { recursive: true })
    const scratch = path.join(dir, `scratch-${round}`)
    const sums = go(['--round', String(round)], ['sums', '--repo', origin, '--branch', BRANCH, '--manifest-sha256', manifestSha256, '--scratch', scratch])
    if (sums.code !== 0) bad.push(`the receiver: sums ended with ${sums.code}: ${flat(sums.last[2])}`)
    for (const [i, name] of NAMES.entries()) {
      const j = go(['--round', String(round * 10 + i)], ['join', '--repo', origin, '--branch', BRANCH, '--name', name, '--out', path.join(out, name), '--manifest-sha256', manifestSha256, '--scratch', scratch])
      if (j.code !== 0) bad.push(`the receiver: join of ${name} ended with ${j.code}: ${flat(j.last[2])}`)
      else if (!fs.readFileSync(path.join(out, name)).equals(fs.readFileSync(path.join(FILM, 'out', 'deliver', name)))) bad.push(`the receiver: the joined ${name} is not the film byte for byte`)
    }
  }
  /** A line begun and not waited for: its end comes as a promise of its exit code and what it printed. */
  const begin = (more, words, rec = record) => {
    const child = spawn(process.execPath, argv(more, words, rec), { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, detached: !WINDOWS })
    let out = ''
    child.stdout.on('data', (d) => (out += d.toString('utf8')))
    const ended = new Promise((done) => child.on('close', (code) => done({ code, out })))
    return { child, ended }
  }
  return { dir, origin, clone, record, line, argv, text, go, begin, noted, hold, free, hookPid, receive }
}

/** Runs one case, catches what it throws, and writes its row and its notes. */
async function run(name, want, work) {
  const bad = []
  const said = []
  let r = { code: 'none', calls: 0, text: '', last: [] }
  try {
    r = (await work(bad, said)) ?? r
  } catch (e) {
    bad.push(`the case threw: ${flat(e.stack ?? e.message).slice(0, 500)}`)
  }
  if (String(r.code) !== String(want)) bad.push(`exit code ${r.code}, wanted ${want}`)
  for (const s of said) note(`MEASURED, ${name}: ${s}`)
  for (const b of bad) note(`PROBLEM: ${name}: ${b}`)
  if (bad.length && r.out) note(`${name}, what the last call of the line printed: ${flat(r.out).slice(-1500)}`)
  row(name, r.text, r.code, want, bad.length === 0, r.calls, (r.last ?? [])[2] ?? '')
}
const trees = (calls) => calls.map((c) => `call ${c.call}: ${c.found ?? `way ${c.way ?? 'none'}, exit ${c.exit}, ${c.seconds} s`}, ${c.tree?.seen?.length ?? 0} processes seen, ${c.tree?.ended?.length ?? 0} ended by the launcher, ${c.tree?.left?.length ?? 0} left`).join('; ')
const waitFor = async (what, ms) => {
  for (const until = Date.now() + ms; Date.now() < until; ) {
    if (what()) return true
    await sleep(100)
  }
  return what()
}

let DIGEST = ''
async function main() {
  DIGEST = digest()
  if (word === 'lay') {
    fs.mkdirSync(BASE, { recursive: true })
    layFilm()
    const p = place('whole')
    fs.writeFileSync(path.join(BASE, 'line.txt'), `${p.text([], p.line())}\n`)
    note(`MEASURED: the film of the cases is a checkout of git whose index, ${INDEX}, has the SHA-256 ${indexSha()} as laid. Its tracked file pin-answer.json was written at another hour than the index knows, so a git status that may write would write the index anew; the stand in for the word pin runs a plain git status there.`)
    note(`A SUBSTITUTION OF THE PROOF: the film of the cases is laid by this job in ${FILM}: two files of random bytes, ${SIZES.join(' and ')} bytes, a check.json of the shape the render's check writes, and a stand in for the word pin of the render's tool. The place of GitHub is a bare folder of this machine, one for each case. The launcher and the sender are those of the commit of this run, and the sender has the digest ${DIGEST}.`)
    return
  }
  if (word !== 'cases') throw new Error('the words are lay and cases')
  const atStart = indexSha()

  await run('case-whole-received', 0, async (bad, said) => {
    const p = place('whole')
    const last = JSON.parse(fs.readFileSync(path.join(p.record, 'send-1', 'last-line.json'), 'utf8'))
    p.receive(last.manifestSha256, 1, bad)
    const r = p.go(['--round', '1'], ['sums', '--repo', p.origin, '--branch', BRANCH, '--manifest-sha256', last.manifestSha256, '--scratch', path.join(p.dir, 'scratch-1')])
    said.push(`the receiver on this machine, through the launcher with the same digest, proved the sums and joined both names; each joined file is the film byte for byte: ${bad.length === 0}. ${trees(p.noted('send-1'))}`)
    return r
  })

  await run('case-stop', 4, async (bad, said) => {
    const p = place('stop')
    const words = p.line({ pin: 'f'.repeat(40) })
    const a = p.go([], words)
    let j = {}
    try {
      j = JSON.parse(a.last[1])
    } catch {}
    if (j.way !== 'stop' || j.ok !== false) bad.push(`the last line of JSON does not carry the way stop: ${flat(a.last[1]).slice(0, 300)}`)
    if (a.last[0] !== `SENDER EXIT CODE: ${j.code}`) bad.push(`the line above it is ${a.last[0]}`)
    if (!/^STOPPED: the sender says stop, after 1 call of the sender\. Nothing more is called\./.test(a.last[2] ?? '')) bad.push(`the last line is ${a.last[2]}`)
    const again = p.go([], words)
    if (again.last.join('\n') !== a.last.join('\n')) bad.push('the same line again did not print the same three lines')
    if (p.noted('send-1').length !== 1) bad.push(`${p.noted('send-1').length} calls of the sender in the record, 1 wanted`)
    if (fs.existsSync(path.join(p.origin, 'refs', 'heads', BRANCH))) bad.push('a branch of the parts was made')
    said.push(`the pin of another commit: the sender ended with ${j.code} and the way stop, the line ended STOPPED with 4 and called nothing more; the same line again printed the same end and made no call. ${trees(p.noted('send-1'))}`)
    return a
  })

  await run('case-no-json', 4, async (bad, said) => {
    const p = place('no-json')
    const a = p.go([], ['--version'])
    if (a.last[0] !== 'SENDER EXIT CODE: none' || a.last[1] !== 'SENDER LAST LINE: none' || !/^STOPPED: 3 calls running left no line of JSON, and the bound is 3, after 3 calls of the sender\./.test(a.last[2] ?? '')) bad.push(`the last three lines are ${flat(a.last.join(' | ')).slice(0, 400)}`)
    const calls = p.noted('version-1')
    if (calls.length !== 3 || calls.some((c) => c.lineOfJson !== false)) bad.push(`the record holds ${calls.length} calls, 3 without a line of JSON wanted`)
    said.push(`the word --version of the sender prints no line of JSON: the same call was made 3 times and then the line ended STOPPED with 4. ${trees(calls)}`)
    return a
  })

  await run('case-new-clone-file', 0, async (bad, said) => {
    const p = place('new-clone-file')
    fs.mkdirSync(p.clone, { recursive: true })
    fs.writeFileSync(path.join(p.clone, 'note.txt'), 'a note of the owner\n')
    const old = listing(p.clone)
    const a = p.go(['--most-places', '3'], p.line())
    const calls = p.noted('send-1')
    const value = path.join(`${p.clone}-2`, 'parts')
    if (calls[0]?.way !== 'new-clone' || calls[0]?.act !== 'place') bad.push(`the first call carried ${calls[0]?.way} and the launcher did ${calls[0]?.act}`)
    if (!a.out.includes(`PLACE: new-clone after call 1. New folder ${p.clone}-2; --clone is now ${value}. The old one stays as it is: ${p.clone}`)) bad.push('no line PLACE with the new folder beside the old one')
    if (!a.out.includes(`the parts folder on this disk: ${value}`)) bad.push('the end does not name the new parts folder')
    if (listing(p.clone) !== old) bad.push('the old folder is not as it was')
    if (a.code === 0) p.receive(JSON.parse(a.last[1]).manifestSha256, 1, bad)
    said.push(`with --most-places 3 in the place of the 0 of the page, a folder for --clone that holds a file of another: the sender carried new-clone, the launcher made ${p.clone}-2 by itself and went on in ${value}, the old folder is as it was, and the receiver joined both names byte for byte. ${trees(calls)}`)
    return a
  })

  await run('case-new-clone-mark', 0, async (bad, said) => {
    const p = place('new-clone-mark')
    const first = p.go([], p.line())
    if (first.code !== 0) bad.push(`the first sending ended with ${first.code}: ${flat(first.last[2])}`)
    const mark = path.join(p.clone, 'film-parts.at-work')
    if (fs.existsSync(mark)) bad.push('a mark stands after a sending that ended well')
    const text = 'othermachine 4242 2026-12-02T22:54:00.000Z\n'
    fs.writeFileSync(mark, text)
    const old = listing(p.clone)
    const a = p.go(['--round', '2', '--most-places', '3'], p.line())
    const calls = p.noted('send-2')
    if (calls[0]?.way !== 'new-clone' || calls[0]?.act !== 'place') bad.push(`the first call carried ${calls[0]?.way} and the launcher did ${calls[0]?.act}`)
    if (calls.at(-1)?.way !== 'done') bad.push(`the last call carried ${calls.at(-1)?.way}`)
    if (!a.out.includes(`the parts folder on this disk: ${path.join(`${p.clone}-2`, 'parts')}`)) bad.push('the end does not name the new parts folder')
    if (listing(p.clone) !== old || fs.readFileSync(mark, 'utf8') !== text) bad.push('the old folder or its mark is not as it was')
    said.push(`with --most-places 3 in the place of the 0 of the page, a mark of another machine in the parts folder, which nobody on this machine can prove dead: the sender carried new-clone, the launcher went on in a new folder beside the old one, and the old folder with its mark is as it was. ${trees(calls)}`)
    return a
  })

  await run('case-new-clone-stopped', 4, async (bad, said) => {
    const p = place('new-clone-stopped')
    fs.mkdirSync(p.clone, { recursive: true })
    fs.writeFileSync(path.join(p.clone, 'note.txt'), 'a note of the owner\n')
    const old = listing(p.clone)
    const a = p.go([], p.line())
    const calls = p.noted('send-1')
    let j = {}
    try {
      j = JSON.parse(a.last[1])
    } catch {}
    if (calls.length !== 1 || calls[0]?.way !== 'new-clone') bad.push(`the record holds ${calls.length} calls, the first with the way ${calls[0]?.way}; 1 call with the way new-clone wanted`)
    if (j.way !== 'new-clone') bad.push(`the last line of JSON does not carry the way new-clone: ${flat(a.last[1]).slice(0, 300)}`)
    if (a.last[0] !== `SENDER EXIT CODE: ${calls[0]?.exit}`) bad.push(`the line above it is ${a.last[0]}`)
    if (!/^STOPPED: the sender said new-clone 1 times, and the bound is 0 new places of a kind, after 1 call of the sender\./.test(a.last[2] ?? '')) bad.push(`the last line is ${a.last[2]}`)
    if (a.out.includes('PLACE: ')) bad.push('a line PLACE was printed')
    const beside = fs.readdirSync(p.dir).sort().join(', ')
    if (beside !== 'origin.git, parts, send') bad.push(`the folder of the case holds ${beside}; origin.git, parts and send wanted, and no new place`)
    if (listing(p.clone) !== old) bad.push('the old folder is not as it was')
    if (fs.existsSync(path.join(p.origin, 'refs', 'heads', BRANCH))) bad.push('a branch of the parts was made')
    const again = p.go([], p.line())
    if (again.last.join('\n') !== a.last.join('\n')) bad.push('the same line again did not print the same three lines')
    if (p.noted('send-1').length !== 1) bad.push(`${p.noted('send-1').length} calls of the sender in the record after the same line again, 1 wanted`)
    said.push(`the line as the page has it, with --most-places 0, and a folder for --clone that holds a file of another: the sender carried new-clone with the exit code ${calls[0]?.exit}, the line ended STOPPED with 4 after 1 call, made no folder (the folder of the case holds ${beside}) and left the old one as it was; the same line again printed the same end and made no call. ${trees(calls)}`)
    return a
  })

  await run('case-wait', 0, async (bad, said) => {
    const p = place('wait')
    p.hold(600)
    const first = p.begin(['--pause-seconds', '2'], p.line())
    const mark = path.join(p.clone, 'film-parts.at-work')
    const held = await waitFor(() => fs.existsSync(mark) && p.hookPid() > 0, 120_000)
    if (!fs.existsSync(mark)) bad.push('the first sender laid no mark in 120 s')
    if (!held) said.push('the receiving end did not hold the push of the first sender, so the second line may have met no sender at work')
    // the second line has a record of its own, as a second program on the PC would have none of the first
    const record = path.join(p.dir, 'send', 'out', 'work', 'second')
    const second = p.begin(['--pause-seconds', '2'], p.line(), record)
    // the push of the first is let go once the second has called twice and found the first at work both times
    await waitFor(() => p.noted('send-1', record).filter((c) => c.way === 'wait').length >= 2, 90_000)
    p.free()
    const a = await first.ended
    const b = await second.ended
    if (a.code !== 0 && a.code !== 3) bad.push(`the first line ended with ${a.code}`)
    if (b.code !== 0 && b.code !== 3) bad.push(`the second line ended with ${b.code}`)
    const calls = p.noted('send-1', record)
    if (calls[0]?.way !== 'wait' || calls[0]?.act !== 'pause') bad.push(`the first call of the second line carried ${calls[0]?.way} and the launcher did ${calls[0]?.act}`)
    if (!/^PAUSE: 2 s, as the value wait asks\.$/m.test(b.out.replace(/\r/g, ''))) bad.push('the second line printed no line PAUSE')
    // both lines end SENT, each by itself
    const one = p.go(['--pause-seconds', '2'], p.line())
    if (one.code !== 0) bad.push(`the first line, run until its end, ended with ${one.code}: ${flat(one.last[2])}`)
    const two = p.go(['--pause-seconds', '2'], p.line(), record)
    if (two.code === 0) p.receive(JSON.parse(two.last[1]).manifestSha256, 1, bad)
    said.push(`a second line while a first sender was at work in the same parts folder: its calls carried ${calls.map((c) => `${c.way} (exit ${c.exit})`).join(', ')}; it paused and called again until the first was through, and both lines ended SENT. ${trees(calls)}`)
    return two
  })

  await run('case-out-of-time', 0, async (bad, said) => {
    const p = place('out-of-time')
    p.hold(900)
    // the line without its --minutes: a call that the launcher ends after 40 s does not fit to 7 minutes of the sender
    const words = p.line({ plain: true })
    const a = p.go(['--call-seconds', '40', '--tree-seconds', '10', '--most-late', '1'], words)
    const [call] = p.noted('send-1')
    if (a.code !== 4 || !/^STOPPED: 1 calls running were ended at their time limit, and the bound is 1, after 1 call of the sender\./.test(a.last[2] ?? '')) bad.push(`the call that ran out of time ended the line with ${a.code}: ${flat(a.last[2])}`)
    if (!call || call.endedByTheLauncher !== true || call.lineOfJson !== false) bad.push(`the record of the call says endedByTheLauncher ${call?.endedByTheLauncher}, lineOfJson ${call?.lineOfJson}`)
    if (call?.tree?.left?.length) bad.push(`${call.tree.left.length} processes of the call were left alive`)
    const hook = p.hookPid()
    if (!hook) said.push('the receiving end was not reached before the call ran out of time, so the tree had no receiving end in it')
    else {
      if (lives(hook)) bad.push(`the process of the receiving end that held the push, ${hook}, still lives after the launcher ended the tree`)
      if (!(call?.tree?.ended ?? []).some((e) => e.pid === hook) && !(call?.tree?.seen ?? []).some((e) => e.pid === hook)) bad.push(`the launcher did not see the process of the receiving end, ${hook}, in the tree`)
    }
    for (const s of call?.tree?.seen ?? []) if (lives(s.pid)) bad.push(`process ${s.pid} (${s.name}) of the tree still lives`)
    said.push(`a push that the receiving end held: the launcher ended the call at its limit of 40 s with its whole tree, ${(call?.tree?.ended ?? []).map((e) => e.name).join(', ')}; the process of the receiving end was ${hook || 'not there'} and lives no more: ${hook ? !lives(hook) : 'not measured'}. ${trees(p.noted('send-1'))}`)
    // the way on: the same line, in a round of its own because the end above stands
    p.free()
    const b = p.go(['--round', '2'], words)
    if (b.code === 0) p.receive(JSON.parse(b.last[1]).manifestSha256, 1, bad)
    said.push(`after it the same line, in a round of its own, sent both films: ${trees(p.noted('send-2'))}`)
    return b
  })

  await run('case-hard-end', 0, async (bad, said) => {
    const p = place('hard-end')
    p.hold(900)
    const first = p.begin([], p.line())
    const mark = path.join(p.clone, 'film-parts.at-work')
    const held = await waitFor(() => fs.existsSync(mark) && p.hookPid() > 0, 120_000)
    if (!fs.existsSync(mark)) bad.push('the sender laid no mark in 120 s')
    const hook = p.hookPid()
    // a hard end of the launcher and of everything below it, as the end of a session or of the machine's power is
    if (WINDOWS) spawnSync('taskkill', ['/PID', String(first.child.pid), '/T', '/F'], { windowsHide: true })
    else {
      // on Linux the sender runs in a group of its own, so every process is ended by its number
      const below = (pid) => spawnSync('pgrep', ['-P', String(pid)], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).map(Number)
      const all = [first.child.pid]
      for (let i = 0; i < all.length; i++) all.push(...below(all[i]))
      if (hook) all.push(hook)
      for (const pid of all) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {}
      }
    }
    await first.ended
    await sleep(1500)
    const left = fs.existsSync(mark)
    p.free()
    const a = p.go([], p.line())
    const calls = p.noted('send-1')
    if (a.code === 0) p.receive(JSON.parse(a.last[1]).manifestSha256, 1, bad)
    said.push(`a hard end of the launcher with everything below it while the receiving end held a push (the receiving end was reached: ${held}): the mark of the sender was left in the parts folder: ${left}. The same line again ended with ${a.code}; the record says: ${calls.map((c) => c.found ?? `${c.way} (exit ${c.exit})`).join(', ')}. ${trees(calls.filter((c) => c.tree))}`)
    return a
  })

  await run('case-index-kept', 0, async (bad, said) => {
    let laid = 'not read'
    try {
      laid = fs.readFileSync(path.join(BASE, 'index-laid.txt'), 'utf8').trim()
    } catch {}
    const atEnd = indexSha()
    let saw = []
    try {
      saw = fs.readFileSync(path.join(BASE, 'pin-saw.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    } catch {}
    if (!/^[0-9a-f]{64}$/.test(laid)) bad.push(`the SHA-256 of the index as the film was laid could not be read: ${laid}`)
    if (atStart !== laid) bad.push(`the index was written anew by the whole sending: SHA-256 ${laid} as laid, ${atStart} before the cases`)
    if (atEnd !== laid) bad.push(`the index was written anew by the cases: SHA-256 ${laid} as laid, ${atEnd} after them`)
    if (!saw.length) bad.push('no look at the pin was written down, so no git status ran below the launcher')
    const other = saw.filter((s) => s.locks !== '0' || s.status !== 0)
    if (other.length) bad.push(`${other.length} of ${saw.length} looks at the pin ran without GIT_OPTIONAL_LOCKS 0 or with a git status that failed: ${flat(JSON.stringify(other[0])).slice(0, 300)}`)
    // the control, last of all because it writes: the same look at the pin, called as the sender calls it, without the switch
    const env = { ...process.env }
    for (const k of Object.keys(env)) if (k.toUpperCase() === 'GIT_OPTIONAL_LOCKS') delete env[k]
    const c = spawnSync(process.execPath, ['tools/handoff.mjs', 'pin', '--expect', PIN], { cwd: FILM, env, encoding: 'utf8', windowsHide: true })
    const control = indexSha()
    if (c.status !== 0) bad.push(`the control, the look at the pin without the switch, ended with ${c.status}: ${flat(`${c.stdout} ${c.stderr}`).slice(0, 300)}`)
    if (control === laid) bad.push('the control did not write the index anew, so the equal sums above prove nothing of the switch')
    said.push(`the index of the checkout of the film, ${INDEX}: SHA-256 ${laid} as the film was laid, ${atStart} after the whole sending and before the cases, ${atEnd} after the cases; ${saw.length} looks at the pin ran below the launcher, each a plain git status, with GIT_OPTIONAL_LOCKS ${[...new Set(saw.map((s) => String(s.locks)))].join(' and ')}. The control, the same look without the switch and outside the launcher, left the index with ${control}`)
    return { code: 0, calls: saw.length, text: `git status --porcelain in ${FILM}, below every call of the sender, and once without the switch of the launcher`, last: ['', '', ''] }
  })
}

main().catch((e) => {
  note(`PROBLEM: the cases of the sending could not run: ${flat(e.stack ?? e.message).slice(0, 600)}`)
  process.exitCode = 1
})
