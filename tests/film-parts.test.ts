// FILM PARTS, proven without a network: a bare repository on the disk stands in for GitHub, and a small film folder
// with a stand in for `node tools/handoff.mjs pin` and a check.json of the design's shape stands in for the render
// checkout. The real handoff tool is not on this branch; what of it is taken as STATED stands in the stand in below.
import { afterAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash, randomBytes } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { fileURLToPath, pathToFileURL } from 'node:url'
import http from 'node:http'
import * as P from '../tools/lib/film-parts.mjs'

const TOOL = fileURLToPath(new URL('../tools/film-parts.mjs', import.meta.url))
const LIB = fileURLToPath(new URL('../tools/lib/film-parts.mjs', import.meta.url))
const BRANCH = 'film/4k-parts'
const PIN = '0123456789abcdef0123456789abcdef01234567'
const ENGINE = '62116dac6f36b935'
const PLAN = 'f2af03666bd6ac307fce62e618dae395e2b28eab2a642dec1e8edd7ffdc1e5d8'
const PART = 1000

// every test here starts git many times over; on a slow disk that takes its time
vi.setConfig({ testTimeout: 240_000 })

const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')
const roots: string[] = []
const room = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'film-parts-test-'))
  roots.push(dir)
  return dir
}
afterAll(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
})

/**
 * What lies in a home folder that was empty before a call, by its paths from that folder. The tool lays nothing
 * there. On Windows the system's PowerShell, which the tool starts to read the hour of a process, writes into
 * the folder AppData there at each of its starts: that one name is PowerShell's. Every other name is one too many.
 */
function laidInHome(home: string): { all: string[]; notOfTheSystem: string[] } {
  const all: string[] = []
  const walk = (dir: string, rel: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name
      all.push(r)
      if (e.isDirectory()) walk(path.join(dir, e.name), r)
    }
  }
  walk(home, '')
  return { all, notOfTheSystem: fs.readdirSync(home).filter((n) => !(process.platform === 'win32' && n === 'AppData')) }
}

/** git by a list of arguments, in a git folder, for the tests' own preparations and readings. */
function g(gitDir: string, args: string[], input?: Buffer | string): string {
  const who = { GIT_AUTHOR_NAME: 'test', GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'test', GIT_COMMITTER_EMAIL: 'test@example.invalid' }
  const r = spawnSync('git', ['--git-dir', gitDir, ...args], { input, env: { ...process.env, ...who, GIT_NO_LAZY_FETCH: '1' }, maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.toString('utf8')
}
const gBytes = (gitDir: string, args: string[]): Buffer => {
  const r = spawnSync('git', ['--git-dir', gitDir, ...args], { maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout
}

/** The stand in for GitHub: a bare repository that knows the filter, with other branches and a tag that are not ours. */
function makeOrigin(root: string, name = 'origin.git'): string {
  const dir = path.join(root, name)
  spawnSync('git', ['init', '--quiet', '--bare', dir])
  g(dir, ['config', 'uploadpack.allowFilter', 'true'])
  for (const [ref, text] of [
    ['refs/heads/main', 'the page itself\n'],
    ['refs/heads/other/work', 'work of another builder\n'],
    ['refs/tags/v1', 'a tag\n'],
  ]) {
    const blob = g(dir, ['hash-object', '-w', '--stdin'], text).trim()
    const tree = g(dir, ['mktree'], `100644 blob ${blob}\tREADME.md\n`).trim()
    g(dir, ['update-ref', ref, g(dir, ['commit-tree', tree, '-m', ref]).trim()])
  }
  return dir
}
const headOf = (origin: string, branch = BRANCH): string | null => {
  const r = spawnSync('git', ['--git-dir', origin, 'rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])
  return r.status === 0 ? r.stdout.toString('utf8').trim() : null
}
const commitsOf = (origin: string, branch = BRANCH) => g(origin, ['rev-list', '--reverse', `refs/heads/${branch}`]).split('\n').filter(Boolean)
/** path -> git name, for one commit. */
function treeAt(origin: string, commit: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const entry of g(origin, ['ls-tree', '-r', '-z', commit]).split('\0')) {
    if (!entry) continue
    const tab = entry.indexOf('\t')
    map.set(entry.slice(tab + 1), entry.slice(0, tab).split(' ')[2])
  }
  return map
}
/** path -> bytes of the branch's head. */
function readBranch(origin: string, branch = BRANCH): Map<string, Buffer> {
  const files = new Map<string, Buffer>()
  for (const [p, oid] of treeAt(origin, `refs/heads/${branch}`)) files.set(p, gBytes(origin, ['cat-file', 'blob', oid]))
  return files
}
function writeTree(origin: string, files: Map<string, string>): string {
  const lines: string[] = []
  const dirs = new Map<string, Map<string, string>>()
  for (const [p, oid] of files) {
    const i = p.indexOf('/')
    if (i < 0) lines.push(`100644 blob ${oid}\t${p}`)
    else {
      const d = p.slice(0, i)
      if (!dirs.has(d)) dirs.set(d, new Map())
      dirs.get(d)!.set(p.slice(i + 1), oid)
    }
  }
  for (const [d, sub] of dirs) lines.push(`040000 tree ${writeTree(origin, sub)}\t${d}`)
  return g(origin, ['mktree'], lines.join('\n') + '\n').trim()
}
/** A new head of the branch with these files: how a test puts a wrong sending on origin. */
function writeBranch(origin: string, files: Map<string, Buffer>, branch = BRANCH): string {
  const oids = new Map<string, string>()
  for (const [p, bytes] of files) oids.set(p, g(origin, ['hash-object', '-w', '--stdin'], bytes).trim())
  const parent = headOf(origin, branch)
  const commit = g(origin, ['commit-tree', writeTree(origin, oids), ...(parent ? ['-p', parent] : []), '-m', 'changed by a test']).trim()
  g(origin, ['update-ref', `refs/heads/${branch}`, commit])
  return commit
}
/** The manifest of the branch, changed by a test, written back with a finished mark that names it. */
function changeManifest(files: Map<string, Buffer>, change: (m: any) => void) {
  const m = JSON.parse(files.get(P.MANIFEST_PATH)!.toString('utf8'))
  change(m)
  const bytes = P.manifestBytes(m)
  files.set(P.MANIFEST_PATH, bytes)
  if (files.has(P.DONE_PATH)) files.set(P.DONE_PATH, P.doneBytes(m, sha256(bytes)))
}

const STAND_IN = `// the stand in for tools/handoff.mjs: the word pin alone, as the design states it
import fs from 'node:fs'
const args = process.argv.slice(2)
const answer = JSON.parse(fs.readFileSync(new URL('../pin-answer.json', import.meta.url), 'utf8'))
fs.appendFileSync(new URL('../pin-calls.log', import.meta.url), args.join(' ') + '\\n')
const expect = args[args.indexOf('--expect') + 1]
if (args[0] === 'pin' && answer.pass && expect === answer.pin) {
  console.log('some line before the verdict')
  console.log('PASS: the head is the pin ' + expect + ', engine ' + answer.engine)
  process.exit(0)
}
console.log('FAIL: ' + (answer.why ?? 'the head is not the pin'))
process.exit(1)
`
type Film = { film: string; files: Map<string, Buffer>; check: any; checkFile: string }
/** The stand in for the render checkout: the films, check.json of the design's shape, and the pin word. */
function makeFilm(root: string, films: Record<string, Buffer>, name = 'film'): Film {
  const film = path.join(root, name)
  fs.mkdirSync(path.join(film, 'tools'), { recursive: true })
  fs.mkdirSync(path.join(film, 'out', 'deliver'), { recursive: true })
  fs.mkdirSync(path.join(film, 'out', 'work', 'handoff'), { recursive: true })
  fs.writeFileSync(path.join(film, 'tools', 'handoff.mjs'), STAND_IN)
  fs.writeFileSync(path.join(film, 'pin-answer.json'), JSON.stringify({ pass: true, pin: PIN, engine: ENGINE }))
  const files = new Map<string, Buffer>()
  const list = []
  for (const [n, bytes] of Object.entries(films)) {
    fs.writeFileSync(path.join(film, 'out', 'deliver', n), bytes)
    files.set(n, bytes)
    // one path relative to the checkout and one absolute: both are read
    list.push({ name: n, path: list.length % 2 ? path.join(film, 'out', 'deliver', n) : `out/deliver/${n}`, bytes: bytes.length, sha256: sha256(bytes) })
  }
  const check = { pin: PIN, engine: ENGINE, planSha256: PLAN, verdict: 'PASS', files: list }
  const checkFile = path.join(film, 'out', 'work', 'handoff', 'check.json')
  fs.writeFileSync(checkFile, JSON.stringify(check, null, 1))
  return { film, files, check, checkFile }
}
const pinCalls = (film: string) => (fs.existsSync(path.join(film, 'pin-calls.log')) ? fs.readFileSync(path.join(film, 'pin-calls.log'), 'utf8').split('\n').filter(Boolean) : [])

type Git = (args: string[], o?: any) => Promise<{ code: number; stdout: Buffer; stderr: string; stalled: boolean; missing: boolean }>
/** The word of git in a list of arguments (after -c x and -C x). */
function word(args: string[]): string {
  let i = 0
  while (i < args.length && (args[i] === '-c' || args[i] === '-C')) i += 2
  return args[i]
}
const gitFails = (stderr: string) => Promise.resolve({ code: 128, stdout: Buffer.alloc(0), stderr, stalled: false, missing: false })
/** git as it is, with every call written down; `on` may answer in its place (a push that fails, a call that dies). */
function watched(on?: (w: string, args: string[], n: number, o: any) => ReturnType<Git> | undefined) {
  const calls: string[][] = []
  const count = new Map<string, number>()
  const git: Git = (args, o) => {
    const w = word(args)
    calls.push(args)
    count.set(w, (count.get(w) ?? 0) + 1)
    return on?.(w, args, count.get(w)!, o) ?? P.runGit(args, o)
  }
  return { git, calls, words: () => new Set(calls.map(word)), of: (w: string) => calls.filter((a) => word(a) === w) }
}
/** send as the tests call it: small parts, two to a push, no waiting. */
function sendIt(f: Film, origin: string, clone: string, more: Record<string, unknown> = {}) {
  const lines: string[] = []
  const sleeps: number[] = []
  const run = P.send({ film: f.film, clone, repo: origin, branch: BRANCH, partBytes: PART, pushBytes: 2 * PART, gap: 0, wait: 1, minutes: 0, sleep: async (ms: number) => void sleeps.push(ms), log: (l: string) => lines.push(l), ...more })
  return { run, lines, sleeps }
}
/** The shell that the tool writes its line for on this system, by the name it gives it. */
const SHELL_HERE = process.platform === 'win32' ? 'PowerShell' : 'sh'
/**
 * A line as the tool writes one that can be run as it stands, written here by the test itself: node, the word and
 * a switch as they are; a value between single quotes (PowerShell on Windows: every value, the quote twice; sh
 * elsewhere: a plain value as it is, the quote as '\'').
 */
const oneLine = (words: string[]) =>
  words
    .map((v, i) => {
      if (i === 0 || i === 2 || /^--[a-z0-9-]+$/.test(v)) return v
      if (process.platform === 'win32') return `'${v.replace(/'/g, "''")}'`
      return /^[A-Za-z0-9_.:\/][A-Za-z0-9_.:\/-]*$/.test(v) ? v : `'${v.replace(/'/g, "'\\''")}'`
    })
    .join(' ')
/** One value as it stands in such a line. */
const valueIn = (v: string) => oneLine(['node', v]).slice('node '.length)
/**
 * The words of a refusal without the way on as a typed value and as one line; that line (null where the words
 * give none), the shell it is written for, and the name of the field that carries the new value.
 */
const cut = (e: { message: string }) => {
  const at = e.message.indexOf('. The new value stands in the field ')
  if (at < 0) return { words: e.message, next: null as string | null, shell: null as string | null, field: null as string | null }
  const m = /^\. The new value stands in the field (newOut|newScratch)\. As one line for (PowerShell|sh|bash): (.*)$/s.exec(e.message.slice(at))
  return { words: e.message.slice(0, at), next: m ? m[3] : null, shell: m ? m[2] : null, field: /^\. The new value stands in the field (newOut|newScratch)/.exec(e.message.slice(at))?.[1] ?? null }
}
/**
 * ONE LINE, RUN AS IT STANDS IN THE SHELL IT IS WRITTEN FOR, as a user hands it over. sh and bash take it by -c.
 * PowerShell takes it as an encoded command, so that not one sign of it is changed on the way: Windows
 * PowerShell 5.1 by its whole path, and PowerShell 7 too where the machine has it. The second line hands on the
 * code with which the tool ended. (Only tests start a shell, because that is what they prove. The tool never does.)
 */
function runLine(line: string, shell: string, before: () => void = () => {}) {
  const most = { encoding: 'utf8' as const, maxBuffer: 64 * 1024 * 1024, input: '', windowsHide: true }
  const run = (name: string, file: string, args: string[]) => {
    before()
    const r = spawnSync(file, args, most)
    let last: any = null
    try {
      last = JSON.parse(String(r.stdout).split('\n').filter(Boolean).at(-1) ?? '')
    } catch {
      last = null
    }
    return { shell: name, code: r.status, last, out: String(r.stdout), err: String(r.stderr) }
  }
  if (shell !== 'PowerShell') return [run(shell, shell, ['-c', line])]
  const coded = Buffer.from(`${line}\nexit $LASTEXITCODE`, 'utf16le').toString('base64')
  const how = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', coded]
  const five = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const ran = [run('Windows PowerShell 5.1', five, how)]
  if (spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], most).status === 0) ran.push(run('PowerShell 7', 'pwsh', how))
  return ran
}

async function refused(run: Promise<unknown>): Promise<InstanceType<typeof P.PartsError>> {
  try {
    await run
  } catch (e) {
    if (e instanceof P.PartsError) return e
    throw e
  }
  throw new Error('nothing was refused')
}
/** Every git folder under a folder, with its refs and the names of all it holds. */
function gitFolders(dir: string): { dir: string; refs: string[]; objects: string[] }[] {
  const found: { dir: string; refs: string[]; objects: string[] }[] = []
  const walk = (d: string) => {
    if (fs.existsSync(path.join(d, 'HEAD')) && fs.existsSync(path.join(d, 'objects'))) {
      const list = (args: string[]) => g(d, args).split('\n').filter(Boolean)
      found.push({ dir: d, refs: list(['for-each-ref', '--format=%(refname)']), objects: list(['cat-file', '--batch-all-objects', '--batch-check']).map((l) => l.split(' ')[0]) })
      return
    }
    for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) walk(path.join(d, e.name))
  }
  walk(dir)
  return found
}
/**
 * A LOOK INTO THE GIT FOLDER OF A CALL OF SEND. Every call makes a git folder of its own and takes it away at its
 * end, so nothing can be looked at there afterwards. This is git as it is (or as `inner` gives it), with a look
 * into that folder after each of the call's steps: where it lies, its names, and all that it holds. What the last
 * look saw is what stood there when the call ended.
 */
function lookedInto(inner: Git = P.runGit) {
  let last: { dir: string; refs: string[]; objects: string[] } | null = null
  const git: Git = async (args, o) => {
    const r = await inner(args, o)
    const dir = o?.gitDir
    if (dir && path.basename(dir) !== 'film-parts-read' && fs.existsSync(path.join(dir, 'HEAD'))) last = gitFolders(dir).find((x) => x.dir === dir) ?? last
    return r
  }
  return {
    git,
    atTheEnd: () => {
      if (!last) throw new Error('the call made no git folder')
      return last
    },
  }
}
const allOf = (origin: string, ref: string) => new Set(g(origin, ['rev-list', '--objects', ref]).split('\n').filter(Boolean).map((l) => l.split(' ')[0]))
/** Every file under a folder with its size and sum: to see that nothing in it changed. */
function picture(dir: string): string {
  const out: string[] = []
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = path.join(d, e.name)
      if (e.isDirectory()) walk(p)
      else out.push(`${path.relative(dir, p)} ${fs.statSync(p).size} ${sha256(fs.readFileSync(p))}`)
    }
  }
  walk(dir)
  return out.join('\n')
}
function cli(args: string[], cwd?: string) {
  const r = spawnSync(process.execPath, [TOOL, ...args], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const lines = r.stdout.split('\n').filter(Boolean)
  let last: any = null
  try {
    last = JSON.parse(lines.at(-1) ?? '')
  } catch {
    last = null
  }
  return { code: r.status, out: r.stdout, err: r.stderr, lines, last }
}

/**
 * THE NUMBER OF A PROGRAM, AS A FILE HOLDS IT. The programs that stand in here write their number into a file, and
 * a test reads it there to look for them and to end them. A file that is read in the moment it is made can be
 * empty, and Number('') is 0: a signal to 0 goes to the group of the one who sends it, so a test would have ended
 * the run it is part of. MEASURED on the hosted Linux machine, busy (six at a time beside six busy loops, four
 * processors): a file written in one go and read as soon as it was there was empty at 154 of 1,200 reads; written
 * beside its name and then given the name, at 0 of 1,200. Twice a run of these tests ended there in this way.
 * So three things hold together: the number is written whole (WHOLE), it is taken only where the file holds a
 * number of a program and nothing else (numberIn), and nothing is ended by a number that is none (endNow).
 */
/**
 * For a program that stands in (the text of a function of its own): a file is there under its name only with all
 * of its text. Windows may refuse the step that gives the name for a moment, while another program (a scanner,
 * an indexer) holds the file that was just written: EPERM, EBUSY or EACCES. The step is tried again with the
 * tool's own patience. A refusal that lasts is thrown on: the program ends, and the test that waits for it says so.
 */
const WHOLE = [
  `const whole = (file, text) => {`,
  `  fs.writeFileSync(file + '.part', text)`,
  `  for (const wait of ${JSON.stringify([...P.PATIENCE_MS, 0])}) {`,
  `    try {`,
  `      return fs.renameSync(file + '.part', file)`,
  `    } catch (e) {`,
  `      if (!wait || !['EPERM', 'EBUSY', 'EACCES'].includes(e?.code)) throw e`,
  `      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait)`,
  `    }`,
  `  }`,
  `}`,
].join('\n')
/** The number of a program that a file holds: digits of a whole number above 1 and nothing else. Null for anything else, and for no file. */
function numberIn(file: string): number | null {
  let text: string
  try {
    text = fs.readFileSync(file, 'utf8')
  } catch {
    return null
  }
  const n = /^[1-9][0-9]*$/.test(text) ? Number(text) : 0
  return Number.isSafeInteger(n) && n > 1 ? n : null
}
/** Ends a program of a test by its number, where that is a number of a program: never 0 (the sender's own group), never a group, never 1. */
function endNow(pid: number, send: (pid: number, name: string) => unknown = (n, name) => process.kill(n, name)) {
  if (!Number.isSafeInteger(pid) || pid <= 1) return
  try {
    send(pid, 'SIGKILL')
  } catch {
    // gone already
  }
}
/**
 * A hook of the stand in for GitHub that holds every push: it writes down its process number and waits. It is a
 * line of sh that starts this node, so that it runs alike where git brings its own sh (Windows).
 */
function holdPushes(origin: string, seconds: number, code = 0) {
  fs.mkdirSync(path.join(origin, 'hooks'), { recursive: true })
  fs.writeFileSync(path.join(origin, 'hooks', 'hold.mjs'), `import fs from 'node:fs'\n${WHOLE}\nwhole('hook.pid', String(process.pid))\nsetTimeout(() => process.exit(${code}), ${seconds * 1000})\n`)
  fs.writeFileSync(path.join(origin, 'hooks', 'pre-receive'), `#!/bin/sh\nexec "${process.execPath.replace(/\\/g, '/')}" hooks/hold.mjs\n`, { mode: 0o755 })
}
const hookPid = (origin: string) => numberIn(path.join(origin, 'hook.pid'))
/** Whether a process is gone: not there, or ended and only not yet taken off the list by its parent (Linux says Z). */
function gone(pid: number): boolean {
  try {
    process.kill(pid, 0)
  } catch (e: any) {
    return e.code === 'ESRCH'
  }
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8')
    return stat.slice(stat.lastIndexOf(')') + 2, stat.lastIndexOf(')') + 3) === 'Z'
  } catch {
    return false
  }
}
async function goneWithin(pid: number, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (gone(pid)) return true
    await new Promise((r) => setTimeout(r, 50))
  }
  return gone(pid)
}

/**
 * A stand in for a server that wants a sign in: every request is answered 401. It notes what it was asked and what
 * sign in came with it. While it stands, git reads no setting of this machine or of its user but the file `settings`.
 */
async function refusingServer(root: string, settings = '') {
  const seen: { url: string; auth: string | undefined }[] = []
  const server = http.createServer((req, res) => {
    seen.push({ url: req.url ?? '', auth: req.headers.authorization })
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="film-parts test"', Connection: 'close' })
    res.end('sign in\n')
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const file = path.join(root, `settings-${seen.length}-${Date.now()}.gitconfig`)
  fs.writeFileSync(file, settings)
  const before = { global: process.env.GIT_CONFIG_GLOBAL, system: process.env.GIT_CONFIG_NOSYSTEM }
  process.env.GIT_CONFIG_GLOBAL = file
  process.env.GIT_CONFIG_NOSYSTEM = '1'
  const close = async () => {
    for (const [k, v] of [['GIT_CONFIG_GLOBAL', before.global], ['GIT_CONFIG_NOSYSTEM', before.system]] as const) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    server.closeAllConnections()
    await new Promise((r) => server.close(r))
  }
  const port = (server.address() as any).port as number
  /** One more setting of the machine, as git itself writes it. */
  const set = (key: string, value: string) => {
    const r = spawnSync('git', ['config', '--file', file, '--add', key, value])
    if (r.status !== 0) throw new Error(`git config: ${r.stderr}`)
  }
  // The tool itself takes no address in the clear (http). This stand in for a server speaks no other way, so the
  // tests that need its answers hand the tool, through the seams of the library alone, the leave for it.
  const http_ = { ways: ['file', 'http'], git: ((args, o) => P.runGit(args, { ...o, env: { ...(o?.env ?? {}), GIT_ALLOW_PROTOCOL: 'file:http' } })) as Git }
  return { address: `http://127.0.0.1:${port}/films.git`, host: `127.0.0.1:${port}`, seen, set, close, http: http_ }
}

// the three shapes a film can have against the part size: some parts and a rest, less than one part, whole parts alone
const THREE = () => ({
  'Snow Globe - With Prompt - 3840x2160.mp4': randomBytes(3 * PART + 500),
  'Snow Globe - Without Prompt - 3840x2160.mp4': randomBytes(300),
  'Exactly Three Parts.mp4': randomBytes(3 * PART),
})
/** A finished sending of the three films on a fresh origin. */
async function sentThree() {
  const root = room()
  const origin = makeOrigin(root)
  const f = makeFilm(root, THREE())
  const clone = path.join(root, 'parts')
  const s = sendIt(f, origin, clone)
  const result = await s.run
  return { root, origin, f, clone, result, lines: s.lines }
}
let shared: ReturnType<typeof sentThree> | null = null
/** One finished sending, made once for the tests that only read it. */
const theSending = () => (shared ??= sentThree())
function copyFolder(from: string, to: string) {
  fs.mkdirSync(to, { recursive: true })
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.isDirectory()) copyFolder(path.join(from, e.name), path.join(to, e.name))
    else fs.copyFileSync(path.join(from, e.name), path.join(to, e.name))
  }
}
/** That sending on an origin of the test's own, which it may change, in a folder of its own. */
async function ownOrigin() {
  const base = await theSending()
  const root = room()
  const origin = path.join(root, 'origin.git')
  copyFolder(base.origin, origin)
  return { root, origin, f: base.f, clone: base.clone, result: base.result }
}

describe('film-parts: the tool itself', () => {
  it('imports nothing but node built ins and starts no program through a shell; beside git and this node it starts three programs of the system, each by its whole path: taskkill on Windows, and to read the hour at which a process began PowerShell on Windows and ps on macOS', () => {
    const lib = fs.readFileSync(LIB, 'utf8')
    const tool = fs.readFileSync(TOOL, 'utf8')
    const imports = (text: string) => [...text.matchAll(/^\s*import\s[^'"]*['"]([^'"]+)['"]/gm), ...text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]/g), ...text.matchAll(/\brequire\(\s*['"]([^'"]+)['"]/g)].map((m) => m[1])
    expect(imports(lib).length).toBeGreaterThan(3)
    for (const name of imports(lib)) expect(name).toMatch(/^node:/)
    // the command imports its own library and, of node's built ins, the one that writes the last line of a call
    // that a signal ends; nothing else
    expect(imports(tool)).toEqual(['node:fs', './lib/film-parts.mjs'])
    for (const text of [lib, tool]) {
      expect(text).not.toMatch(/shell\s*:\s*true/)
      expect(text).not.toMatch(/\b(execSync|execFileSync|execFile|fork)\b/)
      expect(text).not.toMatch(/symlink/i)
      expect(text).not.toMatch(/['"`](split|cat|dd|sha256sum|shasum|certutil)['"`]/)
      expect(text).not.toMatch(/\blfs\b(?! is not used)/i)
    }
    // of node:child_process it takes spawn, and spawnSync for one program (below). One place starts programs for
    // the work (run), and it is handed two: git, and this node for the pin's own check
    expect(lib).toMatch(/^import \{ spawn, spawnSync \} from 'node:child_process'$/m)
    expect(tool).not.toMatch(/child_process/)
    expect([...lib.matchAll(/(?<!function )\brun\(([^,]+),/g)].map((m) => m[1].trim()).sort()).toEqual(["'git'", 'process.execPath'])
    // beside them only Windows' own taskkill, by its whole path, which ends a program with all that it started
    expect([...lib.matchAll(/\bspawn\(([^,]+),/g)].map((m) => m[1].trim()).sort()).toEqual(['TASKKILL', 'file'])
    // what ends the tool's programs at the tool's own end is called without a word: node hands a listener the code
    // of the exit, and a code is no system to end programs by
    expect(lib).toMatch(/^\s*process\.once\('exit', \(\) => endAll\(\)\)$/m)
    expect(lib).not.toMatch(/process\.(once|on)\('exit', endAll\)/)
    // THE PROGRAMS THAT ARE RUN TO THEIR END BEFORE ANYTHING ELSE IS DONE are three, each a program of the system
    // by its whole path: taskkill, for the tool's own end, and two that read the hour at which a process began
    // (Order 644). node has no built in for that hour: on Windows the tool asks the system's own PowerShell, on
    // macOS ps. Order 584 wanted no POSIX tool and no shell: ps is one, on macOS alone, and PowerShell is a
    // program that takes a sentence; neither is started through a shell of node's, and Linux starts none
    expect([...lib.matchAll(/\bspawnSync\(([^,]+),/g)].map((m) => m[1].trim())).toEqual(['TASKKILL', 'POWERSHELL', "'/bin/ps'"])
    expect(lib).toMatch(/^const TASKKILL = path\.join\(process\.env\.SystemRoot \|\| process\.env\.windir \|\| 'C:\\\\Windows', 'System32', 'taskkill\.exe'\)$/m)
    expect(lib).toMatch(/^const POWERSHELL = path\.join\(process\.env\.SystemRoot \|\| process\.env\.windir \|\| 'C:\\\\Windows', 'System32', 'WindowsPowerShell', 'v1\.0', 'powershell\.exe'\)$/m)
    // the two stand in one function, each on its own system alone: Linux reads a file, Windows starts PowerShell,
    // macOS starts ps, and no other system starts anything
    const body = lib.slice(lib.indexOf('export function beganOf('), lib.indexOf('/** The hour at which this process began (see beganOf)'))
    expect(body.length).toBeGreaterThan(500)
    expect([...body.matchAll(/^\s*(?:if \(platform === '(\w+)'\) \{|const r = spawnSync\(([^,]+),)/gm)].map((m) => m[1] ?? m[2])).toEqual(['linux', 'win32', 'POWERSHELL', 'darwin', "'/bin/ps'"])
    // each is handed a list of words. What PowerShell is told is one fixed sentence in which nothing varies but
    // the number of the process, and that is a whole number before any program is started
    expect(body).toContain("['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', `[Console]::Out.Write((Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToFileTimeUtc())`]")
    expect(body).toContain("['-o', 'lstart=', '-p', String(pid)]")
    const whole = body.indexOf('if (!Number.isSafeInteger(pid) || pid <= 0) return null')
    expect(whole).toBeGreaterThan(0)
    expect(whole).toBeLessThan(body.indexOf('spawnSync('))
    // neither can ask or wait: nothing is handed to them to read, no window, and a bound in time
    expect([...body.matchAll(/stdio: \['ignore', 'pipe', 'ignore'\]/g)].length).toBe(2)
    expect([...body.matchAll(/timeout: HOUR_MS/g)].length).toBe(2)
    expect(body).toContain('windowsHide: true')
    expect(lib).toMatch(/^const HOUR_MS = 20_000$/m)
    // and the page says which programs these are
    const page = spawnSync(process.execPath, [TOOL, 'help'], { encoding: 'utf8' }).stdout.replace(/\s+/g, ' ')
    expect(page).toContain("The hour is read from the system: on Linux from /proc, on Windows by the system's own PowerShell, which the tool starts by its whole path and with no window, on macOS by /bin/ps. That is one start in a call, and at most one more for every mark or record it finds that names a number that lives.")
  })

  it("the reading of the hour lays nothing of the tool's into the home folder of the user: on Windows the PowerShell it starts writes into AppData there, no other name comes, and the page names the file that is PowerShell's, where it lies and whose it is", () => {
    const root = room()
    const home = path.join(root, 'an empty home')
    fs.mkdirSync(home)
    const env: Record<string, string> = {}
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(HOME|USERPROFILE|HOMEDRIVE|HOMEPATH)$/i.test(k)) env[k] = v
    Object.assign(env, { HOME: home, USERPROFILE: home })
    // one program that reads the hour at which it began itself, by the tool's own function, and does nothing else
    const lines = [`import * as P from ${JSON.stringify(pathToFileURL(LIB).href)}`, 'process.stdout.write(String(P.beganOf(process.pid)))']
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', lines.join('\n')], { encoding: 'utf8', env, windowsHide: true })
    expect(r.status).toBe(0)
    // Linux reads a file and starts nothing: the hour is read, and the home folder is as empty as before
    if (process.platform === 'linux') expect(r.stdout).toMatch(/^l[0-9]{1,20}\.[0-9a-f]{16}$/)
    else expect(r.stdout).toMatch(/^([wp]\S+|null)$/)
    const laid = laidInHome(home)
    expect(laid.notOfTheSystem).toEqual([])
    if (process.platform !== 'win32') expect(laid.all).toEqual([])
    else console.log(`MEASURED (win32) one reading of the hour by the tool's function, in a program whose home folder was empty: the reading gave ${r.stdout}; the home folder then holds: ${laid.all.join(', ') || 'nothing'}`)
    // the page names the file that PowerShell writes there, where it lies and whose it is, in one sentence; and
    // it says what was measured, and on what machine
    const page = spawnSync(process.execPath, [TOOL, 'help'], { encoding: 'utf8' }).stdout.replace(/\s+/g, ' ')
    expect(page).toContain("On Windows the PowerShell that the tool starts to read the hour of a process writes one small file of its own anew at each start: StartupProfileData-NonInteractive in the folder AppData\\Local\\Microsoft\\Windows\\PowerShell of the user's own folder, a file of PowerShell's that PowerShell writes whoever starts it, and no file of this tool.")
    expect(page).toContain("Measured on a hosted Windows machine, which is not the PC: that file had 64 bytes and lay there before; in an empty folder that a test named as the user's own, PowerShell made two folders (AppData and AppData\\Roaming) and no file.")
  })

  it("the tool itself writes nothing outside its own folders: after a whole send, sums and two joins by the command, the user's folder, the system's folder for scratch files, the render checkout and a folder of somebody else are as they were, and the page says so", () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, { 'One.mp4': randomBytes(2 * PART + 10), 'Two.mp4': randomBytes(300) })
    // what the tool is not told to write in: the user's own folder, the system's own folder for scratch files, and a folder of somebody else
    const home = path.join(root, 'an empty home')
    const tmp = path.join(root, 'of the system')
    const theirs = path.join(root, 'of somebody else')
    for (const dir of [home, tmp, theirs]) fs.mkdirSync(dir)
    fs.writeFileSync(path.join(theirs, 'notes.txt'), 'their notes\n')
    // what it is told to write in, none of it there yet: the parts folder, a scratch place, the folder of a target
    const clone = path.join(root, 'parts')
    const scratch = path.join(root, 'a scratch place')
    const joined = path.join(root, 'joined')
    const env: Record<string, string> = {}
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(GIT_.*|EMAIL|XDG_CONFIG_HOME|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH|TMPDIR|TMP|TEMP)$/i.test(k)) env[k] = v
    Object.assign(env, { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, 'none'), GIT_CONFIG_NOSYSTEM: '1', TMPDIR: tmp, TMP: tmp, TEMP: tmp })
    const run = (args: string[]) => {
      const r = spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8', env, windowsHide: true, maxBuffer: 64 * 1024 * 1024 })
      // (the error output is shown where a call fails; a call that is done may say there that the system did not let a folder of its own go)
      expect({ word: args[0], code: r.status, err: r.status === 0 ? '' : r.stderr }).toEqual({ word: args[0], code: 0, err: '' })
      return JSON.parse(r.stdout.split('\n').filter(Boolean).at(-1)!)
    }
    const film = picture(f.film)
    const others = picture(theirs)
    expect(run(['send', '--film', f.film, '--clone', clone, '--repo', origin, '--branch', BRANCH, '--part-bytes', String(PART), '--push-bytes', String(3 * PART), '--gap', '0', '--minutes', '0', '--author', 'Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>', '--trailer', 'Co-authored-by: Perplexity <noreply@perplexity.ai>'])).toMatchObject({ ok: true, state: 'DONE', whole: true })
    // sums and one join in the system's own folder for scratch files, one join in a scratch place that is named
    expect(run(['sums', '--repo', origin, '--branch', BRANCH])).toMatchObject({ ok: true, state: 'DONE' })
    expect(run(['join', '--repo', origin, '--branch', BRANCH, '--name', 'One.mp4', '--out', path.join(joined, 'One.mp4')])).toMatchObject({ ok: true, state: 'DONE' })
    expect(run(['join', '--repo', origin, '--branch', BRANCH, '--name', 'Two.mp4', '--out', path.join(joined, 'Two.mp4'), '--scratch', scratch])).toMatchObject({ ok: true, state: 'DONE' })
    for (const n of ['One.mp4', 'Two.mp4']) expect(fs.readFileSync(path.join(joined, n)).equals(f.files.get(n)!)).toBe(true)

    // THE USER'S OWN FOLDER: nothing of the tool's. On Windows the PowerShell that reads the hour writes into AppData there, and that name alone is let through
    const laid = laidInHome(home)
    expect(laid.notOfTheSystem).toEqual([])
    if (process.platform !== 'win32') expect(laid.all).toEqual([])
    // THE SYSTEM'S OWN FOLDER FOR SCRATCH FILES: the tool worked there in a folder of its own, which went with its
    // last call; no other name of the tool's was ever laid there
    const inTmp = fs.readdirSync(tmp)
    if (process.platform !== 'win32') expect(inTmp).toEqual([])
    expect(inTmp.filter((n) => n.toLowerCase().includes('film-parts') && n !== P.SCRATCH_HOME)).toEqual([])
    // THE RENDER CHECKOUT is as it was (the stand in for its own pin word keeps a list of its calls there: that file is not the tool's)
    expect(picture(f.film).split('\n').filter((l) => !l.startsWith('pin-calls.log ')).join('\n')).toBe(film)
    // A FOLDER OF SOMEBODY ELSE beside all that is as it was, and nothing else was laid beside the folders that the calls named
    expect(picture(theirs)).toBe(others)
    expect(fs.readdirSync(root).sort()).toEqual(['a scratch place', 'an empty home', 'film', 'joined', 'of somebody else', 'of the system', 'origin.git', 'parts'])
    // WHAT THE CALLS NAMED was made, and holds the tool's own and nothing else: the mark in the parts folder, the two files that were joined
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    expect(fs.readdirSync(joined).sort()).toEqual(['One.mp4', 'Two.mp4'])
    expect(fs.readdirSync(scratch).filter((n) => n !== P.SCRATCH_HOME)).toEqual([])
    if (process.platform !== 'win32') expect(fs.readdirSync(scratch)).toEqual([])
    // and the page says it
    const page = spawnSync(process.execPath, [TOOL, 'help'], { encoding: 'utf8' }).stdout.replace(/\s+/g, ' ')
    expect(page).toContain(`The tool itself writes nothing outside its own folders: the parts folder, its folder ${P.SCRATCH_HOME} there or in the scratch place, and for a join the target and the names beside it that begin with <path>.unfinished. A folder that a call names for these and that is not there is made.`)
  })

  it('never clones: no word of git called clone stands in it', () => {
    // (the command's switch --clone names the parts folder, as the design calls it; the library hands git its words)
    expect(fs.readFileSync(LIB, 'utf8')).not.toMatch(/['"`]clone['"`]/)
    expect(fs.readFileSync(TOOL, 'utf8')).not.toMatch(/git\(|spawn|runGit/)
  })

  it('sets the part and the push under GitHub\'s numbers, and names that sort as numbers', () => {
    expect(P.PART_BYTES).toBe(45 * 1024 * 1024)
    expect(P.PART_BYTES).toBeLessThan(50_000_000)
    expect(P.PUSH_BYTES).toBeLessThanOrEqual(400_000_000)
    expect(Math.floor(P.PUSH_BYTES / P.PART_BYTES)).toBe(8)
    const names = [1, 2, 9, 10, 11, 99, 100, 1000, 99999].map(P.partName)
    expect([...names].sort()).toEqual(names)
    expect(P.partName(7)).toBe('00007.part')
    expect(P.dirName(1, 'Snow Globe Seasons - With Prompt - 3840x2160.mp4')).toBe('01-snow-globe-seasons-with-prompt-3840x2160-mp4')
    expect(P.dirName(12, 'Übergröße ⛄.mp4')).toMatch(/^12-[a-z0-9-]+$/)
    expect(P.dirName(3, '⛄')).toBe('03-file')
    expect(P.VERCEL_JSON.trim()).toBe('{"git":{"deploymentEnabled":false}}')
    expect(JSON.parse(P.VERCEL_JSON)).toEqual({ git: { deploymentEnabled: false } })
  })

  it('plans 8 GiB by its size alone: no file is made, no number is held in 32 bits', () => {
    const size = 8 * 1024 ** 3
    const r = P.plan({ bytes: [size] })
    expect(r.files[0]).toMatchObject({ bytes: size, parts: 183, partBytes: P.PART_BYTES, lastBytes: size - 182 * P.PART_BYTES })
    expect(r.parts).toBe(183)
    expect(r.pushes.reduce((a: number, p: any) => a + p.bytes, 0)).toBe(size)
    expect(r.pushes.reduce((a: number, p: any) => a + p.parts, 0)).toBe(183)
    expect(r.largestPushBytes).toBe(8 * P.PART_BYTES)
    for (const p of r.pushes) expect(p.bytes).toBeLessThanOrEqual(400_000_000)
    // the base, 23 pushes of parts, the finished mark
    expect(r.pushes.length).toBe(25)
    expect(r.pushes[0].parts).toBe(0)
    expect(r.pushes.at(-1)!.what).toBe('the finished mark')
    // two films of sizes that are not round, and a size far over 32 bits
    const two = P.plan({ bytes: [523_456_789, 498_000_001] })
    expect(two.parts).toBe(12 + 11)
    expect(P.plan({ bytes: [64 * 1024 ** 3] }).parts).toBe(1457)
    expect(P.cutPlan(P.PART_BYTES)).toMatchObject({ parts: 1, lastBytes: P.PART_BYTES })
    expect(P.cutPlan(P.PART_BYTES + 1)).toMatchObject({ parts: 2, lastBytes: 1 })
    expect(() => P.cutPlan(0)).toThrow(/above 0/)
    expect(P.cutPlan(99999 * 10, 10).parts).toBe(99999)
    expect(() => P.cutPlan(99999 * 10 + 1, 10)).toThrow(/five digits/)
    expect(() => P.plan({ bytes: [1], partBytes: 50_000_000 })).toThrow(/not under 50000000/)
  })

  it('takes a name and a password out of every address it prints', () => {
    expect(P.redact('https://name:secret@github.com/a/b.git')).toBe('https://github.com/a/b.git')
    expect(P.redact("fatal: unable to access 'https://x-access-token:ghp_abc@github.com/a/b/': The requested URL returned error: 403")).not.toMatch(/ghp_abc|x-access-token/)
    expect(P.redact('https://github.com/a/b')).toBe('https://github.com/a/b')
  })

  it('reads a film in one pass and gives each part the name git will give it', async () => {
    const root = room()
    const bytes = randomBytes(2500)
    const file = path.join(root, 'a.bin')
    fs.writeFileSync(file, bytes)
    const scan = await P.scanFile(file, 1000)
    expect(scan.bytes).toBe(2500)
    expect(scan.sha256).toBe(sha256(bytes))
    expect(scan.parts.map((p: any) => p.bytes)).toEqual([1000, 1000, 500])
    scan.parts.forEach((p: any, i: number) => {
      const piece = bytes.subarray(i * 1000, i * 1000 + p.bytes)
      expect(p.sha256).toBe(sha256(piece))
      expect(p.blob).toBe(P.blobId(piece))
    })
    const origin = makeOrigin(root)
    expect(g(origin, ['hash-object', '--stdin'], bytes.subarray(0, 1000)).trim()).toBe(scan.parts[0].blob)
  })
})

describe('film-parts: what it says beside its own lines', () => {
  it('feeds git a long stream in many pieces and node warns of nothing', async () => {
    const dir = path.join(room(), 'store.git')
    spawnSync('git', ['init', '--quiet', '--bare', dir])
    const warnings: string[] = []
    const on = (w: Error) => void warnings.push(`${w.name}: ${w.message}`)
    process.on('warning', on)
    const piece = randomBytes(65536)
    async function* pieces() {
      for (let i = 0; i < 96; i++) yield piece
    }
    const r = await P.runGit(['hash-object', '-w', '--no-filters', '--stdin'], { gitDir: dir, input: pieces() })
    await new Promise((done) => setTimeout(done, 50))
    process.off('warning', on)
    expect(r.code).toBe(0)
    expect(r.stdout.toString('utf8').trim()).toBe(P.blobId(Buffer.concat(Array.from({ length: 96 }, () => piece))))
    expect(warnings).toEqual([])
  })
})

// ONE AT A TIME. The tests below start git and node many times each. Five of them at once took so much of a
// machine with four processors that tests of other files, which run beside them in the whole suite, ran out of
// their time. So no group here is run with its tests side by side.
describe('film-parts: send, sums and join', () => {
  it('sends three films in parts and joins each to the same sum', async () => {
    const { root, origin, f, clone, result, lines } = await theSending()
    expect(result).toMatchObject({ ok: true, state: 'DONE', whole: true, branch: BRANCH, pin: PIN, engine: ENGINE, planSha256: PLAN, partBytes: PART, parts: 8, bytes: 3500 + 300 + 3000, pinAfterPass: true })
    expect(result.head).toBe(headOf(origin))
    expect(result.pinAfter).toMatch(/^PASS: the head is the pin/)
    // the pin's own check ran before anything was cut and once more after the sending
    expect(pinCalls(f.film)).toEqual([`pin --expect ${PIN}`, `pin --expect ${PIN}`])
    // one line for each push: its number, parts, bytes, seconds
    expect(lines.length).toBe(result.pushes.length)
    lines.forEach((l, i) => expect(l).toMatch(new RegExp(`^push ${i + 1}: .+, \\d+ parts?, \\d+ bytes, [0-9.]+ s$`)))
    expect(result.pushes.map((p: any) => p.parts)).toEqual([0, 2, 2, 2, 2, 0])
    for (const p of result.pushes) expect(p.bytes).toBeLessThanOrEqual(2 * PART)
    expect(result.sent).toMatchObject({ pushes: 6, parts: 8, bytes: 6800, cutParts: 8 })
    for (const file of result.files) expect(file.sha256).toBe(sha256(f.files.get(file.name)!))

    // the branch: the first commit holds the two base files alone, every commit holds deployments off
    const commits = commitsOf(origin)
    expect(commits.length).toBe(7)
    expect([...treeAt(origin, commits[0]).keys()].sort()).toEqual(['.gitattributes', 'vercel.json'])
    for (const c of commits) expect(gBytes(origin, ['cat-file', 'blob', `${c}:vercel.json`]).toString('utf8')).toBe('{"git":{"deploymentEnabled":false}}\n')
    expect(gBytes(origin, ['cat-file', 'blob', `${commits[0]}:.gitattributes`]).toString('utf8')).toMatch(/^\* -text -eol -filter /)
    expect(treeAt(origin, commits[1]).has(P.MANIFEST_PATH)).toBe(true)
    for (const c of commits.slice(0, -1)) expect(treeAt(origin, c).has(P.DONE_PATH)).toBe(false)
    const head = readBranch(origin)
    for (const p of head.keys()) expect(p).toMatch(/^[\x21-\x7e]+$/)
    expect([...head.keys()].filter((p) => p.endsWith('.part')).length).toBe(8)

    // the manifest: every part with name, number, size and sum; each file with name, size and sum; part size; version
    const mBytes = head.get(P.MANIFEST_PATH)!
    const m = JSON.parse(mBytes.toString('utf8'))
    expect(m).toMatchObject({ format: 'film-parts/1', tool: { name: 'film-parts', version: P.VERSION }, pin: PIN, engine: ENGINE, planSha256: PLAN, partBytes: PART, parts: 8, bytes: 6800 })
    expect(m.tool.commit).toMatch(/^[0-9a-f]{40}$/)
    expect(result.sendingCommit).toBe(m.tool.commit)
    expect(result.manifestSha256).toBe(sha256(mBytes))
    for (const file of m.files) {
      const bytes = f.files.get(file.name)!
      expect(file).toMatchObject({ bytes: bytes.length, sha256: sha256(bytes) })
      file.parts.forEach((p: any, i: number) => {
        const piece = bytes.subarray(i * PART, (i + 1) * PART)
        expect(p).toEqual({ n: i + 1, name: P.partName(i + 1), bytes: piece.length, sha256: sha256(piece), blob: P.blobId(piece) })
        expect(head.get(`parts/${file.dir}/${p.name}`)!.equals(piece)).toBe(true)
      })
    }
    expect(m.files.map((x: any) => x.parts.length).sort()).toEqual([1, 3, 4])
    // the finished mark names the manifest's sum
    expect(JSON.parse(head.get(P.DONE_PATH)!.toString('utf8'))).toMatchObject({ done: true, manifestSha256: sha256(mBytes), parts: 8 })
    // when the call has ended the parts folder holds its mark alone: the git folder of the call went with it, and
    // no part stays
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    expect(P.dirBytes(clone)).toBe(Buffer.byteLength(P.PARTS_FOLDER_MARK))

    // sums: every part and every whole file, nothing kept
    const scratch = path.join(root, 'scratch')
    const sums = await P.sums({ repo: origin, branch: BRANCH, scratch })
    expect(sums).toMatchObject({ ok: true, state: 'DONE', finished: true, vercelOff: true, parts: 8, partsProven: 8, head: result.head, manifestSha256: result.manifestSha256, pin: PIN, filter: 'held' })
    expect(sums.files.every((x: any) => x.wholeProven)).toBe(true)
    expect(fs.readdirSync(scratch)).toEqual([])
    // join: each film, to a path that is named
    for (const [name, bytes] of f.files) {
      const out = path.join(root, 'joined', `${sha256(name).slice(0, 8)}.mp4`)
      const j = await P.join({ repo: origin, branch: BRANCH, name, out, scratch })
      expect(j).toMatchObject({ ok: true, state: 'DONE', already: false, bytes: bytes.length, sha256: sha256(bytes), partsResumed: 0, out })
      expect(fs.readFileSync(out).equals(bytes)).toBe(true)
      expect(fs.existsSync(`${out}.unfinished`)).toBe(false)
      // never more beside the file than one part and what a git folder weighs
      expect(j.peakOverFileBytes).toBeLessThan(PART + 5000)
    }
    expect(fs.readdirSync(scratch)).toEqual([])
  })

  it('sends nothing twice: the same call again pushes nothing', async () => {
    const { origin, f, clone, result } = await sentThree()
    const w = watched()
    const again = await sendIt(f, origin, clone, { git: w.git }).run
    expect(again).toMatchObject({ ok: true, state: 'DONE', whole: true, head: result.head })
    expect(again.sent).toEqual({ pushes: 0, parts: 0, bytes: 0, cutParts: 0 })
    expect(w.of('push')).toEqual([])
    expect(w.of('hash-object').length).toBe(4)
    expect(commitsOf(origin).length).toBe(7)
    // and from a parts folder that was never used: origin itself says what stands
    const fresh = watched()
    const third = await sendIt(f, origin, path.join(path.dirname(clone), 'parts-new'), { git: fresh.git }).run
    expect(third.sent).toEqual({ pushes: 0, parts: 0, bytes: 0, cutParts: 0 })
    expect(fresh.of('push')).toEqual([])
    expect(headOf(origin)).toBe(result.head)
  })

  it('a push that fails twice and then passes: tried again by itself, with waits that grow', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    // the second push (the first of parts) fails at its first two tries
    const w = watched((word_, _args, n) => (word_ === 'push' && (n === 2 || n === 3) ? gitFails('fatal: unable to access: Failed sending data to the peer\nerror: failed to push some refs') : undefined))
    const s = sendIt(f, origin, path.join(root, 'parts'), { git: w.git, wait: 10 })
    const r = await s.run
    expect(r.state).toBe('DONE')
    expect(r.pushes[1]).toMatchObject({ push: 2, parts: 2, tries: 3 })
    expect(s.sleeps).toEqual([10_000, 30_000])
    expect(s.lines.filter((l) => /^push 2: try [12] of 4 failed/.test(l)).length).toBe(2)
    expect(s.lines.find((l) => /^push 2: .*at try 3$/.test(l))).toBeTruthy()
    // from the second try on the push speaks HTTP/1.1
    expect(w.of('push')[1].slice(0, 2)).toEqual(['push', '--no-thin'])
    expect(w.of('push')[2].slice(0, 3)).toEqual(['-c', 'http.version=HTTP/1.1', 'push'])
    expect((await P.sums({ repo: origin, branch: BRANCH })).ok).toBe(true)
    expect(commitsOf(origin).length).toBe(7)
  })

  it('a push that never passes: half as many parts, down to one, then a clear line and a code; the next call goes on', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    // origin takes the base and the first push of parts, then nothing more
    const w = watched((word_, _args, n) => (word_ === 'push' && n > 2 ? gitFails('fatal: the remote end hung up unexpectedly') : undefined))
    const s = sendIt(f, origin, clone, { git: w.git, pushBytes: 4 * PART, tries: 2 })
    const e = await refused(s.run)
    expect(e.code).toBe(P.CODE.PUSH)
    expect(e.code).toBe(21)
    expect(e.message).toMatch(/kept failing after 2 tries, down to one part; nothing is lost\. Call the same line again/)
    expect(e.more).toMatchObject({ ok: false, state: 'FAILED', sent: { pushes: 2, parts: 4 } })
    expect(s.lines.filter((l) => /it is tried with half as many parts/.test(l)).map((l) => Number(l.split(' ').at(-1)))).toEqual([2, 1])
    // 4 parts twice, 2 parts twice, 1 part twice
    expect(w.of('push').length).toBe(2 + 6)
    const before = headOf(origin)!
    expect([...treeAt(origin, before).keys()].filter((p) => p.endsWith('.part')).length).toBe(4)
    expect((await refused(P.sums({ repo: origin, branch: BRANCH }))).code).toBe(P.CODE.UNFINISHED)

    // the next call, with origin answering again, sends the four parts that are missing and nothing else
    const next = watched()
    const r = await sendIt(f, origin, clone, { git: next.git, pushBytes: 4 * PART }).run
    expect(r).toMatchObject({ ok: true, state: 'DONE' })
    expect(r.sent).toMatchObject({ pushes: 2, parts: 4 })
    expect(g(origin, ['merge-base', '--is-ancestor', before, r.head])).toBe('')
    expect((await P.sums({ repo: origin, branch: BRANCH })).ok).toBe(true)
  })

  it('a break in the middle of the sending: the call after it goes on from what origin holds', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    // the command dies during its third push, as if the machine went down
    const w = watched((word_, _args, n) => {
      if (word_ === 'push' && n === 3) throw new Error('the machine went down')
      return undefined
    })
    await expect(sendIt(f, origin, clone, { git: w.git }).run).rejects.toThrow('the machine went down')
    const before = headOf(origin)!
    const had = [...treeAt(origin, before).keys()].filter((p) => p.endsWith('.part'))
    expect(had.length).toBe(2)
    for (const where of [clone, path.join(root, 'parts-of-another-day')]) {
      const again = watched()
      const r = await sendIt(f, origin, where, { git: again.git }).run
      expect(r.state).toBe('DONE')
      if (where === clone) {
        expect(r.sent).toMatchObject({ parts: 6, bytes: 6800 - 2 * PART, pushes: 4 })
        // the two parts that the broken push had cut went with the git folder of that call: they are cut again
        expect(r.sent.cutParts).toBe(6)
      } else expect(r.sent).toMatchObject({ parts: 0, pushes: 0 })
      expect(again.words().has('clone')).toBe(false)
    }
    expect(g(origin, ['merge-base', '--is-ancestor', before, headOf(origin)!])).toBe('')
    // every part came to origin in one commit alone
    const commits = commitsOf(origin)
    const born = new Map<string, number>()
    commits.forEach((c, i) => {
      const before_ = i ? treeAt(origin, commits[i - 1]) : new Map<string, string>()
      for (const p of treeAt(origin, c).keys()) if (!before_.has(p)) born.set(p, (born.get(p) ?? 0) + 1)
    })
    expect([...born.values()].every((n) => n === 1)).toBe(true)
    expect((await P.sums({ repo: origin, branch: BRANCH })).ok).toBe(true)
  })

  it('a push that arrived although the command died during it: its parts go no second time, and nothing of them stays in the parts folder', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    // the third push leaves the machine whole and origin takes it; the command is dead before it hears of that
    const w = watched((word_, args, n, o) => {
      if (word_ !== 'push' || n !== 3) return undefined
      return P.runGit(args, o).then((r) => {
        expect(r.code).toBe(0)
        throw new Error('the machine went down')
      })
    })
    await expect(sendIt(f, origin, clone, { git: w.git }).run).rejects.toThrow('the machine went down')
    const before = headOf(origin)!
    const arrived = [...treeAt(origin, before)].filter(([p]) => p.endsWith('.part'))
    expect(arrived.length).toBe(4)
    // nothing of that push stays in the parts folder: the git folder of the call went with the call
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    const again = watched()
    const r = await sendIt(f, origin, clone, { git: again.git }).run
    expect(r.state).toBe('DONE')
    const arrivedBytes = arrived.reduce((sum, [, oid]) => sum + Number(g(origin, ['cat-file', '-s', oid])), 0)
    expect(r.sent).toMatchObject({ parts: 4, bytes: 6800 - arrivedBytes, pushes: 3, cutParts: 4 })
    expect(again.of('push').length).toBe(3)
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    expect(g(origin, ['merge-base', '--is-ancestor', before, r.head])).toBe('')
    expect(commitsOf(origin).length).toBe(7)
    expect((await P.sums({ repo: origin, branch: BRANCH })).ok).toBe(true)
  })

  it('goes on in a parts folder that never saw the sending, without fetching one part back', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const w = watched((word_, _args, n) => (word_ === 'push' && n > 3 ? gitFails('fatal: the remote end hung up unexpectedly') : undefined))
    expect((await refused(sendIt(f, origin, path.join(root, 'parts-1'), { git: w.git, tries: 1 }).run)).code).toBe(P.CODE.PUSH)
    const sentBefore = new Set([...treeAt(origin, headOf(origin)!)].filter(([p]) => p.endsWith('.part')).map(([, oid]) => oid))
    expect(sentBefore.size).toBe(4)
    const clone = path.join(root, 'parts-2')
    const fresh = watched()
    // even where git may fetch what it misses by itself, it has no reason to
    const look = lookedInto((args, o) => fresh.git(args, { ...o, env: { ...o?.env, GIT_NO_LAZY_FETCH: '0' } }))
    const r = await sendIt(f, origin, clone, { git: look.git }).run
    expect(r).toMatchObject({ ok: true, state: 'DONE' })
    expect(r.sent).toMatchObject({ parts: 4, cutParts: 4, pushes: 3 })
    // the head was fetched once, alone, without its files
    const fetches = fresh.of('fetch')
    expect(fetches.length).toBe(1)
    expect(fetches[0]).toEqual(['fetch', '--quiet', '--depth', '1', '--filter=blob:none', '--no-tags', '--upload-pack=git-upload-pack', 'origin', `+refs/heads/${BRANCH}:refs/film-parts/origin`])
    // the git folder of the call, as it stood at the call's end: the two names, and no part that origin held before
    const folder = look.atTheEnd()
    expect(folder.refs.sort()).toEqual([`refs/film-parts/origin`, `refs/heads/${BRANCH}`])
    for (const oid of sentBefore) expect(folder.objects).not.toContain(oid)
    const ours = allOf(origin, `refs/heads/${BRANCH}`)
    for (const oid of folder.objects) expect(ours.has(oid)).toBe(true)
    expect((await P.sums({ repo: origin, branch: BRANCH })).ok).toBe(true)
  })

  it('ends by itself before its minutes are over and answers RUNNING; the same line goes on to the end', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    const states: string[] = []
    let sent = 0
    for (let call = 1; call <= 12; call++) {
      // the call's clock is in the test's hand: when the first part of a call is on origin, 300 ms of its ten minutes
      // are left, and by the speed of that push no further part fits into them
      const t0 = Date.now()
      let skew = 0
      const lines: string[] = []
      const log = (l: string) => {
        lines.push(l)
        if (/^push \d+: .*, 1 part, /.test(l)) skew = t0 + 600_000 - 300 - Date.now()
      }
      const s = { run: sendIt(f, origin, clone, { minutes: 10, now: () => Date.now() + skew, log }).run, lines }
      const r = await s.run
      states.push(r.state)
      sent += r.sent.parts
      if (r.state === 'DONE') break
      expect(r).toMatchObject({ ok: true, state: 'RUNNING', whole: false })
      // a call always sends at least one part
      expect(r.sent.parts).toBe(1)
      expect(s.lines.at(-1)).toMatch(/^RUNNING: \d+ of 8 parts are still to send/)
    }
    expect(states.at(-1)).toBe('DONE')
    expect(states.slice(0, -1).every((x) => x === 'RUNNING')).toBe(true)
    expect(sent).toBe(8)
    expect((await P.sums({ repo: origin, branch: BRANCH })).ok).toBe(true)
  })

  it('a new sending on the same branch takes the place of the one before', async () => {
    const { root, origin, clone, result } = await sentThree()
    const other = makeFilm(root, { 'Second Take.mp4': randomBytes(2 * PART + 1) }, 'film-2')
    const r = await sendIt(other, origin, clone).run
    expect(r).toMatchObject({ ok: true, state: 'DONE', parts: 3 })
    expect(g(origin, ['merge-base', '--is-ancestor', result.head, r.head])).toBe('')
    const head = [...treeAt(origin, r.head).keys()]
    expect(head.filter((p) => p.endsWith('.part')).length).toBe(3)
    const sums = await P.sums({ repo: origin, branch: BRANCH })
    expect(sums).toMatchObject({ ok: true, parts: 3 })
    expect((await refused(P.join({ repo: origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', out: path.join(root, 'x.mp4') }))).code).toBe(P.CODE.NAME)
  })

  it('a sending that gains a film sends that film alone: what origin holds of the others stays where it is', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const films = THREE()
    const clone = path.join(root, 'parts')
    const first = await sendIt(makeFilm(root, films), origin, clone).run
    expect(first.state).toBe('DONE')
    const before = treeAt(origin, first.head)
    // the same three films and one more, in a check of its own
    const one = randomBytes(PART + 200)
    const w = watched()
    const r = await sendIt(makeFilm(root, { ...films, 'Zeta - One More.mp4': one }, 'film-more'), origin, clone, { git: w.git }).run
    expect(r).toMatchObject({ ok: true, state: 'DONE', parts: 10 })
    expect(r.sent).toMatchObject({ parts: 2, bytes: PART + 200, pushes: 3, cutParts: 2 })
    expect(r.pushes.map((x: any) => x.what)).toEqual(['the manifest in place of what stood there', '04-zeta-one-more-mp4/00001.part to 04-zeta-one-more-mp4/00002.part', 'the finished mark'])
    expect(g(origin, ['merge-base', '--is-ancestor', first.head, r.head])).toBe('')
    const after = treeAt(origin, r.head)
    for (const [p, oid] of before) if (p.endsWith('.part')) expect(after.get(p)).toBe(oid)
    expect([...after.keys()].filter((p) => p.endsWith('.part')).length).toBe(10)
    expect((await P.sums({ repo: origin, branch: BRANCH })).ok).toBe(true)
    for (const [name, bytes] of [['Exactly Three Parts.mp4', films['Exactly Three Parts.mp4']], ['Zeta - One More.mp4', one]] as const) {
      const out = path.join(root, `joined ${name}`)
      expect((await P.join({ repo: origin, branch: BRANCH, name, out })).sha256).toBe(sha256(bytes))
      expect(fs.readFileSync(out).equals(bytes)).toBe(true)
    }
  })

  it('never writes on a branch that holds other work, and never where the name is no branch name', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const main = headOf(origin, 'main')
    const e = await refused(P.send({ film: f.film, clone: path.join(root, 'parts'), repo: origin, branch: 'main', partBytes: PART, gap: 0, minutes: 0 }))
    expect(e.code).toBe(P.CODE.FOREIGN)
    expect(e.message).toMatch(/holds other work than film parts/)
    expect(headOf(origin, 'main')).toBe(main)
    expect((await refused(P.send({ film: f.film, clone: path.join(root, 'parts'), repo: origin, branch: 'film 4k', partBytes: PART }))).code).toBe(P.CODE.USAGE)
    // the parts folder is a folder of its own: not the render checkout, not a folder inside it
    expect((await refused(P.send({ film: f.film, clone: path.join(f.film, 'parts'), repo: origin, branch: BRANCH, partBytes: PART }))).code).toBe(P.CODE.USAGE)
    expect((await refused(P.send({ film: f.film, clone: f.film, repo: origin, branch: BRANCH, partBytes: PART }))).code).toBe(P.CODE.USAGE)
    expect(headOf(origin)).toBe(null)
  })

  it('checks the room before it cuts or joins anything, and says how much it needs', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    const w = watched()
    // the parts of one push and 64 MiB beside: not the films once more
    const e = await refused(sendIt(f, origin, clone, { git: w.git, free: () => 64 * 1024 * 1024 + 2 * PART - 1 }).run)
    expect(e.code).toBe(P.CODE.ROOM)
    expect(e.code).toBe(13)
    expect(e.message).toMatch(/has 67110863 bytes free; the largest push to come needs 67110864 \(the parts of one push, 2000 bytes, and 67108864 beside\)\. Make room and call the same line again/)
    expect(w.of('push')).toEqual([])
    expect(w.of('hash-object').length).toBe(4)
    expect(headOf(origin)).toBe(null)
    const r = await sendIt(f, origin, clone, { free: () => 64 * 1024 * 1024 + 2 * PART }).run
    expect(r.state).toBe('DONE')
    const name = 'Exactly Three Parts.mp4'
    const out = path.join(root, 'three.mp4')
    const e2 = await refused(P.join({ repo: origin, branch: BRANCH, name, out, scratch: path.join(root, 'scratch'), free: () => 64 * 1024 * 1024 + 4 * PART - 1 }))
    expect(e2.code).toBe(P.CODE.ROOM)
    expect(e2.message).toMatch(/has 67112863 bytes free; the join needs 67112864 \(the 3000 bytes of the file that are not there yet, one part in the scratch place and 67108864 beside\)/)
    expect(fs.statSync(`${out}.unfinished`).size).toBe(0)
    expect(fs.existsSync(out)).toBe(false)
    expect((await P.join({ repo: origin, branch: BRANCH, name, out, scratch: path.join(root, 'scratch'), free: () => 64 * 1024 * 1024 + 4 * PART })).ok).toBe(true)
    expect(fs.readFileSync(out).equals(f.files.get(name)!)).toBe(true)
  })

  it('says in one line when the access is missing, with a code of its own, and prints no name or password', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const address = 'https://example.invalid/a/b.git'
    // a line of git may name the address with what a setting of the machine put into it: none of that is printed
    const noAccess = watched((word_) => (word_ === 'ls-remote' ? gitFails("fatal: could not read Username for 'https://someone:s3cret-token@example.invalid/a/b.git': terminal prompts disabled") : undefined))
    const e = await refused(sendIt(f, address, path.join(root, 'parts'), { git: noAccess.git }).run)
    expect(e.code).toBe(P.CODE.ACCESS)
    expect(e.code).toBe(20)
    expect(e.message).toMatch(/^no access to https:\/\/example\.invalid\/a\/b\.git: .*This tool never asks for a name or a password/)
    expect(e.message + JSON.stringify(e.more)).not.toMatch(/s3cret|someone/)
    // and when the push is what the machine may not do
    const noPush = watched((word_) => (word_ === 'push' ? gitFails("remote: Permission to a/b.git denied to someone.\nfatal: unable to access 'https://github.com/a/b.git/': The requested URL returned error: 403") : undefined))
    const e2 = await refused(sendIt(f, origin, path.join(root, 'parts-2'), { git: noPush.git }).run)
    expect(e2.code).toBe(P.CODE.ACCESS)
    expect(noPush.of('push').length).toBe(1)
    // a rule of origin (a file too big, a protected branch) is not tried again either
    const rule = watched((word_) => (word_ === 'push' ? gitFails('remote: error: GH001: Large files detected.\n ! [remote rejected] x -> y (pre-receive hook declined)') : undefined))
    const e3 = await refused(sendIt(f, origin, path.join(root, 'parts-3'), { git: rule.git }).run)
    expect(e3.code).toBe(P.CODE.REFUSED)
    expect(rule.of('push').length).toBe(1)
    // git itself missing
    const none: Git = () => Promise.resolve({ code: -1, stdout: Buffer.alloc(0), stderr: 'spawn git ENOENT', stalled: false, missing: true })
    expect((await refused(sendIt(f, origin, path.join(root, 'parts-4'), { git: none }).run)).code).toBe(P.CODE.GIT)
    expect(headOf(origin)).toBe(null)
  })
})

describe('film-parts: send refuses unless the pin check passed and the sums are those of check.json', () => {
  const start = () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const w = watched()
    const run = () => sendIt(f, origin, path.join(root, 'parts'), { git: w.git }).run
    /** nothing was sent, cut or even set up */
    const untouched = () => {
      expect(headOf(origin)).toBe(null)
      expect(w.calls).toEqual([])
      expect(fs.existsSync(path.join(root, 'parts'))).toBe(false)
    }
    return { root, origin, f, run, untouched }
  }

  it('the pin check does not pass', async () => {
    const t = start()
    fs.writeFileSync(path.join(t.f.film, 'pin-answer.json'), JSON.stringify({ pass: false, pin: PIN, why: 'git status is not empty: M src/main.ts' }))
    const e = await refused(t.run())
    expect(e.code).toBe(P.CODE.PIN)
    expect(e.code).toBe(10)
    expect(e.message).toMatch(/^the pin check does not pass in .*\(FAIL: git status is not empty: M src\/main\.ts\); nothing is sent\. Run there: node tools\/handoff\.mjs pin --expect 0123456789abcdef0123456789abcdef01234567$/)
    expect(e.message).not.toMatch(/\n/)
    t.untouched()
  })

  it('the pin check passes with its code but its last line is no PASS, or it cannot be run at all', async () => {
    const t = start()
    fs.writeFileSync(path.join(t.f.film, 'tools', 'handoff.mjs'), "console.log('PASS: looks fine')\nconsole.log('RUNNING: still at work')\n")
    expect((await refused(t.run())).code).toBe(P.CODE.PIN)
    fs.writeFileSync(path.join(t.f.film, 'tools', 'handoff.mjs'), "console.log('PASS: but the code says otherwise')\nprocess.exit(3)\n")
    expect((await refused(t.run())).code).toBe(P.CODE.PIN)
    fs.rmSync(path.join(t.f.film, 'tools', 'handoff.mjs'))
    const e = await refused(t.run())
    expect(e.code).toBe(P.CODE.PIN)
    expect(e.message).toMatch(/nothing is sent\. Run there: node tools\/handoff\.mjs pin --expect/)
    t.untouched()
  })

  it('there is no check.json, or it is no record of a PASS', async () => {
    const t = start()
    const write = (c: any) => fs.writeFileSync(t.f.checkFile, typeof c === 'string' ? c : JSON.stringify(c))
    fs.rmSync(t.f.checkFile)
    const e = await refused(t.run())
    expect(e.code).toBe(P.CODE.CHECK)
    expect(e.code).toBe(11)
    expect(e.message).toMatch(/^there is no record of the files' check at .*check\.json; nothing is sent\. Run in .*: node tools\/handoff\.mjs check$/)
    for (const [c, why] of [
      ['{ not json', /cannot be read as JSON/],
      [{ ...t.f.check, verdict: 'FAIL' }, /has the verdict "FAIL", not PASS/],
      [{ ...t.f.check, verdict: 'RUNNING' }, /not PASS/],
      [{ ...t.f.check, verdict: undefined }, /not PASS/],
      [{ ...t.f.check, pin: 'abc' }, /names no pin of 40 hex/],
      [{ ...t.f.check, engine: '' }, /names no engine mark/],
      [{ ...t.f.check, planSha256: PIN }, /names no plan hash of 64 hex/],
      [{ ...t.f.check, files: [] }, /names no file/],
      [{ ...t.f.check, files: [{ ...t.f.check.files[0], sha256: 'x' }] }, /gives no SHA-256 of 64 hex/],
      [{ ...t.f.check, files: [t.f.check.files[0], t.f.check.files[0]] }, /twice/],
      [{ ...t.f.check, files: [{ ...t.f.check.files[0], name: 'a/b.mp4' }] }, /without a plain name/],
    ] as [any, RegExp][]) {
      write(c)
      const e2 = await refused(t.run())
      expect(e2.code).toBe(P.CODE.CHECK)
      expect(e2.message).toMatch(why)
      expect(e2.message).toMatch(/nothing is sent\. Run in .*: node tools\/handoff\.mjs check$/)
    }
    // the pin check is not even asked when there is no record to hold the films against
    expect(pinCalls(t.f.film)).toEqual([])
    t.untouched()
  })

  it('an empty film is refused', async () => {
    const t = start()
    const name = t.f.check.files[0].name
    fs.writeFileSync(path.join(t.f.film, 'out', 'deliver', name), '')
    fs.writeFileSync(t.f.checkFile, JSON.stringify({ ...t.f.check, files: [{ ...t.f.check.files[0], bytes: 0, sha256: sha256('') }] }))
    const e = await refused(t.run())
    expect(e.code).toBe(P.CODE.CHECK)
    expect(e.message).toMatch(/gives no size above 0 for/)
    t.untouched()
    // and a film that became empty after its check
    fs.writeFileSync(t.f.checkFile, JSON.stringify(t.f.check))
    const e2 = await refused(t.run())
    expect(e2.code).toBe(P.CODE.SUMS)
    expect(e2.message).toMatch(/has 0 bytes, the files' check proved 3500/)
    t.untouched()
  })

  it('a film has another size than check.json holds', async () => {
    const t = start()
    const name = t.f.check.files[0].name
    fs.appendFileSync(path.join(t.f.film, 'out', 'deliver', name), 'x')
    const e = await refused(t.run())
    expect(e.code).toBe(P.CODE.SUMS)
    expect(e.code).toBe(12)
    expect(e.message).toMatch(/has 3501 bytes, the files' check proved 3500; nothing is sent\. Run in .*: node tools\/handoff\.mjs check$/)
    t.untouched()
  })

  it('a film has one wrong byte against check.json', async () => {
    const t = start()
    const name = t.f.check.files[2].name
    const bytes = Buffer.from(t.f.files.get(name)!)
    bytes[1234] ^= 1
    fs.writeFileSync(path.join(t.f.film, 'out', 'deliver', name), bytes)
    const e = await refused(t.run())
    expect(e.code).toBe(P.CODE.SUMS)
    expect(e.message).toContain(`has the SHA-256 ${sha256(bytes)}, the files' check proved ${sha256(t.f.files.get(name)!)}; nothing is sent.`)
    t.untouched()
  })

  it('a film is not where check.json found it', async () => {
    const t = start()
    fs.rmSync(path.join(t.f.film, 'out', 'deliver', t.f.check.files[1].name))
    const e = await refused(t.run())
    expect(e.code).toBe(P.CODE.SUMS)
    expect(e.message).toMatch(/is not at .*, where the files' check found it; nothing is sent\./)
    t.untouched()
  })

  it('sends the films of check.json and no other file that lies beside them', async () => {
    const t = start()
    fs.writeFileSync(path.join(t.f.film, 'out', 'deliver', 'A Stray File.mp4'), randomBytes(700))
    const r = await t.run()
    expect(r.files.map((x: any) => x.name).sort()).toEqual([...t.f.files.keys()].sort())
  })
})

describe('film-parts: what the receiving end refuses', () => {
  it('a wrong byte in a part', async () => {
    const { root, origin } = await ownOrigin()
    const files = readBranch(origin)
    const at = [...files.keys()].filter((p) => p.endsWith('.part'))[2]
    const bad = Buffer.from(files.get(at)!)
    bad[17] ^= 0x40
    files.set(at, bad)
    writeBranch(origin, files)
    // the tree no longer holds the part the manifest names
    const e = await refused(P.sums({ repo: origin, branch: BRANCH }))
    expect(e.code).toBe(P.CODE.PART)
    expect(e.code).toBe(34)
    expect(e.message).toMatch(/is not the part of the manifest/)
    // and when the manifest is bent to name the wrong part, its bytes still give another sum
    changeManifest(files, (m) => {
      for (const f of m.files) for (const p of f.parts) if (`parts/${f.dir}/${p.name}` === at) p.blob = P.blobId(bad)
    })
    writeBranch(origin, files)
    const e2 = await refused(P.sums({ repo: origin, branch: BRANCH }))
    expect(e2.code).toBe(P.CODE.PART)
    expect(e2.message).toMatch(/has the SHA-256 [0-9a-f]{64}, the manifest says [0-9a-f]{64}/)
    const name = JSON.parse(files.get(P.MANIFEST_PATH)!.toString('utf8')).files.find((f: any) => at.includes(f.dir)).name
    const out = path.join(root, 'bad.mp4')
    const e3 = await refused(P.join({ repo: origin, branch: BRANCH, name, out }))
    expect(e3.code).toBe(P.CODE.PART)
    // the file never got its name, and the unfinished file holds the proven parts alone
    expect(fs.existsSync(out)).toBe(false)
    expect(fs.statSync(`${out}.unfinished`).size % PART).toBe(0)
    // and when even the part's own sum is bent, the whole file's sum is not
    changeManifest(files, (m) => {
      for (const f of m.files) for (const p of f.parts) if (`parts/${f.dir}/${p.name}` === at) p.sha256 = sha256(bad)
    })
    writeBranch(origin, files)
    const e4 = await refused(P.sums({ repo: origin, branch: BRANCH }))
    expect(e4.code).toBe(P.CODE.WHOLE)
    expect(e4.code).toBe(35)
    const e5 = await refused(P.join({ repo: origin, branch: BRANCH, name, out: path.join(root, 'bad-2.mp4') }))
    expect(e5.code).toBe(P.CODE.WHOLE)
    expect(fs.existsSync(path.join(root, 'bad-2.mp4'))).toBe(false)
    expect(fs.existsSync(path.join(root, 'bad-2.mp4.unfinished'))).toBe(true)
  })

  it('a missing part', async () => {
    const { root, origin } = await ownOrigin()
    const files = readBranch(origin)
    const at = [...files.keys()].filter((p) => p.endsWith('.part'))[1]
    files.delete(at)
    writeBranch(origin, files)
    const e = await refused(P.sums({ repo: origin, branch: BRANCH }))
    expect(e.code).toBe(P.CODE.MISSING)
    expect(e.code).toBe(32)
    expect(e.message).toContain(`1 of 8 parts are missing, the first ${at}`)
    const e2 = await refused(P.join({ repo: origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', out: path.join(root, 'x.mp4') }))
    expect(e2.code).toBe(P.CODE.MISSING)
    expect(fs.readdirSync(root).filter((n) => n.startsWith('x.mp4'))).toEqual([])
  })

  it('a part too many', async () => {
    const { root, origin } = await ownOrigin()
    const files = readBranch(origin)
    const first = [...files.keys()].filter((p) => p.endsWith('.part'))[0]
    files.set(first.replace('00001.part', '00009.part'), randomBytes(PART))
    writeBranch(origin, files)
    const e = await refused(P.sums({ repo: origin, branch: BRANCH }))
    expect(e.code).toBe(P.CODE.EXTRA)
    expect(e.code).toBe(33)
    expect(e.message).toMatch(/00009\.part, which the manifest does not know: a part too many/)
    expect((await refused(P.join({ repo: origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', out: path.join(root, 'x.mp4') }))).code).toBe(P.CODE.EXTRA)
    // any other file on the branch counts the same
    files.delete(first.replace('00001.part', '00009.part'))
    files.set('README.md', Buffer.from('hello\n'))
    writeBranch(origin, files)
    expect((await refused(P.sums({ repo: origin, branch: BRANCH }))).code).toBe(P.CODE.EXTRA)
  })

  it('a part of another size', async () => {
    const { origin } = await ownOrigin()
    const files = readBranch(origin)
    const at = [...files.keys()].filter((p) => p.endsWith('00002.part'))[0]
    const short = files.get(at)!.subarray(0, PART - 1)
    files.set(at, Buffer.from(short))
    // the manifest is bent to name the short part by its git name: its size is still held
    changeManifest(files, (m) => {
      for (const f of m.files) for (const p of f.parts) if (`parts/${f.dir}/${p.name}` === at) p.blob = P.blobId(short)
    })
    writeBranch(origin, files)
    const e = await refused(P.sums({ repo: origin, branch: BRANCH }))
    expect(e.code).toBe(P.CODE.PART)
    expect(e.message).toMatch(/part 2 of ".*" has 999 bytes, the manifest says 1000/)
    // a manifest that itself names a part of another size is no manifest
    changeManifest(files, (m) => {
      for (const f of m.files) for (const p of f.parts) if (`parts/${f.dir}/${p.name}` === at) p.bytes = PART - 1
    })
    writeBranch(origin, files)
    const e2 = await refused(P.sums({ repo: origin, branch: BRANCH }))
    expect(e2.code).toBe(P.CODE.MANIFEST)
    expect(e2.code).toBe(30)
    expect(e2.message).toMatch(/part 2 has 999 bytes where 1000 belong/)
  })

  it('a manifest that names another file', async () => {
    const { root, origin } = await ownOrigin()
    const out = path.join(root, 'x.mp4')
    const e = await refused(P.join({ repo: origin, branch: BRANCH, name: 'Some Other Film.mp4', out }))
    expect(e.code).toBe(P.CODE.NAME)
    expect(e.code).toBe(37)
    expect(e.message).toMatch(/^the manifest names no file "Some Other Film\.mp4"; it names: "Exactly Three Parts\.mp4", /)
    expect(fs.readdirSync(root).filter((n) => n.startsWith('x.mp4'))).toEqual([])
    // a manifest put in the place of the one the finished mark names
    const files = readBranch(origin)
    const m = JSON.parse(files.get(P.MANIFEST_PATH)!.toString('utf8'))
    m.files[0].name = 'Renamed.mp4'
    files.set(P.MANIFEST_PATH, P.manifestBytes(m))
    writeBranch(origin, files)
    const e2 = await refused(P.sums({ repo: origin, branch: BRANCH }))
    expect(e2.code).toBe(P.CODE.MANIFEST)
    expect(e2.message).toMatch(/^the finished mark names the manifest [0-9a-f]{64}, the branch holds the manifest [0-9a-f]{64}$/)
    // no manifest at all, and a file that is none
    files.set(P.MANIFEST_PATH, Buffer.from('{"format":"something/9"}'))
    writeBranch(origin, files)
    expect((await refused(P.sums({ repo: origin, branch: BRANCH }))).code).toBe(P.CODE.MANIFEST)
    files.delete(P.MANIFEST_PATH)
    writeBranch(origin, files)
    expect((await refused(P.sums({ repo: origin, branch: BRANCH }))).code).toBe(P.CODE.MANIFEST)
    expect((await refused(P.sums({ repo: origin, branch: 'main' }))).code).toBe(P.CODE.MANIFEST)
    expect((await refused(P.sums({ repo: origin, branch: 'no/such-branch', tries: 1 }))).code).toBe(P.CODE.BRANCH)
  })

  it('the finished mark missing: refused, unless a switch says to look at a sending under way', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    // the sending stops after the base and two pushes of parts
    const w = watched((word_, _args, n) => (word_ === 'push' && n > 3 ? gitFails('fatal: the remote end hung up unexpectedly') : undefined))
    await refused(sendIt(f, origin, clone, { git: w.git, tries: 1 }).run)
    const e = await refused(P.sums({ repo: origin, branch: BRANCH }))
    expect(e.code).toBe(P.CODE.UNFINISHED)
    expect(e.code).toBe(31)
    expect(e.message).toMatch(/has no finished mark yet \(4 of 8 parts are there\)\. Wait for it, or look at it as it is with --unfinished/)
    const name = 'Snow Globe - With Prompt - 3840x2160.mp4'
    const out = path.join(root, 'with.mp4')
    expect((await refused(P.join({ repo: origin, branch: BRANCH, name, out }))).code).toBe(P.CODE.UNFINISHED)
    expect(fs.readdirSync(root).filter((n) => n.startsWith('with.mp4'))).toEqual([])
    // with the switch: what is there is proven, and it is said that the sending is under way
    const look = await P.sums({ repo: origin, branch: BRANCH, unfinished: true })
    expect(look).toMatchObject({ ok: false, state: 'UNDER WAY', finished: false, parts: 8, partsProven: 4 })
    const e2 = await refused(P.join({ repo: origin, branch: BRANCH, name, out, unfinished: true }))
    expect(e2.code).toBe(P.CODE.UNFINISHED)
    expect(e2.more).toMatchObject({ ok: false, state: 'UNDER WAY', partsProven: 1 })
    expect(fs.existsSync(out)).toBe(false)
    expect(fs.statSync(`${out}.unfinished`).size).toBe(PART)
    // a finished mark alone, with parts still missing, does not pass either (see: a missing part).
    // the sending goes on to its end; the join goes on behind the part it had
    expect((await sendIt(f, origin, clone).run).state).toBe('DONE')
    const j = await P.join({ repo: origin, branch: BRANCH, name, out })
    expect(j).toMatchObject({ ok: true, state: 'DONE', partsResumed: 1, partsFetched: 3 })
    expect(fs.readFileSync(out).equals(f.files.get(name)!)).toBe(true)
    expect(fs.existsSync(`${out}.unfinished`)).toBe(false)
  })

  it('a break in the middle of the join: the call after it goes on behind the last proven part', async () => {
    const { root, origin, f } = await ownOrigin()
    const name = 'Snow Globe - With Prompt - 3840x2160.mp4'
    const bytes = f.files.get(name)!
    const out = path.join(root, 'out', 'with.mp4')
    const scratch = path.join(root, 'scratch')
    // the command dies while it takes its third part (fetches: the head, the manifest, the mark, vercel.json, then parts)
    const w = watched((word_, _args, n) => {
      if (word_ === 'fetch' && n === 4 + 3) throw new Error('the machine went down')
      return undefined
    })
    await expect(P.join({ repo: origin, branch: BRANCH, name, out, scratch, git: w.git })).rejects.toThrow('the machine went down')
    expect(fs.existsSync(out)).toBe(false)
    expect(fs.readFileSync(`${out}.unfinished`).equals(bytes.subarray(0, 2 * PART))).toBe(true)
    // a torn piece of a part at its end, as a break in the middle of a write leaves it
    fs.appendFileSync(`${out}.unfinished`, bytes.subarray(2 * PART, 2 * PART + 400))
    const again = watched()
    const j = await P.join({ repo: origin, branch: BRANCH, name, out, scratch, git: again.git })
    expect(j).toMatchObject({ ok: true, state: 'DONE', partsResumed: 2, partsFetched: 2, bytes: bytes.length, sha256: sha256(bytes) })
    expect(again.of('fetch').length).toBe(4 + 2)
    expect(fs.readFileSync(out).equals(bytes)).toBe(true)
    expect(fs.existsSync(`${out}.unfinished`)).toBe(false)
    // the tool's own unfinished file whose first part is not this film's (a disk that lied) is not built upon
    const out2 = path.join(root, 'out', 'again.mp4')
    fs.writeFileSync(`${out2}.unfinished`, randomBytes(2 * PART))
    fs.writeFileSync(`${out2}.unfinished.json`, P.unfinishedRecord({ name, bytes: bytes.length, sha256: sha256(bytes) }))
    const j2 = await P.join({ repo: origin, branch: BRANCH, name, out: out2, scratch })
    expect(j2).toMatchObject({ ok: true, partsResumed: 0, partsFetched: 4 })
    expect(fs.readFileSync(out2).equals(bytes)).toBe(true)
  })

  it('never writes over a file that is there', async () => {
    const { root, origin, f } = await ownOrigin()
    const name = 'Exactly Three Parts.mp4'
    const out = path.join(root, 'there.mp4')
    fs.writeFileSync(out, 'the owner\'s own file')
    const e = await refused(P.join({ repo: origin, branch: BRANCH, name, out }))
    expect(e.code).toBe(P.CODE.EXISTS)
    expect(e.code).toBe(36)
    expect(fs.readFileSync(out, 'utf8')).toBe('the owner\'s own file')
    expect(fs.existsSync(`${out}.unfinished`)).toBe(false)
    // the same join twice: the second finds the proven file and fetches no part
    const good = path.join(root, 'good.mp4')
    await P.join({ repo: origin, branch: BRANCH, name, out: good })
    const w = watched()
    const second = await P.join({ repo: origin, branch: BRANCH, name, out: good, git: w.git })
    expect(second).toMatchObject({ ok: true, state: 'DONE', already: true, partsFetched: 0 })
    expect(w.of('fetch').length).toBe(4)
    expect(fs.readFileSync(good).equals(f.files.get(name)!)).toBe(true)
    // a folder named as the target takes the file under its own name
    const dir = path.join(root, 'a-folder')
    fs.mkdirSync(dir)
    const j = await P.join({ repo: origin, branch: BRANCH, name, out: dir })
    expect(j.out).toBe(path.join(dir, name))
    expect(fs.readFileSync(path.join(dir, name)).equals(f.files.get(name)!)).toBe(true)
  })

  it('two joins of one target at once: the second ends with a code of its own and touches nothing, the first ends whole', async () => {
    const { root, origin, f } = await ownOrigin()
    const name = 'Snow Globe - With Prompt - 3840x2160.mp4'
    const bytes = f.files.get(name)!
    const out = path.join(root, 'out', 'with.mp4')
    const mark = `${out}.unfinished.lock`
    const scratch = path.join(root, 'scratch')
    // the first join is held where it fetches its second part (fetches: the head, the manifest, the mark, vercel.json, then parts)
    let go!: () => void
    const held = new Promise<void>((r) => (go = r))
    let there!: () => void
    const reached = new Promise<void>((r) => (there = r))
    let fetches = 0
    const slow: Git = async (args, o) => {
      if (word(args) === 'fetch' && ++fetches === 4 + 2) {
        there()
        await held
      }
      return P.runGit(args, o)
    }
    const first = P.join({ repo: origin, branch: BRANCH, name, out, scratch, git: slow })
    await reached
    expect(fs.readFileSync(mark, 'utf8')).toMatch(new RegExp(`^${P.HOST} ${process.pid} \\S+\\n$`))
    expect(fs.readFileSync(`${out}.unfinished`).equals(bytes.subarray(0, PART))).toBe(true)
    // the second, from this process: refused, with the process and the mark in its line
    const e = await refused(P.join({ repo: origin, branch: BRANCH, name, out, scratch }))
    expect(e.code).toBe(P.CODE.BUSY)
    expect(e.code).toBe(39)
    expect(e.message).toContain(`another join is at work on ${out} (process ${process.pid} of this machine, since `)
    expect(e.message).toContain(`Its mark: ${mark}`)
    // the second, as the command in a process of its own: one line, the code, and the JSON names who is at work
    const other = cli(['join', '--repo', origin, '--branch', BRANCH, '--name', name, '--out', out, '--scratch', scratch])
    expect(other.code).toBe(39)
    expect(other.err.trim().split('\n').length).toBe(1)
    expect(other.err).toMatch(/^film-parts: another join is at work on /)
    expect(other.lines.length).toBe(1)
    expect(other.last).toMatchObject({ word: 'join', ok: false, code: 39, mark, atWork: { machine: P.HOST, process: process.pid } })
    // nothing of the first was touched: its file, its mark, its scratch folder
    expect(fs.readFileSync(`${out}.unfinished`).equals(bytes.subarray(0, PART))).toBe(true)
    expect(fs.readFileSync(mark, 'utf8')).toMatch(new RegExp(`^${P.HOST} ${process.pid} `))
    expect(fs.readdirSync(scratch)).toEqual([P.SCRATCH_HOME])
    const atWork = fs.readdirSync(path.join(scratch, P.SCRATCH_HOME)).sort()
    expect(atWork.length).toBe(2)
    expect(atWork[0]).toMatch(new RegExp(`^${P.HOST}-${process.pid}-[0-9a-f]{8}$`))
    expect(atWork[1]).toBe(`${atWork[0]}.owner`)
    go()
    const j = await first
    expect(j).toMatchObject({ ok: true, state: 'DONE', partsResumed: 0, partsFetched: 4, sha256: sha256(bytes) })
    expect(fs.readFileSync(out).equals(bytes)).toBe(true)
    expect(fs.readdirSync(path.join(root, 'out'))).toEqual(['with.mp4'])
    expect(fs.readdirSync(scratch)).toEqual([])
    // and the same line after it finds the proven file
    expect(await P.join({ repo: origin, branch: BRANCH, name, out, scratch })).toMatchObject({ ok: true, state: 'DONE', already: true })
    expect(fs.readdirSync(path.join(root, 'out'))).toEqual(['with.mp4'])
  })

  it('the mark that a hard end left beside a target stays as it is: the next call ends with code 39, names what was left and where, says that nothing of it was touched, and gives the way on as one line that runs as it stands; the mark of a living process or of another machine is never taken over either', async () => {
    const { root, origin, f } = await ownOrigin()
    const name = 'Snow Globe - With Prompt - 3840x2160.mp4'
    const bytes = f.files.get(name)!
    const out = path.join(root, 'with.mp4')
    const mark = `${out}.unfinished.lock`
    // two processes of this machine by their numbers: one that is there and one that has ended
    const LIVING = 2147480001
    const GONE = 2147480002
    const o = { repo: origin, branch: BRANCH, name, out, scratch: path.join(root, 'scratch'), alive: (pid: number) => pid === LIVING }
    // what a hard end leaves: two proven parts, a torn third, the record of the unfinished file, and the mark
    const left = bytes.subarray(0, 2 * PART + 400)
    const record = P.unfinishedRecord({ name, bytes: bytes.length, sha256: sha256(bytes) })
    fs.writeFileSync(`${out}.unfinished`, left)
    fs.writeFileSync(`${out}.unfinished.json`, record)
    fs.writeFileSync(mark, `${P.HOST} ${LIVING} 2026-12-02T22:54:00.000Z\n`)
    const e = await refused(P.join(o))
    expect(e.code).toBe(39)
    expect(e.message).toContain(`(process ${LIVING} of this machine, since 2026-12-02T22:54:00.000Z)`)
    // (the mark names no hour at which its process began: it cannot be told from a join at work, and what is
    // not certain gets no wait. The way on is the one that needs no hand)
    expect(e.way).toBe('new-out')
    // a join on another machine cannot be seen from here: its mark is never taken over, and the line names the way on that needs no hand
    const far = `x${P.HOST} ${GONE} 2026-12-02T22:54:00.000Z\n`
    fs.writeFileSync(mark, far)
    const e2 = await refused(P.join(o))
    expect(e2.code).toBe(39)
    expect(e2.way).toBe('new-out')
    expect(e2.message).toContain(`names a join on another machine (x${P.HOST}, process ${GONE}, since 2026-12-02T22:54:00.000Z)`)
    expect(e2.message).toContain('The mark is not touched. Call the same line again when it has ended there. If its mark stays (a hard end there leaves it, and this machine never takes it over), name another file with --out (the join begins there with the first part)')
    expect(e2.message).not.toMatch(/remove|by hand/)
    expect(fs.readFileSync(mark, 'utf8')).toBe(far)
    // a mark that names nothing and is of this moment: a join that is just taking the target
    fs.writeFileSync(mark, '')
    const e3 = await refused(P.join(o))
    expect(e3.code).toBe(39)
    expect(e3.way).toBe('wait')
    expect(cut(e3).next).toBe(null)
    expect(e3.message).toContain('is taking')
    // not one refusal touched the unfinished file
    expect(fs.readFileSync(`${out}.unfinished`).equals(left)).toBe(true)
    // the same empty file, a minute old: no mark in the making any more, and beside a target nobody can tell whose
    // it is (the rest of a hard end, or another's). It is not taken over: the call ends with code 36 and the way on
    const old = new Date(Date.now() - 60_000)
    fs.utimesSync(mark, old, old)
    const out2 = path.join(root, 'without.mp4')
    fs.renameSync(mark, `${out2}.unfinished.lock`)
    const asLaid = fs.statSync(`${out2}.unfinished.lock`, { bigint: true }).mtimeNs
    const e4 = await refused(P.join({ ...o, name: 'Snow Globe - Without Prompt - 3840x2160.mp4', out: out2 }))
    expect(e4.code).toBe(36)
    expect(e4.message).toContain(`${out2}.unfinished.lock is there and holds nothing.`)
    expect(e4.message).toContain('To go on, name another file with --out (the join begins there with the first part)')
    expect(fs.readFileSync(`${out2}.unfinished.lock`, 'utf8')).toBe('')
    expect(fs.statSync(`${out2}.unfinished.lock`, { bigint: true }).mtimeNs).toBe(asLaid)
    expect(await P.join({ ...o, name: 'Snow Globe - Without Prompt - 3840x2160.mp4', out: path.join(root, 'without-2.mp4') })).toMatchObject({ ok: true, state: 'DONE', partsFetched: 1 })
    // THE MARK OF THE PROCESS THAT HAS ENDED (from version 1.4.4 on): it lies beside a target and in no parts folder
    // of the tool, so it is not taken over and not taken away. Code 39 (Order 652, ruling 1), the way on that needs
    // no hand, and what the ended join wrote is named with its size. Not a byte beside the target has changed
    const gone = `${P.HOST} ${GONE} 2026-12-02T22:54:00.000Z\n`
    fs.writeFileSync(mark, gone)
    const laid = fs.statSync(mark, { bigint: true })
    const e5 = await refused(P.join(o))
    expect(e5.code).toBe(39)
    expect(e5.code).toBe(P.CODE.BUSY)
    expect(e5.way).toBe('new-out')
    // (b) WHAT WAS LEFT AND WHERE: the mark with its process and its hour, and what the ended join wrote, with its size
    expect(e5.message).toContain(`${mark} is what a join of this machine left that was ended hard (process ${GONE}, since 2026-12-02T22:54:00.000Z).`)
    // (c) NOTHING OF IT WAS TOUCHED
    expect(e5.message).toContain('So the mark is not taken over, and nothing of what was left there is touched.')
    // (a) THE WAY ON AS ONE LINE THAT CAN BE RUN AS IT STANDS: the same call with a file for --out at whose name
    // nothing stands and with which no name there begins
    const next = oneLine(['node', TOOL, 'join', '--repo', origin, '--branch', BRANCH, '--name', name, '--out', path.join(root, 'with.2.mp4'), '--scratch', path.join(root, 'scratch')])
    expect(cut(e5).next).toBe(next)
    // (the words name the shell that the line is written for, beside the line: Order 656, ruling 1)
    expect(cut(e5).shell).toBe(SHELL_HERE)
    expect(e5.message.endsWith(`. The new value stands in the field newOut. As one line for ${SHELL_HERE}: ${next}`)).toBe(true)
    // THE NEW VALUE AS A TYPED FIELD (Order 656, ruling 3): a whole path under a fixed name, so that a caller that
    // is a program never reads words and never cuts a line apart
    expect(P.NEW_VALUE).toEqual({ 'new-out': 'newOut', 'new-scratch': 'newScratch' })
    expect(e5.more.newOut).toBe(path.join(root, 'with.2.mp4'))
    // the command says the same in its last line: the code, the words with the line at their end, the way as one
    // word, and the new value in its field
    const told = cli(['join', '--repo', origin, '--branch', BRANCH, '--name', name, '--out', out, '--scratch', path.join(root, 'scratch')])
    expect({ code: told.code, ok: told.last.ok, said: told.last.code, way: told.last.way, newOut: told.last.newOut, newScratch: told.last.newScratch }).toEqual({ code: 39, ok: false, said: 39, way: 'new-out', newOut: path.join(root, 'with.2.mp4'), newScratch: undefined })
    console.log(`MEASURED (${process.platform}) the last line of JSON of a join that ends at the mark a hard end left: ${told.lines.at(-1)}`)
    expect(told.last.error).toBe(e5.message)
    expect(told.err).toBe(`film-parts: ${e5.message}\n`)
    // A FOLDER WITH AN ORDINARY LEGAL NAME (Order 656, ruling 1): a blank, an apostrophe, a dollar sign, a percent
    // sign, an ampersand, brackets, an exclamation mark. The line is given all the same, and it is run below
    const legal = path.join(root, "it's a $HOME 100% & (new) folder!")
    fs.mkdirSync(legal)
    const inLegal = path.join(legal, 'with.mp4')
    fs.writeFileSync(`${inLegal}.unfinished.lock`, gone)
    const e9 = await refused(P.join({ ...o, out: inLegal }))
    expect({ code: e9.code, way: e9.way, newOut: e9.more.newOut, shell: cut(e9).shell }).toEqual({ code: 39, way: 'new-out', newOut: path.join(legal, 'with.2.mp4'), shell: SHELL_HERE })
    const next9 = oneLine(['node', TOOL, 'join', '--repo', origin, '--branch', BRANCH, '--name', name, '--out', path.join(legal, 'with.2.mp4'), '--scratch', path.join(root, 'scratch')])
    expect(cut(e9).next).toBe(next9)
    expect(fs.readFileSync(`${inLegal}.unfinished.lock`, 'utf8')).toBe(gone)
    expect(fs.readdirSync(legal)).toEqual(['with.mp4.unfinished.lock'])
    // WHERE THE LINE CANNOT BE WRITTEN WHOLE, NO PLACE IS OFFERED (from version 1.4.6 on): the way on is stop, no
    // typed value stands, and the words say why and name what must be changed first. Here the library lies alone,
    // without the command beside it, in a program of its own
    const lone = path.join(root, 'lone')
    fs.mkdirSync(path.join(lone, 'lib'), { recursive: true })
    fs.copyFileSync(LIB, path.join(lone, 'lib', 'film-parts.mjs'))
    fs.writeFileSync(path.join(lone, 'call.mjs'), ["import * as P from './lib/film-parts.mjs'", 'try {', '  await P.join(JSON.parse(process.argv[2]))', "  console.log('null')", '} catch (e) {', '  console.log(JSON.stringify({ code: e.code, way: e.way, message: e.message, more: e.more }))', '}'].join('\n'))
    const alone = spawnSync(process.execPath, [path.join(lone, 'call.mjs'), JSON.stringify({ repo: origin, branch: BRANCH, name, out, scratch: path.join(root, 'scratch') })], { encoding: 'utf8', windowsHide: true })
    const e10 = JSON.parse(alone.stdout.split('\n').filter(Boolean).at(-1) ?? 'null')
    expect({ code: e10.code, way: e10.way, newOut: e10.more.newOut, next: cut(e10).next, field: cut(e10).field }).toEqual({ code: 39, way: 'stop', newOut: undefined, next: null, field: null })
    expect(e10.message.endsWith(`. No other file for --out is offered in ${root}, where the call chose: the next line cannot be written whole for ${SHELL_HERE}, because the command does not lie beside this library. Nothing more is called by itself. This must be changed first: lay the command film-parts.mjs into the folder above this library again, where it is looked for. Then call the line again`)).toBe(true)
    expect(e5.message).toContain('It lies in no parts folder of this tool, and there this tool takes nothing away that it finds')
    expect(e5.message).toContain('To go on, name another file with --out (the join begins there with the first part)')
    expect(e5.message).toContain(`What stands at ${out}.unfinished (${left.length} bytes) stays as it is`)
    expect(e5.message).not.toMatch(/remove|by hand/)
    expect(e5.more).toMatchObject({ mark, atWork: { machine: P.HOST, process: GONE } })
    expect(fs.readFileSync(mark, 'utf8')).toBe(gone)
    const stillLaid = fs.statSync(mark, { bigint: true })
    expect([stillLaid.ino, stillLaid.mtimeNs, stillLaid.nlink]).toEqual([laid.ino, laid.mtimeNs, 1n])
    expect(fs.readFileSync(`${out}.unfinished`).equals(left)).toBe(true)
    expect(fs.readdirSync(root).filter((n) => n.startsWith('with.mp4')).sort()).toEqual(['with.mp4.unfinished', 'with.mp4.unfinished.json', 'with.mp4.unfinished.lock'])
    // THE LINE IS RUN AS IT STANDS IN THE SHELL THAT THE WORDS NAME (sh here; on Windows it is PowerShell: Windows
    // PowerShell 5.1, and PowerShell 7 too where the machine has it): another file for --out is joined from the
    // first part, and its last line says that the work is whole. Every shell joins the film anew.
    // (Only tests start a shell, because that is what they prove. The tool itself never does.)
    for (const [line, file] of [[next, path.join(root, 'with.2.mp4')], [next9, path.join(legal, 'with.2.mp4')]]) {
      const ran = runLine(line, SHELL_HERE, () => fs.rmSync(file, { force: true }))
      expect(ran.length).toBeGreaterThan(0)
      for (const r of ran) {
        expect({ shell: r.shell, code: r.code, err: r.code === 0 ? '' : r.err }).toEqual({ shell: r.shell, code: 0, err: '' })
        expect(r.last).toMatchObject({ ok: true, state: 'DONE', partsResumed: 0, partsFetched: 4, sha256: sha256(bytes), way: 'done' })
      }
      expect(fs.readFileSync(file).equals(bytes)).toBe(true)
      console.log(`MEASURED (${process.platform}) the line of the way on, run as it stands in ${ran.map((r) => r.shell).join(' and in ')}, joined the film whole each time: ${line}`)
    }
    fs.rmSync(path.join(legal, 'with.2.mp4'))
    // and the next line that the tool would name now is another one again: nothing is ever named twice
    expect(cut(await refused(P.join(o))).next).toBe(next.replace('with.2.mp4', 'with.3.mp4'))
    expect(fs.readFileSync(mark, 'utf8')).toBe(gone)
    // a join that ends by itself gives its mark back: with no mark there, the same line goes on behind the second
    // proven part, as before
    fs.rmSync(mark)
    const j = await P.join(o)
    expect(j).toMatchObject({ ok: true, state: 'DONE', partsResumed: 2, partsFetched: 2, sha256: sha256(bytes) })
    expect(fs.readFileSync(out).equals(bytes)).toBe(true)
    // a hard end between the naming of the file and the tidying leaves its unfinished name, the record and the mark
    // beside the whole file: the next call answers that it is done, takes nothing away, and names what stays
    fs.linkSync(out, `${out}.unfinished`)
    fs.writeFileSync(`${out}.unfinished.json`, record)
    fs.writeFileSync(mark, gone)
    const done = await P.join(o)
    expect(done).toMatchObject({ ok: true, state: 'DONE', already: true, partsFetched: 0 })
    expect(done.note).toBe(`${out}.unfinished, ${out}.unfinished.json, ${mark} stay beside the film: a mark stands there that this call cannot take over (what a hard end left beside a target, or an empty file, is not taken away), and nothing is tidied without it. The film is whole`)
    expect(fs.statSync(`${out}.unfinished`, { bigint: true }).ino).toBe(fs.statSync(out, { bigint: true }).ino)
    expect(fs.readFileSync(`${out}.unfinished.json`, 'utf8')).toBe(record)
    expect(fs.readFileSync(mark, 'utf8')).toBe(gone)
    expect(fs.readFileSync(out).equals(bytes)).toBe(true)
    // with no mark there (a join whose last step the system held for a moment leaves the two names and no mark),
    // the next call makes its own mark, takes the two away and gives the mark back
    fs.rmSync(mark)
    const tidied = await P.join(o)
    expect(tidied).toMatchObject({ ok: true, state: 'DONE', already: true, partsFetched: 0 })
    expect(tidied.note).toBeUndefined()
    expect(fs.existsSync(`${out}.unfinished`)).toBe(false)
    expect(fs.existsSync(`${out}.unfinished.json`)).toBe(false)
    expect(fs.existsSync(mark)).toBe(false)
    expect(fs.readFileSync(out).equals(bytes)).toBe(true)
    // but not while a join that is there holds the mark: it is in its last step and tidies by itself
    fs.linkSync(out, `${out}.unfinished`)
    fs.writeFileSync(`${out}.unfinished.json`, record)
    fs.writeFileSync(mark, `${P.HOST} ${LIVING} 2026-12-02T22:54:00.000Z\n`)
    expect(await P.join(o)).toMatchObject({ ok: true, state: 'DONE', already: true, partsFetched: 0 })
    expect(fs.existsSync(`${out}.unfinished`)).toBe(true)
    expect(fs.existsSync(`${out}.unfinished.json`)).toBe(true)
    expect(fs.existsSync(mark)).toBe(true)
    fs.rmSync(`${out}.unfinished`)
    fs.rmSync(`${out}.unfinished.json`)
    fs.rmSync(mark)
    // and never a file at the unfinished name that is not that second name of the whole file: it is another's
    fs.writeFileSync(`${out}.unfinished`, 'the owner\'s own file')
    expect(await P.join(o)).toMatchObject({ ok: true, state: 'DONE', already: true, partsFetched: 0 })
    expect(fs.readFileSync(`${out}.unfinished`, 'utf8')).toBe('the owner\'s own file')
    fs.rmSync(`${out}.unfinished`)
    // a mark with this process's own number that this process does not hold is what a call left that is gone (such
    // a number comes again): it stays as well, and another file for --out is joined
    const out3 = path.join(root, 'three.mp4')
    const own = `${P.HOST} ${process.pid} 2026-12-02T22:54:00.000Z\n`
    fs.writeFileSync(`${out3}.unfinished.lock`, own)
    const e6 = await refused(P.join({ ...o, name: 'Exactly Three Parts.mp4', out: out3 }))
    expect(e6.code).toBe(39)
    expect(e6.way).toBe('new-out')
    expect(e6.message).toContain(`${out3}.unfinished.lock is what a join of this machine left that was ended hard (process ${process.pid}, since 2026-12-02T22:54:00.000Z).`)
    // (nothing stands at the unfinished name there, so the line names none)
    expect(e6.message).not.toContain('What stands at')
    expect(fs.readFileSync(`${out3}.unfinished.lock`, 'utf8')).toBe(own)
    expect(await P.join({ ...o, name: 'Exactly Three Parts.mp4', out: path.join(root, 'three-2.mp4') })).toMatchObject({ ok: true, state: 'DONE', partsFetched: 3 })
    // nothing stays beside the films but the two marks that are not the tool's to take: the empty file that is
    // nobody's (still there, still empty, its time unchanged) and the mark that a call left that is gone
    expect(fs.readdirSync(root).filter((n) => n.endsWith('.mp4') || n.includes('.mp4.')).sort()).toEqual(['three-2.mp4', 'three.mp4.unfinished.lock', 'with.2.mp4', 'with.mp4', 'without-2.mp4', 'without.mp4.unfinished.lock'])
    expect(fs.readFileSync(`${out2}.unfinished.lock`, 'utf8')).toBe('')
    expect(fs.statSync(`${out2}.unfinished.lock`, { bigint: true }).mtimeNs).toBe(asLaid)
    // the look at a process itself: this one and its parent are there, no number below 1 names one
    expect(P.alive(process.pid)).toBe(true)
    expect(P.alive(process.ppid)).toBe(true)
    expect(P.alive(0)).toBe(false)
    expect(P.alive(-1)).toBe(false)
    expect(P.alive(Number.NaN)).toBe(false)
    // a process that has ended is not there (three tries: a number can come again at once)
    expect([1, 2, 3].some(() => !P.alive(spawnSync(process.execPath, ['-e', '']).pid))).toBe(true)
  }, 240_000)

  it('takes away the scratch folder that a hard end left by the record beside it, and no other: not a living call\'s, not another machine\'s, not a kept one, and none by its name alone', async () => {
    const { root, origin } = await ownOrigin()
    const scratch = path.join(root, 'scratch')
    const home = path.join(scratch, P.SCRATCH_HOME)
    const LIVING = 2147480001
    const GONE = 2147480002
    const alive = (pid: number) => pid === LIVING
    fs.mkdirSync(home, { recursive: true, mode: 0o700 })
    /** A folder with a part in it, as a hard end leaves one. */
    const folder = (dir: string) => {
      fs.mkdirSync(path.join(dir, 'part-3'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'part-3', 'pack'), randomBytes(PART))
    }
    /** The record of a scratch folder, as the tool writes it, and the name of such a folder. */
    const record = (id: string, pid: number, machine = P.HOST) => `${JSON.stringify({ tool: 'film-parts', scratch: id, machine, process: pid, since: '2026-12-02T22:54:00.000Z' })}\n`
    const id = (pid: number, tail: string, machine = P.HOST) => `${machine}-${pid}-${tail}`
    const lay = (name: string, text: string | null, what: 'folder' | 'file' | 'nothing' = 'folder') => {
      if (what === 'folder') folder(path.join(home, name))
      if (what === 'file') fs.writeFileSync(path.join(home, name), 'a file')
      if (text !== null) fs.writeFileSync(path.join(home, `${name}.owner`), text)
      return [...(what === 'nothing' ? [] : [name]), ...(text === null ? [] : [`${name}.owner`])]
    }
    // WHAT GOES: the folder that a hard end left, with its record; and a record alone (the end came before the folder)
    lay(id(GONE, '00000001'), record(id(GONE, '00000001'), GONE))
    lay(id(GONE, '00000002'), record(id(GONE, '00000002'), GONE), 'nothing')
    // WHAT STAYS
    const stay = [
      // a living call's, another machine's, and one that was kept
      ...lay(id(LIVING, '00000003'), record(id(LIVING, '00000003'), LIVING)),
      ...lay(id(GONE, '00000004', `x${P.HOST}`), record(id(GONE, '00000004', `x${P.HOST}`), GONE, `x${P.HOST}`)),
      ...lay('kept-00000005', null),
      // a folder of a call's name with no record beside it: by its name alone nothing is taken
      ...lay(id(GONE, '00000006'), null),
      // a record that says anything else: another folder, another process, other bytes
      ...lay(id(GONE, '00000007'), record(id(GONE, '00000001'), GONE)),
      ...lay(id(GONE, '00000008'), record(id(GONE, '00000008'), LIVING)),
      ...lay(id(GONE, '00000009'), 'mine\n'),
      // a record with a second name, and a record beside which no folder stands but a file
      ...lay(id(GONE, '0000000a'), record(id(GONE, '0000000a'), GONE)),
      'a-second-name',
      ...lay(id(GONE, '0000000b'), record(id(GONE, '0000000b'), GONE), 'file'),
    ].sort()
    fs.linkSync(path.join(home, `${id(GONE, '0000000a')}.owner`), path.join(home, 'a-second-name'))
    // what a version before left directly in the place, known by its name alone, and a folder of the user's own
    const before = `film-parts-${P.HOST}-${GONE}-AbCdEf`
    folder(path.join(scratch, before))
    folder(path.join(scratch, 'not-ours'))
    const place = [P.SCRATCH_HOME, before, 'not-ours'].sort()

    const r = await P.sums({ repo: origin, branch: BRANCH, scratch, alive })
    expect(r).toMatchObject({ ok: true, state: 'DONE', leftoversRemoved: 1 })
    expect(fs.readdirSync(home).sort()).toEqual(stay)
    expect(fs.readdirSync(scratch).sort()).toEqual(place)
    // a folder that is kept gets a name that no later call takes away, and no record
    const k = await P.sums({ repo: origin, branch: BRANCH, scratch, alive, keepScratch: true })
    expect(k.leftoversRemoved).toBe(0)
    expect(path.dirname(k.kept)).toBe(home)
    expect(path.basename(k.kept)).toMatch(/^kept-[0-9a-f]{8}$/)
    const j = await P.join({ repo: origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', out: path.join(root, 'three.mp4'), scratch, alive: () => false })
    // with no process there at all the folder of the one that was living goes too, with its record; nothing else does
    expect(j).toMatchObject({ ok: true, state: 'DONE', leftoversRemoved: 1 })
    const gone = [id(LIVING, '00000003'), `${id(LIVING, '00000003')}.owner`]
    expect(fs.readdirSync(home).sort()).toEqual([...stay.filter((n) => !gone.includes(n)), path.basename(k.kept)].sort())
    expect(fs.readdirSync(scratch).sort()).toEqual(place)

    // ONE CALL AT A TIME TAKES AWAY. While another holds the mark for it, this call takes nothing and does its own work
    const again = id(GONE, '0000000c')
    lay(again, record(again, GONE))
    fs.writeFileSync(path.join(home, 'sweep.lock'), `${P.HOST} ${LIVING} 2026-12-02T22:54:00.000Z\n`)
    expect(await P.sums({ repo: origin, branch: BRANCH, scratch, alive })).toMatchObject({ ok: true, state: 'DONE', leftoversRemoved: 0 })
    expect(fs.existsSync(path.join(home, again, 'part-3', 'pack'))).toBe(true)
    expect(fs.readFileSync(path.join(home, 'sweep.lock'), 'utf8')).toBe(`${P.HOST} ${LIVING} 2026-12-02T22:54:00.000Z\n`)
    // THE MARK OF A CALL THAT IS GONE, IN THE SCRATCH PLACE OF SUMS AND JOIN (from version 1.4.4 on): that place is
    // no parts folder of the tool, so the mark is not taken over and not taken away. Nothing is taken away there
    // while it lies there: the call ends with code 39 (Order 652, ruling 1) and names the way on as one line that
    // can be run as it stands, and nothing was fetched
    const goneMark = `${P.HOST} ${GONE} 2026-12-02T22:54:00.000Z\n`
    fs.writeFileSync(path.join(home, 'sweep.lock'), goneMark)
    const laid = fs.statSync(path.join(home, 'sweep.lock'), { bigint: true })
    const seen = watched()
    for (const call of [() => P.sums({ repo: origin, branch: BRANCH, scratch, alive, git: seen.git }), () => P.join({ repo: origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', out: path.join(root, 'three-b.mp4'), scratch, alive, git: seen.git })]) {
      const e = await refused(call())
      expect(e.code).toBe(P.CODE.BUSY)
      expect(e.code).toBe(39)
      expect(e.way).toBe('new-scratch')
      expect(e.message).toContain(`${path.join(home, 'sweep.lock')} is what a call of this machine left that was ended hard (process ${GONE}, since 2026-12-02T22:54:00.000Z).`)
      expect(e.message).toContain('So the mark is not taken over, and nothing of what was left there is touched. To go on, name another place with --scratch (nothing was fetched)')
      // (the new place lies INSIDE the one that was named, Order 656 ruling 2, and stands as a typed value too)
      expect(e.more.newScratch).toBe(path.join(scratch, 'film-parts-place-2'))
      expect({ field: cut(e).field, shell: cut(e).shell }).toEqual({ field: 'newScratch', shell: SHELL_HERE })
      expect(cut(e).next!.startsWith(`node ${valueIn(TOOL)} `)).toBe(true)
      expect(cut(e).next!.endsWith(` --scratch ${valueIn(path.join(scratch, 'film-parts-place-2'))}`)).toBe(true)
      expect(e.message).not.toMatch(/remove|by hand/)
    }
    expect(seen.calls).toEqual([])
    expect(fs.readFileSync(path.join(home, 'sweep.lock'), 'utf8')).toBe(goneMark)
    const after = fs.statSync(path.join(home, 'sweep.lock'), { bigint: true })
    expect([after.ino, after.mtimeNs, after.nlink]).toEqual([laid.ino, laid.mtimeNs, 1n])
    expect(fs.existsSync(path.join(home, again, 'part-3', 'pack'))).toBe(true)
    expect(fs.existsSync(path.join(root, 'three-b.mp4'))).toBe(false)
    expect(fs.readdirSync(home).filter((n) => n.startsWith('sweep')).sort()).toEqual(['sweep.lock'])
    // (the try of the new place left nothing there)
    expect(fs.existsSync(path.join(scratch, 'film-parts-place-2'))).toBe(false)
    // the command carries the typed value in its last line, and the line is run as it stands in the shell it names:
    // another place for --scratch goes on, inside the one that the caller chose
    const told = cli(['sums', '--repo', origin, '--branch', BRANCH, '--scratch', scratch])
    expect({ code: told.code, way: told.last.way, newScratch: told.last.newScratch, newOut: told.last.newOut }).toEqual({ code: 39, way: 'new-scratch', newScratch: path.join(scratch, 'film-parts-place-2'), newOut: undefined })
    console.log(`MEASURED (${process.platform}) the last line of JSON of sums that ends at the mark a hard end left in the scratch place: ${told.lines.at(-1)}`)
    const line = cut({ message: told.last.error })
    expect(line.next).toBe(oneLine(['node', TOOL, 'sums', '--repo', origin, '--branch', BRANCH, '--scratch', path.join(scratch, 'film-parts-place-2')]))
    for (const r of runLine(line.next!, line.shell!)) {
      expect({ shell: r.shell, code: r.code, err: r.code === 0 ? '' : r.err }).toEqual({ shell: r.shell, code: 0, err: '' })
      expect(r.last).toMatchObject({ ok: true, state: 'DONE', way: 'done' })
    }
    console.log(`MEASURED (${process.platform}) the line of the way on, run as it stands in ${line.shell}, summed in the new place: ${line.next}`)
    expect(await P.sums({ repo: origin, branch: BRANCH, scratch: path.join(scratch, 'film-parts-place-2'), alive })).toMatchObject({ ok: true, state: 'DONE', leftoversRemoved: 0 })
    expect(fs.readFileSync(path.join(home, 'sweep.lock'), 'utf8')).toBe(goneMark)
  }, 240_000)

  it('the tool\'s own folder in a scratch place must be a real folder of this user: anything else at its name ends the call with code 42 and is not touched', async () => {
    const { origin } = await theSending()
    const root = room()
    const refusedAt = async (scratch: string, why: string) => {
      const e = await refused(P.sums({ repo: origin, branch: BRANCH, scratch }))
      expect(e.code).toBe(P.CODE.DISK)
      expect(e.code).toBe(42)
      expect(e.message).toContain(`the scratch place ${scratch} cannot be used: ${path.join(scratch, P.SCRATCH_HOME)} ${why}. It is not touched, and nothing was fetched`)
      expect(e.message).toContain('name another place with --scratch')
      const e2 = await refused(P.join({ repo: origin, branch: BRANCH, name: 'One.mp4', out: path.join(root, 'one.mp4'), scratch }))
      expect(e2.code).toBe(42)
      // (the words are the same for sums and join; the way is the same word, and each gets its own line whole)
      expect(cut(e2).words).toBe(cut(e).words)
      expect([e.way, e2.way]).toEqual(['new-scratch', 'new-scratch'])
      const inside = path.join(scratch, 'film-parts-place-2')
      expect([e.more.newScratch, e2.more.newScratch]).toEqual([inside, inside])
      expect(cut(e).next).toBe(oneLine(['node', TOOL, 'sums', '--repo', origin, '--branch', BRANCH, '--scratch', inside]))
      expect(cut(e2).next).toBe(oneLine(['node', TOOL, 'join', '--repo', origin, '--branch', BRANCH, '--name', 'One.mp4', '--out', path.join(root, 'one.mp4'), '--scratch', inside]))
      // (the try of the new place left nothing there)
      expect(fs.existsSync(inside)).toBe(false)
    }
    // a file at its name
    const a = path.join(root, 'a')
    fs.mkdirSync(a)
    fs.writeFileSync(path.join(a, P.SCRATCH_HOME), 'a file')
    await refusedAt(a, 'is there and is no folder')
    expect(fs.readFileSync(path.join(a, P.SCRATCH_HOME), 'utf8')).toBe('a file')
    if (process.platform !== 'win32') {
      // a folder in which other users may write
      const b = path.join(root, 'b')
      fs.mkdirSync(path.join(b, P.SCRATCH_HOME), { recursive: true })
      fs.chmodSync(path.join(b, P.SCRATCH_HOME), 0o777)
      await refusedAt(b, 'is a folder in which other users may write')
      expect(fs.readdirSync(path.join(b, P.SCRATCH_HOME))).toEqual([])
      // a link that leads to a folder elsewhere
      const c = path.join(root, 'c')
      const elsewhere = path.join(root, 'elsewhere')
      fs.mkdirSync(c)
      fs.mkdirSync(elsewhere)
      fs.symlinkSync(elsewhere, path.join(c, P.SCRATCH_HOME))
      await refusedAt(c, 'is there and is no folder')
      expect(fs.readdirSync(elsewhere)).toEqual([])
    }
    // and a place with a folder of its own from a call before is gone on with
    const d = path.join(root, 'd')
    fs.mkdirSync(path.join(d, P.SCRATCH_HOME), { recursive: true, mode: 0o700 })
    expect(await P.sums({ repo: origin, branch: BRANCH, scratch: d })).toMatchObject({ ok: true, state: 'DONE' })
    expect(fs.readdirSync(d)).toEqual([])
  })

  it.runIf(process.platform === 'win32' || process.getuid?.() !== 0)('a scratch folder that the system did not let go keeps its record, and a later call takes it away by that record', async () => {
    const { origin } = await theSending()
    const root = room()
    const scratch = path.join(root, 'scratch')
    const home = path.join(scratch, P.SCRATCH_HOME)
    let release: (() => Promise<void>) | null = null
    let fetches = 0
    const holding: Git = async (args, o) => {
      const r = await P.runGit(args, o)
      if (word(args) === 'fetch' && ++fetches === 1) release = holdFolder(path.join(o.gitDir, 'objects'))
      return r
    }
    try {
      const r: any = await P.sums({ repo: origin, branch: BRANCH, scratch, git: holding, tidyMs: 300 })
      expect(r).toMatchObject({ ok: true, state: 'DONE' })
      expect(r.leftBehind.length).toBe(1)
      const stayed = path.basename(r.leftBehind[0])
      // the folder stands in the tool's own folder with its record, which names it, this machine and this process
      expect(path.dirname(r.leftBehind[0])).toBe(home)
      expect(fs.readdirSync(home).sort()).toEqual([stayed, `${stayed}.owner`])
      expect(JSON.parse(fs.readFileSync(path.join(home, `${stayed}.owner`), 'utf8'))).toMatchObject({ tool: 'film-parts', scratch: stayed, machine: P.HOST, process: process.pid })
      // while the system still holds it, the next call cannot take it away and does its own work beside it
      expect(await P.sums({ repo: origin, branch: BRANCH, scratch })).toMatchObject({ ok: true, state: 'DONE', leftoversRemoved: 0 })
      expect(fs.readdirSync(home).sort()).toEqual([stayed, `${stayed}.owner`])
      // the system lets go: the next call takes the folder away by its record, and nothing is left in the place
      await release!()
      release = null
      expect(await P.sums({ repo: origin, branch: BRANCH, scratch })).toMatchObject({ ok: true, state: 'DONE', leftoversRemoved: 1 })
      expect(fs.readdirSync(scratch)).toEqual([])
    } finally {
      await (release as (() => Promise<void>) | null)?.()
    }
  })
})

describe('film-parts: nothing is cloned, and no other branch arrives', () => {
  it('join and sums fetch the one branch alone, at depth 1 and without its files, then each part by its name', async () => {
    const { root, origin, f } = await ownOrigin()
    const ours = allOf(origin, `refs/heads/${BRANCH}`)
    const others = new Set([...allOf(origin, 'refs/heads/main'), ...allOf(origin, 'refs/heads/other/work'), ...allOf(origin, 'refs/tags/v1')])
    expect(others.size).toBe(9)
    const headTree = new Set(g(origin, ['rev-list', '--objects', '--no-walk', `refs/heads/${BRANCH}`]).split('\n').filter(Boolean).map((l) => l.split(' ')[0]))
    for (const run of ['sums', 'join'] as const) {
      const scratch = path.join(root, `scratch-${run}`)
      const w = watched()
      const o = { repo: origin, branch: BRANCH, scratch, keepScratch: true, git: w.git }
      const r = run === 'sums' ? await P.sums(o) : await P.join({ ...o, name: 'Exactly Three Parts.mp4', out: path.join(root, 'three.mp4') })
      expect(r.ok).toBe(true)
      expect(r.kept).toContain(scratch)
      // the words of git that were used: no clone, no pull, no remote update ("remote" is the question where git
      // would go, and nothing else)
      expect([...w.words()].sort()).toEqual(['cat-file', 'config', 'fetch', 'init', 'ls-remote', 'ls-tree', 'remote', 'rev-parse'])
      for (const a of w.of('remote')) expect(a).toEqual(['remote', 'get-url', '--all', 'origin'])
      // no call that reaches origin is handed its address: each names origin, in a folder where git was asked
      // where it would go, and each names git's own program for the far end
      for (const a of w.calls.filter((c) => ['ls-remote', 'fetch'].includes(word(c)))) {
        expect(a).not.toContain(origin)
        expect(a.filter((x) => x === 'origin').length).toBe(1)
        expect(a).toContain('--upload-pack=git-upload-pack')
        expect(w.calls[w.calls.indexOf(a) - 1].slice(0, 2)).toEqual(word(a) === 'ls-remote' ? ['remote', 'get-url'] : w.of('fetch')[0] === a ? ['ls-remote', '--quiet'] : ['remote', 'get-url'])
      }
      // origin is asked once what it can do, for the names of the one branch, before anything is fetched
      expect(w.of('ls-remote')).toEqual([['ls-remote', '--quiet', '--upload-pack=git-upload-pack', 'origin', `refs/heads/${BRANCH}`]])
      expect(w.calls.findIndex((a) => word(a) === 'ls-remote')).toBeLessThan(w.calls.findIndex((a) => word(a) === 'fetch'))
      const fetches = w.of('fetch')
      expect(fetches[0]).toEqual(['fetch', '--quiet', '--depth', '1', '--filter=blob:none', '--no-tags', '--upload-pack=git-upload-pack', 'origin', `+refs/heads/${BRANCH}:refs/film-parts/head`])
      // every other fetch takes one file by its 40 characters
      for (const a of fetches.slice(1)) {
        expect(a.slice(0, 5)).toEqual(['fetch', '--no-tags', '--progress', '--upload-pack=git-upload-pack', 'origin'])
        expect(a.length).toBe(6)
        expect(a[5]).toMatch(/^[0-9a-f]{40}$/)
        expect(headTree.has(a[5])).toBe(true)
      }
      expect(fetches.length).toBe(1 + 3 + (run === 'sums' ? 8 : 3))
      // the count of the answer is of parts alone: the manifest and the two marks are not among it
      expect(r.partsFetched).toBe(run === 'sums' ? 8 : 3)
      const folders = gitFolders(scratch)
      expect(folders.length).toBe(fetches.length)
      const tip = folders.find((x) => path.basename(x.dir) === 'tip')!
      expect(tip.refs).toEqual(['refs/film-parts/head'])
      // the head came without one file: a commit and its trees
      for (const oid of tip.objects) expect(g(origin, ['cat-file', '-t', oid]).trim()).not.toBe('blob')
      for (const x of folders) {
        if (x !== tip) {
          expect(x.refs).toEqual([])
          expect(x.objects.length).toBe(1)
        }
        for (const oid of x.objects) {
          expect(others.has(oid)).toBe(false)
          expect(ours.has(oid)).toBe(true)
          // and nothing of the branch's own past: the last commit alone
          expect(headTree.has(oid)).toBe(true)
        }
      }
      // the folder of the head keeps no way to fetch by itself: no origin and no promise of a missing file stand in
      // it. git as it comes, without the tool's own environment, gets there neither another branch nor a part
      const asItComes = { ...process.env }
      delete asItComes.GIT_NO_LAZY_FETCH
      const plain = (args: string[]) => spawnSync('git', ['--git-dir', tip.dir, ...args], { env: asItComes }).status
      expect(plain(['config', '--local', '--get-regexp', '^(remote\\..*|extensions\\..*)$'])).toBe(1)
      expect(plain(['cat-file', '-e', g(origin, ['rev-parse', 'refs/heads/main']).trim()])).not.toBe(0)
      expect(fetches[1].at(-1)).toMatch(/^[0-9a-f]{40}$/)
      expect(plain(['cat-file', '-e', fetches[1].at(-1)!])).not.toBe(0)
      expect(plain(['fetch', '--quiet', 'origin'])).not.toBe(0)
      expect(gitFolders(scratch).find((x) => path.basename(x.dir) === 'tip')!.objects).toEqual(tip.objects)
    }
    expect(fs.readFileSync(path.join(root, 'three.mp4')).equals(f.files.get('Exactly Three Parts.mp4')!)).toBe(true)
  })

  it('send makes the git folder of a call with git init, takes no other branch into it, and takes it away with the call', async () => {
    const { root, origin } = await ownOrigin()
    const w = watched()
    const look = lookedInto(w.git)
    const f2 = makeFilm(root, { 'Another.mp4': randomBytes(1500) }, 'film-b')
    const clone2 = path.join(root, 'parts-b')
    await sendIt(f2, origin, clone2, { git: look.git }).run
    expect(w.words().has('clone')).toBe(false)
    // git init twice: the git folder of the call, in the tool's own folder inside the parts folder, and a small folder
    // in it for the manifest that stood on the branch before (it is read to see that the branch is the tool's own)
    const folder = look.atTheEnd()
    expect(path.dirname(folder.dir)).toBe(path.join(clone2, P.SCRATCH_HOME))
    expect(path.basename(folder.dir)).toMatch(new RegExp(`^${P.HOST}-${process.pid}-[0-9a-f]{8}$`))
    const read = path.join(folder.dir, 'film-parts-read')
    expect(w.of('init')).toEqual([['init', '--quiet', '--template=', '--bare', folder.dir], ['init', '--quiet', '--template=', '--bare', read]])
    expect(w.of('fetch').filter((a) => a.includes('--filter=blob:none')).length).toBe(1)
    expect(w.of('fetch').length).toBe(2)
    // what stood in it at the call's end: the two names of the tool, and nothing of another branch
    const others = new Set([...allOf(origin, 'refs/heads/main'), ...allOf(origin, 'refs/heads/other/work'), ...allOf(origin, 'refs/tags/v1')])
    for (const ref of folder.refs) expect(ref === `refs/heads/${BRANCH}` || ref === 'refs/film-parts/origin').toBe(true)
    expect(folder.objects.length).toBeGreaterThan(0)
    for (const oid of folder.objects) expect(others.has(oid)).toBe(false)
    // and it went with the call, with the record beside it and the tool's folder around it: the mark alone stays
    expect(fs.readdirSync(clone2)).toEqual(['film-parts.json'])
    // a folder that is another checkout, or holds other files, is not taken for the parts
    const other = path.join(root, 'someone-elses')
    spawnSync('git', ['init', '--quiet', other])
    const blob = g(path.join(other, '.git'), ['hash-object', '-w', '--stdin'], 'x').trim()
    const tree = g(path.join(other, '.git'), ['mktree'], `100644 blob ${blob}\tx\n`).trim()
    g(path.join(other, '.git'), ['update-ref', 'refs/heads/work', g(path.join(other, '.git'), ['commit-tree', tree, '-m', 'work']).trim()])
    expect((await refused(sendIt(f2, origin, other).run)).message).toMatch(/is no parts folder that this tool made/)
    const plain = path.join(root, 'plain')
    fs.mkdirSync(plain)
    fs.writeFileSync(path.join(plain, 'notes.txt'), 'x')
    expect((await refused(sendIt(f2, origin, plain).run)).message).toMatch(/is no parts folder that this tool made/)
    // A PARTS FOLDER OF A VERSION BEFORE 1.4.0 holds one git folder for all calls, .git. Such a folder is not read,
    // not written and not removed, whatever stands in it: here a name of another's work, and git's lock that a
    // hard end in the middle of a fetch left there, at which every later call of that version ended with code 39
    const old = path.join(root, 'parts-of-before')
    spawnSync('git', ['init', '--quiet', '--template=', old])
    fs.writeFileSync(path.join(old, 'film-parts.json'), P.PARTS_FOLDER_MARK)
    const inOld = path.join(old, '.git')
    const blob2 = g(inOld, ['hash-object', '-w', '--stdin'], 'x').trim()
    const tree2 = g(inOld, ['mktree'], `100644 blob ${blob2}\tx\n`).trim()
    g(inOld, ['update-ref', 'refs/heads/work', g(inOld, ['commit-tree', tree2, '-m', 'work']).trim()])
    fs.writeFileSync(path.join(inOld, 'shallow.lock'), '')
    const asItWas = picture(old)
    const workedIn: string[] = []
    const w2 = watched((_word, _args, _n, o) => {
      if (o?.gitDir) workedIn.push(o.gitDir)
      return undefined
    })
    expect(await sendIt(f2, origin, old, { git: w2.git }).run).toMatchObject({ ok: true, state: 'DONE', sent: { parts: 0 } })
    expect(picture(old)).toBe(asItWas)
    expect(fs.readdirSync(old).sort()).toEqual(['.git', 'film-parts.json'])
    // (no call of git was given that folder, as the folder to work in or by its name)
    expect(workedIn.length).toBeGreaterThan(0)
    expect(workedIn.filter((d) => d === inOld || d.startsWith(inOld + path.sep))).toEqual([])
    expect(w2.calls.flat().filter((a) => a.includes(inOld))).toEqual([])
  })
})

describe('film-parts: the command', () => {
  it('runs the three words from another repository without touching its .git, and ends each with one line of JSON', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const calling = path.join(root, 'calling')
    spawnSync('git', ['init', '--quiet', calling])
    const dotGit = path.join(calling, '.git')
    const blob = g(dotGit, ['hash-object', '-w', '--stdin'], 'the repository the command is called from\n').trim()
    g(dotGit, ['update-ref', 'refs/heads/main', g(dotGit, ['commit-tree', g(dotGit, ['mktree'], `100644 blob ${blob}\tREADME.md\n`).trim(), '-m', 'first']).trim()])
    const before = picture(dotGit)

    const sent = cli(['send', '--film', f.film, '--clone', path.join(root, 'parts'), '--repo', origin, '--branch', BRANCH, '--part-bytes', String(PART), '--push-bytes', String(3 * PART), '--minutes', '0', '--gap', '0', '--author', 'Some One <some.one@example.invalid>', '--trailer', 'Co-authored-by: Another <another@example.invalid>'], calling)
    expect(sent.err).toBe('')
    expect(sent.code).toBe(0)
    expect(sent.last).toMatchObject({ tool: 'film-parts', word: 'send', ok: true, state: 'DONE', branch: BRANCH, head: headOf(origin), parts: 8, way: 'done' })
    expect(sent.lines.slice(0, -1).every((l) => /^push \d+: /.test(l))).toBe(true)
    expect(sent.lines.length).toBe(sent.last.pushes.length + 1)
    expect(g(origin, ['log', '-1', '--format=%an <%ae>%n%B', `refs/heads/${BRANCH}`]).trim()).toMatch(/^Some One <some\.one@example\.invalid>\nfilm-parts: the sending is whole, manifest [0-9a-f]{16}\n\nCo-authored-by: Another <another@example\.invalid>$/)

    const sums = cli(['sums', '--repo', origin, '--branch', BRANCH, '--scratch', path.join(root, 'scratch')], calling)
    expect(sums.code).toBe(0)
    expect(sums.lines.length).toBe(1)
    expect(sums.last).toMatchObject({ word: 'sums', ok: true, state: 'DONE', partsProven: 8, way: 'done' })

    const name = 'Snow Globe - With Prompt - 3840x2160.mp4'
    const out = path.join(root, 'with prompt.mp4')
    const joined = cli(['join', '--repo', origin, '--branch', BRANCH, '--name', name, '--out', out, '--scratch', path.join(root, 'scratch')], calling)
    expect(joined.code).toBe(0)
    expect(joined.lines.length).toBe(1)
    expect(joined.last).toMatchObject({ word: 'join', ok: true, state: 'DONE', name, out, sha256: sha256(f.files.get(name)!), way: 'done' })
    expect(fs.readFileSync(out).equals(f.files.get(name)!)).toBe(true)

    // the repository it was called from: not one file of its .git is new or changed
    expect(picture(dotGit)).toBe(before)
    expect(fs.readdirSync(calling)).toEqual(['.git'])
    expect(fs.readdirSync(path.join(root, 'scratch'))).toEqual([])
  })

  it('ends a refusal with one line on the error output, a code of its own and a last line of JSON', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const args = ['send', '--film', f.film, '--clone', path.join(root, 'parts'), '--repo', origin, '--branch', BRANCH, '--part-bytes', String(PART)]
    fs.writeFileSync(path.join(f.film, 'pin-answer.json'), JSON.stringify({ pass: false, pin: PIN, why: 'the head is another commit' }))
    const pin = cli(args)
    expect(pin.code).toBe(10)
    expect(pin.err.trim().split('\n').length).toBe(1)
    expect(pin.err).toMatch(/^film-parts: the pin check does not pass in .* nothing is sent\. Run there: node tools\/handoff\.mjs pin --expect [0-9a-f]{40}\n$/)
    expect(pin.lines.length).toBe(1)
    expect(pin.last).toMatchObject({ tool: 'film-parts', word: 'send', ok: false, code: 10, way: 'stop' })
    expect(headOf(origin)).toBe(null)

    const unknown = cli([...args, '--force'])
    expect(unknown.code).toBe(2)
    expect(unknown.err).toMatch(/^film-parts: send does not know what stands at place [0-9]+ after the word, which is not shown; its switches are --film, --clone, /)
    expect(`${unknown.out}${unknown.err}`).not.toContain('--force')
    expect(unknown.last).toMatchObject({ ok: false, code: 2, way: 'stop' })
    expect(cli(['send', '--film', f.film]).code).toBe(2)
    expect(cli(['fetch-everything']).code).toBe(2)
    expect(cli(['join', '--repo', origin, '--branch', BRANCH, '--name', 'x', '--out']).code).toBe(2)
    expect(cli(['plan', '--bytes', '12x']).code).toBe(2)
    expect(cli(['plan', '--bytes', '0']).code).toBe(2)

    const none = cli(['sums', '--repo', origin, '--branch', BRANCH])
    expect(none.code).toBe(38)
    expect(none.err).toMatch(/has no branch film\/4k-parts\n$/)
    expect(none.last).toMatchObject({ word: 'sums', ok: false, code: 38, way: 'stop' })

    const help = cli(['help'])
    expect(help.code).toBe(0)
    for (const w of ['send', 'join', 'sums', 'plan']) expect(help.out).toContain(`\n  ${w}  --`)
  })

  it('says in its help what a user meets where git would go elsewhere, in the scratch place, and when a folder stays', () => {
    const help = cli(['help'])
    expect(help.code).toBe(0)
    const text = help.out.replace(/\s+/g, ' ')
    // where git really goes: asked before origin is reached and before every push; code 40, with both places named
    expect(text).toContain('Before origin is reached, and again before every push, git is asked where it would really go.')
    expect(text).toContain('ends the call with code 40 and a line that names both. Nothing is pushed to a place that was not named.')
    expect(text).toContain('git is asked where it would really fetch from, as send asks it (code 40).')
    expect(text).toContain('40 git missing or failed, or a setting of the machine sends git elsewhere than the call named,')
    // the scratch place: the tool's own folder by the name the library gives it, the record, and the library's own numbers
    expect(text).toContain(`folder of its own, ${P.SCRATCH_HOME}, where every call has a folder and a record that names it.`)
    expect(text).toContain('By that record the folder that a hard end left is taken away; one without a record is left alone.')
    expect(text).toContain('Room must be free there before anything is fetched, and room for one part beside it after that (code 13, with the numbers in its line); plan prints what the joining end needs, as a planning number.')
    expect(text).toContain(`(${P.TIP_MOST} bytes for its head, ${P.SMALL_MOST} for a small file such as the manifest): a branch past them is no sending of this tool (code 30)`)
    // and what such a bound is: where the fetch is ended. No number of bytes on the disk is promised beyond it
    expect(text).toContain('A bound is where a fetch is ended, not the last byte that arrives: what the far end sends until the end has taken hold comes on top and is removed with the rest.')
    expect(text).toContain('and more on Windows, where taskkill has to be started first')
    // a fetch that ran to its end between two looks: refused and removed all the same, and not said to have been ended
    expect(text).toContain('The folder is looked at many times a second for that; a fetch that has run to its end between two looks is refused and removed in the same way, and its line says that it had ended by then.')
    expect(text).toContain('(remote.<name>.promisor) ends the call with code 40 too, before anything is fetched.')
    // a send that was ended hard: every call has a git folder of its own, what a dead call left goes by its record,
    // no lock of git's is taken away to go on, and the one case that is left has a way on that needs no hand
    expect(text).toContain(`Every call works in a git folder of its own, in ${P.SCRATCH_HOME} in the parts folder, with a record beside it. It goes when the call ends.`)
    expect(text).toContain('No later call works there. The next call takes it away by its record at its start, and the same line goes on with no act by hand.')
    expect(text).toContain("The tool takes no lock of git's away to go on in a folder. A lock that stands in the git folder of a call before its fetch is named with code 39; the same line again works in a new folder.")
    // a mark names its process by number and hour; what is left is a mark whose hour cannot be compared
    expect(text).toContain(`the file ${P.NAME}.at-work in the parts folder names the call, by the number of its process and the hour at which that process began:`)
    expect(text).toContain('is taken over by the next call, also when the system has given the number of that call to another program: that program began at another hour.')
    expect(text).toContain('One case is left: a mark whose hour cannot be compared (a version before 1.4.1 wrote it, or the hour of a process cannot be read on this machine) and whose number lives stays closed (code 39). The same line with a new --clone goes on from what the branch holds, and no part is sent twice.')
    expect(text).toContain('That mark and the mark of the parts folder are written through to the disk before the work they guard begins: under another name first, then given their name as a second name for the same file, which the system gives only where nothing stands.')
    // from version 1.4.4 on: nothing is written over at a mark's name, and the disk that cannot hold a parts folder is named
    expect(text).toContain('So a file that came to the name of a mark meanwhile is never written over: it stays as it is, and the call ends with a code. The first name is taken away right after; for that moment, and after a hard end in it, one file stands under both.')
    // (Order 657, ruling 10: the disk must be changed first, so the way is stop, and the words name what must change)
    expect(text).toContain('A disk that gives a file no second name (exFAT and FAT32 give none, NTFS gives one) can hold no parts folder: the call ends with code 42 before anything is sent, and nothing of it stays there. The disk must be changed first, which no call does by itself (way: stop): name a parts folder on a disk that gives second names, NTFS on Windows.')
    expect(text).toContain('The way matches the remedy: again stands only where the unchanged line can pass by itself. Where something must be changed first (a path, a right, a disk, a setting), the way is stop and the words in error name it.')
    // what lies under that other name is the tool's only by what it holds; and the one place where an empty file is taken over is named
    expect(text).toContain('What a hard end leaves under that other name (<name>.<process>-<8 hex>.new) is taken away by a later call only when it holds what the tool writes there, whole: the mark of the parts folder, or the line of a call with the number that the name says.')
    expect(text).toContain('Any other file under such a name is never taken away, also one without a byte. In a parts folder that carries the mark it stops nothing. A folder without the mark that holds one is refused with code 2: name a new folder then.')
    expect(text).toContain('An empty file at the name of a mark of a call at work, or of the right beside it (.taking), is a mark in the making. For 10 s a call that finds it ends with code 39. After that it is taken for what a hard end left, and the call takes it over, in one place only: inside a parts folder that carries the mark. Everywhere else a name, no bytes and an age prove no owner: the file stays as it is and the call ends with a code and the way on (join: see there).')
    expect(text).toContain('From version 1.4.4 on the same holds for every mark that a hard end left, also one that names its call: it is taken over inside a parts folder that carries the mark, and nowhere else.')
    expect(text).toContain('Where the same line cannot go on by itself, its last words say what the caller does then by itself: a new folder with --clone, from where the sending goes on from what the branch holds (way: new-clone).')
    // THE PRICE OF THAT FOR A JOIN, said where a user reads it: a join that was ended hard is not gone on with by the same line
    expect(text).toContain('A call that ends by itself gives the mark back, and the same line goes on behind the last proven part.')
    // (Order 652, ruling 1 d: the promise that a join goes on at the same line after a hard end is taken back in so many words)
    expect(text).toContain("After a hard end (the power gone, the window closed, the whole tree ended) the same line does not go on: the promise of earlier versions that it does is taken back. The mark stays, and from version 1.4.4 on no call takes it over or takes it away: it lies beside the target and in no folder of this tool, and another's file that came to its name in that moment would be lost with it. The same line ends with code 39 then (way: new-out). Its words name what was left and where, say that nothing of it was touched, and give the way on as one line that can be run as it stands: the same call with another file for --out, which is joined from the first part. What the ended call wrote stays under <path>.unfinished and takes room. Its scratch folder is taken away by its record.")
    expect(text).toContain("An empty file at the name of that mark or of the right beside it (.taking) is a mark in the making for 10 s (code 39, way: wait). After that nobody can tell whose it is: it is never taken over and stays as it is. The call ends with code 36 (way: new-out), and another file for --out is joined from the first part. Such a file at the mark of the tool's folder in the scratch place (sweep.lock) ends join and sums with code 42, and a mark that a hard end left there ends them with code 39 (way: new-scratch for both): another place for --scratch goes on, and the words give that line whole too.")
    // no hook of the machine runs, and no setting is changed for that
    expect(text).toContain("No hook runs in a git folder of this tool, whatever the machine or the user has set, in any word: every call of git there is given an empty folder of the call's own as its folder of hooks, by its whole path, and every hook that a setting defines by itself is switched off on every call of git. No setting of the user or of the machine is changed for it.")
    // a clean parts folder for the handoff, in one sentence
    expect(text).toContain('For the handoff of version 1.4 name a clean parts folder, one that is not there yet or an empty one, and let no sender of an older version work in the same folder.')
    expect(text).toContain("39 another join is at work on the target, or a hard end left the mark of one beside it, or another send is at work in the parts folder, or git's own lock stands in the git folder of a call before its fetch,")
    expect(text).toContain('42 the system refused a step on the disk, or the disk gives a file no second name,')
    // THE ROOM: no fixed number of free room stands on the page. It names the plan of the two real films, says
    // that this is a planning number and no ceiling, and says what the tool does itself where there is too little
    expect(text).toContain('The room: before the first call, run plan on the sizes of the two real films, and keep free on the disk of the parts folder what its line "room" prints for the sending end: node tools/film-parts.mjs plan --bytes <bytes of the one film>,<bytes of the other>')
    expect(text).toContain('That is a planning number and no ceiling: a git folder that a hard end left and that the system does not let go counts as used room until it is gone.')
    expect(text).toContain('The tool looks at the free room itself, before the head of the branch is fetched and again before every cut. Where there is too little, it ends with code 13 before it cuts or sends anything more, and its line names what is free and what it needs. Make room and call the same line again. Where the free room cannot be read, it ends with code 13 too.')
    for (const n of [P.ROOM_MARGIN, P.PUSH_BYTES + P.ROOM_MARGIN, 2 * P.PUSH_BYTES + P.ROOM_MARGIN]) expect(text).not.toContain(String(n))
    expect(text).not.toMatch(/[0-9]+ bytes must be free/)
    // a folder that stays: named in the last line, and the one case in which it ends a call
    expect(text).toContain('is named there in leftBehind, with a sentence in note or on the error output.')
    expect(text).toContain('the folder of a fetched part that stays ends join and sums with code 42 before a further part is fetched beside it.')
  })

  it('the last line of JSON carries the field way at every end, one word out of a closed list of seven; every code of the tool has its word, and the help carries the list with one line for each value on what the caller does next', () => {
    // THE LIST IS CLOSED: these seven words and no other
    expect([...P.WAY_LIST]).toEqual(['done', 'again', 'wait', 'new-clone', 'new-out', 'new-scratch', 'stop'])
    expect(Object.keys(P.WAY_SAYS)).toEqual([...P.WAY_LIST])
    // EVERY CODE HAS ONE OF THEM, and a refusal carries the one of its code unless it names another of the list itself
    const codes = Object.entries(P.CODE)
    expect(codes.length).toBe(29)
    for (const [name, code] of codes) {
      expect({ name, known: P.WAY_LIST.includes(P.WAY_OF_CODE[code]) }).toEqual({ name, known: true })
      expect({ name, way: new P.PartsError(code, 'a line').way }).toEqual({ name, way: P.WAY_OF_CODE[code] })
    }
    expect(Object.keys(P.WAY_OF_CODE).length).toBe(codes.length)
    // (a code that no table knows stops, and a word that is not of the list is not carried)
    expect(new P.PartsError(99, 'a code that no table knows').way).toBe('stop')
    expect(new P.PartsError(P.CODE.BUSY, 'a line', {}, 'a word that is not of the list').way).toBe('wait')
    expect(new P.PartsError(P.CODE.BUSY, 'a line', {}, 'new-out').way).toBe('new-out')
    // what the launcher goes by, code by code where it matters most
    expect([P.CODE.RUNNING, P.CODE.TIME, P.CODE.PUSH, P.CODE.FETCH].map((c) => P.WAY_OF_CODE[c])).toEqual(['again', 'again', 'again', 'again'])
    // (Order 657, ruling 10: what the unchanged line cannot pass by itself stops. So an error of the tool itself,
    // and a refusal of the disk unless the place of the refusal knows that it passes)
    expect([P.CODE.ERROR, P.CODE.DISK].map((c) => P.WAY_OF_CODE[c])).toEqual(['stop', 'stop'])
    expect([P.CODE.UNFINISHED, P.CODE.BUSY, P.CODE.MOVED].map((c) => P.WAY_OF_CODE[c])).toEqual(['wait', 'wait', 'wait'])
    expect([P.CODE.USAGE, P.CODE.PIN, P.CODE.CHECK, P.CODE.ROOM, P.CODE.ACCESS, P.CODE.FOREIGN, P.CODE.GIT].map((c) => P.WAY_OF_CODE[c])).toEqual(['stop', 'stop', 'stop', 'stop', 'stop', 'stop', 'stop'])
    expect(P.WAY_OF_CODE[P.CODE.EXISTS]).toBe('new-out')
    // AN ANSWER THAT IS NO REFUSAL: a send that answers RUNNING goes on at once, a sending under way is waited for
    expect([{ state: 'RUNNING' }, { state: 'UNDER WAY' }, { state: 'DONE' }, {}].map((r) => P.wayOfAnswer(r))).toEqual(['again', 'wait', 'done', 'done'])
    // THE HELP CARRIES THE LIST, one line for each value, and prints no line of JSON itself
    const help = cli(['help'])
    for (const w of P.WAY_LIST) expect(help.out).toContain(`\n  ${w.padEnd(12)} ${P.WAY_SAYS[w]}\n`)
    expect(help.out).toContain('The last line of JSON of send, join, sums and plan carries the field way at every end, good or not:')
    expect(help.last).toBe(null)
    // THE COMMAND: the field stands in the last line where the work is whole and where the line is wrong
    const plan = cli(['plan', '--bytes', '1000'])
    expect({ code: plan.code, way: plan.last.way }).toEqual({ code: 0, way: 'done' })
    // (a word of the tool, and a switch of a word, is one of its own list: nothing that every object carries by itself)
    for (const args of [['plan', '--bytes', 'x'], ['plan'], ['no-such-word'], ['join', '--out'], ['constructor'], ['__proto__'], ['toString'], ['join', '--constructor', 'x'], ['plan', '--__proto__', 'x']]) {
      const r = cli(args)
      expect({ args, code: r.code, said: r.last?.code, way: r.last?.way }).toEqual({ args, code: 2, said: 2, way: 'stop' })
    }
  })

  it('prints the plan of pushes for 8 GiB from the size alone', () => {
    const r = cli(['plan', '--bytes', String(8 * 1024 ** 3)])
    expect(r.code).toBe(0)
    expect(r.lines[0]).toBe('file 1: 8589934592 bytes, 183 parts of 47185920, the last of 2097152')
    expect(r.lines[1]).toBe('push 1: the branch base and the manifest, 0 parts, 0 bytes')
    expect(r.lines[2]).toBe('push 2: file 1 part 1 to file 1 part 8, 8 parts, 377487360 bytes')
    expect(r.lines.at(-3)).toBe('push 25: the finished mark, 0 parts, 0 bytes')
    expect(r.lines.at(-2)).toBe('room: 444596224 bytes in the parts folder of the sending end, 8704229376 bytes at the joining end (the largest file, one part, 67108864 beside)')
    expect(r.last).toMatchObject({ word: 'plan', ok: true, bytes: 8589934592, parts: 183, largestPushBytes: 377487360 })
    expect(r.last.pushes.length).toBe(25)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// What a fresh reader found at d959037 (Ruling 599): one test for one defect, in the order of the ruling.

/** The record that the tool lays beside an unfinished file, byte for byte: its own mark on that file. */
const recordOf = (name: string, bytes: Buffer) => `${JSON.stringify({ format: 'film-parts/1', unfinished: true, name, bytes: bytes.length, sha256: sha256(bytes) })}\n`
/** A link, where this machine lets one be made (Windows wants a right for it that a test may not have). */
function linkTo(target: string, at: string): boolean {
  try {
    fs.symlinkSync(target, at)
    return true
  } catch {
    return false
  }
}

describe('film-parts: nothing that is not the tool\'s own is changed or removed', () => {
  it('a file at <out>.unfinished that is not this join\'s own is never cut, written or removed, and no link is followed', async () => {
    const { root, origin, f } = await ownOrigin()
    const name = 'Snow Globe - With Prompt - 3840x2160.mp4'
    const bytes = f.files.get(name)!
    const other = 'Exactly Three Parts.mp4'
    const dir = path.join(root, 'out')
    fs.mkdirSync(dir)
    const call = (out: string, more: Record<string, unknown> = {}) => P.join({ repo: origin, branch: BRANCH, name, out, scratch: path.join(root, 'scratch'), ...more })
    const beside = (out: string) => fs.readdirSync(dir).filter((n) => n.startsWith(path.basename(out))).sort()
    const foreign = randomBytes(2 * PART)

    // 1. another's file at that name, with no record beside it: refused, not one byte of it changed
    const a = path.join(dir, 'a.mp4')
    fs.writeFileSync(`${a}.unfinished`, foreign)
    const e1 = await refused(call(a))
    expect(e1.code).toBe(P.CODE.EXISTS)
    expect(e1.message).toMatch(/a\.mp4\.unfinished is there and no record beside it says that it is this join's/)
    expect(e1.message).toMatch(/It is not touched/)
    expect(fs.readFileSync(`${a}.unfinished`).equals(foreign)).toBe(true)
    expect(beside(a)).toEqual(['a.mp4.unfinished'])

    // 2. a link at that name, even with a record that names this film: the file it points at keeps its bytes
    const b = path.join(dir, 'b.mp4')
    const victim = path.join(root, 'the-owners-own.bin')
    fs.writeFileSync(victim, foreign)
    if (linkTo(victim, `${b}.unfinished`)) {
      fs.writeFileSync(`${b}.unfinished.json`, recordOf(name, bytes))
      const e2 = await refused(call(b))
      expect(e2.code).toBe(P.CODE.EXISTS)
      expect(e2.message).toMatch(/b\.mp4\.unfinished is a link/)
      expect(fs.readFileSync(victim).equals(foreign)).toBe(true)
      expect(fs.lstatSync(`${b}.unfinished`).isSymbolicLink()).toBe(true)
      expect(fs.existsSync(b)).toBe(false)
      // and a link at the target's own name is no file that is there already: nothing is joined through it
      const b2 = path.join(dir, 'b2.mp4')
      fs.symlinkSync(victim, b2)
      const e3 = await refused(call(b2))
      expect(e3.code).toBe(P.CODE.EXISTS)
      expect(fs.readFileSync(victim).equals(foreign)).toBe(true)
      expect(beside(b2)).toEqual(['b2.mp4'])
    }

    // 3. a file that carries a second name, with such a record: what would be written into it would stand there too
    const c = path.join(dir, 'c.mp4')
    const second = path.join(root, 'a-second-name.bin')
    fs.writeFileSync(second, foreign)
    fs.linkSync(second, `${c}.unfinished`)
    fs.writeFileSync(`${c}.unfinished.json`, recordOf(name, bytes))
    const e4 = await refused(call(c))
    expect(e4.code).toBe(P.CODE.EXISTS)
    expect(e4.message).toMatch(/c\.mp4\.unfinished is a file with a second name/)
    expect(fs.readFileSync(second).equals(foreign)).toBe(true)
    expect(fs.existsSync(c)).toBe(false)

    // 4. the unfinished file of another film of the tool, and a file at the record's name that is no record
    const d = path.join(dir, 'd.mp4')
    fs.writeFileSync(`${d}.unfinished`, f.files.get(other)!.subarray(0, PART))
    fs.writeFileSync(`${d}.unfinished.json`, recordOf(other, f.files.get(other)!))
    const e5 = await refused(call(d))
    expect(e5.code).toBe(P.CODE.EXISTS)
    expect(e5.message).toMatch(/belongs to a join of another file \("Exactly Three Parts\.mp4"/)
    expect(fs.statSync(`${d}.unfinished`).size).toBe(PART)
    const g2 = path.join(dir, 'g.mp4')
    fs.writeFileSync(`${g2}.unfinished.json`, 'the owner\'s own notes')
    const e6 = await refused(call(g2))
    expect(e6.code).toBe(P.CODE.EXISTS)
    expect(e6.message).toMatch(/g\.mp4\.unfinished\.json is there and is no record of this tool/)
    expect(fs.readFileSync(`${g2}.unfinished.json`, 'utf8')).toBe('the owner\'s own notes')
    expect(beside(g2)).toEqual(['g.mp4.unfinished.json'])

    // 5. the tool's own unfinished file carries its record from the first byte on, and is gone on with
    const h = path.join(dir, 'h.mp4')
    const w = watched((word_, _args, n) => {
      if (word_ === 'fetch' && n === 4 + 3) throw new Error('the machine went down')
      return undefined
    })
    await expect(call(h, { git: w.git })).rejects.toThrow('the machine went down')
    expect(beside(h)).toEqual(['h.mp4.unfinished', 'h.mp4.unfinished.json'])
    expect(fs.readFileSync(`${h}.unfinished.json`, 'utf8')).toBe(recordOf(name, bytes))
    expect(fs.statSync(`${h}.unfinished`).size).toBe(2 * PART)
    const j = await call(h)
    expect(j).toMatchObject({ ok: true, state: 'DONE', partsResumed: 2, partsFetched: 2 })
    expect(fs.readFileSync(h).equals(bytes)).toBe(true)
    expect(beside(h)).toEqual(['h.mp4'])

    // 6. its own file with bytes that are not this film's (a disk that lied): cut back to nothing and built again
    const k = path.join(dir, 'k.mp4')
    fs.writeFileSync(`${k}.unfinished`, foreign)
    fs.writeFileSync(`${k}.unfinished.json`, recordOf(name, bytes))
    const j2 = await call(k)
    expect(j2).toMatchObject({ ok: true, state: 'DONE', partsResumed: 0, partsFetched: 4 })
    expect(fs.readFileSync(k).equals(bytes)).toBe(true)
    expect(beside(k)).toEqual(['k.mp4'])
  })

  it('a file at <out>.unfinished.lock that is no mark of the tool is never taken over or removed, however old it is', async () => {
    const { root, origin, f } = await ownOrigin()
    const name = 'Exactly Three Parts.mp4'
    const old = new Date(Date.now() - 3_600_000)
    const call = (out: string) => P.join({ repo: origin, branch: BRANCH, name, out, scratch: path.join(root, 'scratch') })
    // the owner's own file at the mark's name, an hour old
    const a = path.join(root, 'a.mp4')
    fs.writeFileSync(`${a}.unfinished.lock`, 'the owner\'s own notes\n')
    fs.utimesSync(`${a}.unfinished.lock`, old, old)
    const e1 = await refused(call(a))
    expect(e1.code).toBe(P.CODE.EXISTS)
    expect(e1.message).toMatch(/a\.mp4\.unfinished\.lock is there and is no mark of this tool\. It is not touched/)
    expect(fs.readFileSync(`${a}.unfinished.lock`, 'utf8')).toBe('the owner\'s own notes\n')
    expect(fs.readdirSync(root).filter((n) => n.startsWith('a.mp4')).sort()).toEqual(['a.mp4.unfinished.lock'])
    // a link at the mark's name: not read through, not moved, not removed
    const b = path.join(root, 'b.mp4')
    const victim = path.join(root, 'the-owners-own.txt')
    fs.writeFileSync(victim, '')
    fs.utimesSync(victim, old, old)
    if (linkTo(victim, `${b}.unfinished.lock`)) {
      const e2 = await refused(call(b))
      expect(e2.code).toBe(P.CODE.EXISTS)
      expect(e2.message).toMatch(/b\.mp4\.unfinished\.lock is there and is no mark of this tool/)
      expect(fs.lstatSync(`${b}.unfinished.lock`).isSymbolicLink()).toBe(true)
      expect(fs.existsSync(victim)).toBe(true)
      expect(fs.existsSync(b)).toBe(false)
    }
    // an empty file there, an hour old: the tool's own torn mark (made and not yet written when the machine went
    // down) looks so, and so does anybody's empty file. Nobody can tell the two apart, so it is not taken over
    // either (from version 1.4.3 on): the call ends with code 36, and another file for --out is joined
    const c = path.join(root, 'c.mp4')
    fs.writeFileSync(`${c}.unfinished.lock`, '')
    fs.utimesSync(`${c}.unfinished.lock`, old, old)
    const asLaid = fs.statSync(`${c}.unfinished.lock`, { bigint: true }).mtimeNs
    const e3 = await refused(call(c))
    expect(e3.code).toBe(P.CODE.EXISTS)
    expect(e3.message).toContain(`${c}.unfinished.lock is there and holds nothing. A hard end may have left it in the making of a mark, or it is another's: nobody can tell that from here, so it is not touched. To go on, name another file with --out (the join begins there with the first part)`)
    expect(fs.readFileSync(`${c}.unfinished.lock`, 'utf8')).toBe('')
    expect(fs.statSync(`${c}.unfinished.lock`, { bigint: true }).mtimeNs).toBe(asLaid)
    expect(fs.readdirSync(root).filter((n) => n.startsWith('c.mp4')).sort()).toEqual(['c.mp4.unfinished.lock'])
    const c2 = path.join(root, 'c-2.mp4')
    expect(await call(c2)).toMatchObject({ ok: true, state: 'DONE', partsFetched: 3 })
    expect(fs.readFileSync(c2).equals(f.files.get(name)!)).toBe(true)
    expect(fs.readdirSync(root).filter((n) => n.startsWith('c-2.mp4')).sort()).toEqual(['c-2.mp4'])
  })

  it('a folder named as --clone that this tool did not make is refused and stays as it is, even a checkout on a branch of the very name', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, { 'One.mp4': randomBytes(2 * PART + 10) })
    const notOurs = /is no parts folder that this tool made \(its mark film-parts\.json is not there\)\. It is not touched/
    // 1. another's checkout, on a branch of the very name the parts go to, with work on it
    const theirs = path.join(root, 'their-checkout')
    spawnSync('git', ['init', '--quiet', `--initial-branch=${BRANCH}`, theirs])
    fs.writeFileSync(path.join(theirs, 'work.txt'), 'their work\n')
    const blob = g(path.join(theirs, '.git'), ['hash-object', '-w', '--stdin'], 'their work\n').trim()
    const tree = g(path.join(theirs, '.git'), ['mktree'], `100644 blob ${blob}\twork.txt\n`).trim()
    const theirHead = g(path.join(theirs, '.git'), ['commit-tree', tree, '-m', 'their work']).trim()
    g(path.join(theirs, '.git'), ['update-ref', `refs/heads/${BRANCH}`, theirHead])
    const before = picture(theirs)
    const e1 = await refused(sendIt(f, origin, theirs).run)
    expect(e1.code).toBe(P.CODE.USAGE)
    expect(e1.message).toMatch(notOurs)
    expect(picture(theirs)).toBe(before)
    expect(g(path.join(theirs, '.git'), ['rev-parse', 'HEAD']).trim()).toBe(theirHead)
    // 2. a bare folder of git with nothing in it yet
    const bare = path.join(root, 'bare.git')
    spawnSync('git', ['init', '--quiet', '--bare', bare])
    const bareBefore = picture(bare)
    const e2 = await refused(sendIt(f, origin, bare).run)
    expect(e2.code).toBe(P.CODE.USAGE)
    expect(e2.message).toMatch(notOurs)
    expect(picture(bare)).toBe(bareBefore)
    // 3. a fresh git folder that nobody has used yet: still not the tool's
    const fresh = path.join(root, 'fresh')
    spawnSync('git', ['init', '--quiet', fresh])
    const e3 = await refused(sendIt(f, origin, fresh).run)
    expect(e3.code).toBe(P.CODE.USAGE)
    expect(e3.message).toMatch(notOurs)
    // 4. the mark laid into a folder whose .git is a file that points at another's git folder
    const pointing = path.join(root, 'pointing')
    fs.mkdirSync(pointing)
    fs.writeFileSync(path.join(pointing, 'film-parts.json'), P.PARTS_FOLDER_MARK)
    fs.writeFileSync(path.join(pointing, '.git'), `gitdir: ${path.join(theirs, '.git')}\n`)
    const e4 = await refused(sendIt(f, origin, pointing).run)
    expect(e4.code).toBe(P.CODE.USAGE)
    expect(e4.message).toMatch(/holds other things than the tool's own \(\.git\)/)
    expect(picture(theirs)).toBe(before)
    // 5. a name that is a link into the render checkout: looked at by where it really lies
    const link = path.join(root, 'a-link')
    fs.mkdirSync(path.join(f.film, 'out', 'inside'))
    if (linkTo(path.join(f.film, 'out', 'inside'), link)) {
      const e5 = await refused(sendIt(f, origin, link).run)
      expect(e5.code).toBe(P.CODE.USAGE)
      expect(e5.message).toMatch(/lies in the render checkout or holds it/)
      expect(fs.readdirSync(path.join(f.film, 'out', 'inside'))).toEqual([])
    }
    expect(headOf(origin)).toBe(null)
    // 6. the tool's own folder carries the mark from its first moment on, and is gone on in
    const own = path.join(root, 'parts')
    const dies = watched((w) => {
      if (w === 'init') throw new Error('the machine went down')
      return undefined
    })
    await expect(sendIt(f, origin, own, { git: dies.git }).run).rejects.toThrow('the machine went down')
    expect(fs.readdirSync(own)).toEqual(['film-parts.json'])
    expect(fs.readFileSync(path.join(own, 'film-parts.json'), 'utf8')).toBe(P.PARTS_FOLDER_MARK)
    expect(await sendIt(f, origin, own).run).toMatchObject({ ok: true, state: 'DONE', sent: { parts: 3 } })
    expect(fs.readdirSync(own)).toEqual(['film-parts.json'])
    expect(await sendIt(f, origin, own).run).toMatchObject({ ok: true, state: 'DONE', sent: { parts: 0 } })
    // and a file of the owner's laid into it later ends the next call: the folder is the tool's alone
    fs.writeFileSync(path.join(own, 'notes.txt'), 'the owner\'s own notes')
    const e6 = await refused(sendIt(f, origin, own).run)
    expect(e6.code).toBe(P.CODE.USAGE)
    expect(e6.message).toMatch(/holds other things than the tool's own \(notes\.txt\)/)
    expect(fs.readFileSync(path.join(own, 'notes.txt'), 'utf8')).toBe('the owner\'s own notes')
  })
  it('a branch on origin that holds what this tool did not put there is refused, and nothing on it is rewritten or removed', async () => {
    const base = await theSending()
    const root = room()
    const other = makeFilm(root, { 'Second Take.mp4': randomBytes(2 * PART + 1) }, 'film-2')
    const aPart = [...readBranch(base.origin).keys()].find((p) => p.endsWith('.part'))!
    let n = 0
    /** That sending on an origin of its own, changed by a test's hand; then a send of the same films and one of others. */
    const against = async (change: (origin: string) => void, says: RegExp) => {
      const origin = path.join(root, `origin-${++n}.git`)
      copyFolder(base.origin, origin)
      change(origin)
      const head = headOf(origin)
      const tree = [...treeAt(origin, head!)].join('\n')
      // a send of the very films that stand there (in the folder that sent them, and in a new one) and a send of others
      for (const [f, clone] of [[base.f, path.join(root, `parts-${n}-same`)], [other, path.join(root, `parts-${n}-other`)]] as const) {
        const e = await refused(sendIt(f, origin, clone).run)
        expect(`${e.code} ${e.message}`).toMatch(/^24 /)
        expect(e.code).toBe(P.CODE.FOREIGN)
        expect(e.message).toMatch(says)
        expect(e.message).toMatch(/Nothing on it is changed/)
        expect(headOf(origin)).toBe(head)
        expect([...treeAt(origin, head!)].join('\n')).toBe(tree)
      }
    }
    const put = (p: string, bytes: string | Buffer) => (origin: string) => {
      const files = readBranch(origin)
      files.set(p, Buffer.from(bytes))
      writeBranch(origin, files)
    }
    const drop = (...paths: string[]) => (origin: string) => {
      const files = readBranch(origin)
      for (const p of paths) files.delete(p)
      writeBranch(origin, files)
    }
    /** One more entry of any kind at the top of the head's tree. */
    const entry = (line: string) => (origin: string) => {
      const head = headOf(origin)!
      const tree = g(origin, ['mktree'], g(origin, ['ls-tree', head]) + line + '\n').trim()
      g(origin, ['update-ref', `refs/heads/${BRANCH}`, g(origin, ['commit-tree', tree, '-p', head, '-m', 'changed by a test']).trim()])
    }
    // the owner's own file under parts/: a successful send took it away
    await against(put('parts/private.txt', 'the owner\'s own'), /holds parts\/private\.txt, which this tool did not put there/)
    await against(put('parts/01-snow-globe-with-prompt-3840x2160-mp4/notes.txt', 'x'), /holds parts\/01-[a-z0-9-]+\/notes\.txt, which this tool did not put there/)
    // the two files of the branch base with other bytes: they were written over
    await against(put('vercel.json', '{"git":{"deploymentEnabled":true}}\n'), /holds a vercel\.json that this tool did not write/)
    await against(put('.gitattributes', '*.part filter=lfs\n'), /holds a \.gitattributes that this tool did not write/)
    // no manifest, a manifest that is none, a finished mark that the tool did not write, a part with other bytes
    await against(drop(P.MANIFEST_PATH, P.DONE_PATH), /holds no parts\/manifest\.json/)
    await against(put(P.MANIFEST_PATH, '{"format":"another/1"}'), /holds a parts\/manifest\.json that is no manifest of this tool/)
    await against(put(P.DONE_PATH, '{"done":true}'), /holds a parts\/done\.json that this tool did not write/)
    await against(put(aPart, randomBytes(PART)), /\.part, which is not the part its manifest names/)
    // what is no plain file at all: another repository hung in, a link, a file that may be run
    await against(entry(`160000 commit ${PIN}\thung-in`), /holds hung-in, which is no plain file \(160000 commit\)/)
    const blob = g(base.origin, ['hash-object', '-w', '--stdin'], 'somewhere').trim()
    await against((origin) => entry(`120000 blob ${g(origin, ['hash-object', '-w', '--stdin'], 'somewhere').trim()}\ta-link`)(origin), /holds a-link, which is no plain file \(120000 blob\)/)
    expect(blob).toMatch(/^[0-9a-f]{40}$/)
    // and the receiving end takes none of it for a sending either
    const origin = path.join(root, 'origin-far.git')
    copyFolder(base.origin, origin)
    entry(`160000 commit ${PIN}\thung-in`)(origin)
    const e = await refused(P.sums({ repo: origin, branch: BRANCH, scratch: path.join(root, 'scratch') }))
    expect(e.code).toBe(P.CODE.EXTRA)
    expect(e.message).toMatch(/holds hung-in, which is no plain file \(160000 commit\)/)
  })

  it('the final name is given only where nothing stands; a short refusal of the system is tried again, and one that lasts is said in one line', async () => {
    const { root, origin, f } = await ownOrigin()
    const name = 'Exactly Three Parts.mp4'
    const bytes = f.files.get(name)!
    const call = (out: string, more: Record<string, unknown> = {}) => P.join({ repo: origin, branch: BRANCH, name, out, scratch: path.join(root, 'scratch'), patience: [1, 1, 1], ...more })
    const beside = (out: string) => fs.readdirSync(root).filter((n) => n.startsWith(path.basename(out))).sort()
    /** What the system says when it refuses a step: Windows gives EPERM and EBUSY while another program holds a file. */
    const refusal = (code: string, syscall: string) => Object.assign(new Error(`${code}: the system refused, ${syscall}`), { code, syscall, errno: -1 })
    const real = { link: fs.linkSync, unlink: fs.unlinkSync, open: fs.openSync, close: fs.closeSync, fsync: fs.fsyncSync, write: fs.writeSync }
    /** The record of a call's scratch folder is the first thing that a call writes: which open file that is. */
    const records = new Set<number>()
    const seeRecords = () => {
      vi.spyOn(fs, 'openSync').mockImplementation(((p2: fs.PathLike, ...more: unknown[]) => {
        const fd = (real.open as (...a: unknown[]) => number)(p2, ...more)
        if (String(p2).endsWith('.owner')) records.add(fd)
        else records.delete(fd)
        return fd
      }) as typeof fs.openSync)
      vi.spyOn(fs, 'closeSync').mockImplementation((fd) => {
        records.delete(fd)
        return real.close(fd)
      })
    }
    try {
      // 1. EPERM once at the naming, and in that moment a file of the owner's appears at the target: the naming is
      //    tried again, and that file is never written over
      const a = path.join(root, 'a.mp4')
      let n = 0
      vi.spyOn(fs, 'linkSync').mockImplementation((from, to) => {
        if (String(to) === a && n++ === 0) {
          fs.writeFileSync(a, 'the owner\'s own file, put there this moment')
          throw refusal('EPERM', 'link')
        }
        return real.link(from, to)
      })
      const renamed = vi.spyOn(fs, 'renameSync')
      const e1 = await refused(call(a))
      expect(e1.code).toBe(P.CODE.EXISTS)
      expect(n).toBe(2)
      // and no renaming leads to the name: renaming writes over what stands there
      expect(renamed.mock.calls.filter(([, to]) => String(to) === a)).toEqual([])
      expect(fs.readFileSync(a, 'utf8')).toBe('the owner\'s own file, put there this moment')
      expect(fs.readFileSync(`${a}.unfinished`).equals(bytes)).toBe(true)
      vi.restoreAllMocks()

      // 2. EPERM once at the naming and EBUSY once at taking away the unfinished name: both tried again
      const b = path.join(root, 'b.mp4')
      const seen = { link: 0, unlink: 0 }
      vi.spyOn(fs, 'linkSync').mockImplementation((from, to) => {
        if (String(to) === b && seen.link++ === 0) throw refusal('EPERM', 'link')
        return real.link(from, to)
      })
      vi.spyOn(fs, 'unlinkSync').mockImplementation((p2) => {
        if (String(p2) === `${b}.unfinished` && seen.unlink++ === 0) throw refusal('EBUSY', 'unlink')
        return real.unlink(p2)
      })
      const j2 = await call(b)
      expect(j2).toMatchObject({ ok: true, state: 'DONE', partsFetched: 3 })
      expect(j2.note).toBeUndefined()
      expect(seen).toEqual({ link: 2, unlink: 2 })
      expect(fs.readFileSync(b).equals(bytes)).toBe(true)
      expect(beside(b)).toEqual(['b.mp4'])
      vi.restoreAllMocks()

      // 3. a refusal that lasts at the naming: one line and a code of its own, the proven file stays under its
      //    unfinished name, and the same line later ends whole without one fetch of a part
      const c = path.join(root, 'c.mp4')
      vi.spyOn(fs, 'linkSync').mockImplementation((from, to) => {
        if (String(to) === c) throw refusal('EPERM', 'link')
        return real.link(from, to)
      })
      const e3 = await refused(call(c))
      expect(e3.code).toBe(P.CODE.DISK)
      expect(e3.code).toBe(42)
      expect(e3.message).toMatch(/c\.mp4 could not be given its name: the system says EPERM at link, and said so 4 times/)
      expect(e3.message).toMatch(/The proven file stays as .*c\.mp4\.unfinished/)
      // (Order 657, ruling 10: the words say that something must be changed first, so the way is stop)
      expect(e3.way).toBe('stop')
      expect(e3.message).toContain('Nothing more is called by itself, since something must be changed first: another program holds the file (a scanner, a window that shows the folder), or the disk gives a file no second name (exFAT and FAT32 give none, NTFS gives one). When the file is free, the same line names it without fetching a part again')
      expect(e3.stack ?? '').not.toMatch(/the system refused/)
      expect(fs.existsSync(c)).toBe(false)
      expect(fs.readFileSync(`${c}.unfinished`).equals(bytes)).toBe(true)
      vi.restoreAllMocks()
      const w = watched()
      expect(await call(c, { git: w.git })).toMatchObject({ ok: true, state: 'DONE', partsResumed: 3, partsFetched: 0 })
      expect(w.of('fetch').length).toBe(4)
      expect(beside(c)).toEqual(['c.mp4'])

      // 4. a refusal that lasts at taking away the unfinished name: the file is whole under its name, the answer
      //    says what stayed beside it, and the next call takes that away
      const d = path.join(root, 'd.mp4')
      vi.spyOn(fs, 'unlinkSync').mockImplementation((p2) => {
        if (String(p2) === `${d}.unfinished`) throw refusal('EPERM', 'unlink')
        return real.unlink(p2)
      })
      const j4 = await call(d)
      expect(j4).toMatchObject({ ok: true, state: 'DONE', already: false })
      expect(j4.note).toMatch(/d\.mp4\.unfinished could not be taken away \(EPERM at unlink\)\. It is a second name of the whole file and costs no room; the same line again takes it away/)
      expect(fs.readFileSync(d).equals(bytes)).toBe(true)
      expect(beside(d)).toEqual(['d.mp4', 'd.mp4.unfinished', 'd.mp4.unfinished.json'])
      vi.restoreAllMocks()
      expect(await call(d)).toMatchObject({ ok: true, state: 'DONE', already: true })
      expect(beside(d)).toEqual(['d.mp4'])

      // 5. any other refusal of the system in the middle of the work is one line with a code, not an error of the
      //    tool; a full disk has the code of too little room. (The record of the call's scratch folder is written
      //    before the work: it is let through here and refused by itself in 6.)
      seeRecords()
      vi.spyOn(fs, 'fsyncSync').mockImplementation((fd) => {
        if (records.has(fd)) return real.fsync(fd)
        throw refusal('EIO', 'fsync')
      })
      const e5 = await refused(call(path.join(root, 'e.mp4')))
      expect(e5.code).toBe(P.CODE.DISK)
      expect(e5.message).toMatch(/the system refused a step of the work \(EIO at fsync\)/)
      vi.restoreAllMocks()
      seeRecords()
      vi.spyOn(fs, 'writeSync').mockImplementation(((fd: number, ...more: unknown[]) => {
        if (records.has(fd)) return (real.write as (...a: unknown[]) => number)(fd, ...more)
        throw refusal('ENOSPC', 'write')
      }) as typeof fs.writeSync)
      const e6 = await refused(call(path.join(root, 'g.mp4')))
      expect(e6.code).toBe(P.CODE.ROOM)
      expect(e6.message).toMatch(/the disk is full \(ENOSPC at write\)/)
      vi.restoreAllMocks()

      // 6. the same two at the record itself, before anything is fetched: a line that names the scratch place, the
      //    code of the system's refusal for the one and the code of too little room for the full disk; no record
      //    and no folder of the call stays behind
      const w6 = watched()
      const home = path.join(root, 'scratch', P.SCRATCH_HOME)
      const inHome = () => (fs.existsSync(home) ? fs.readdirSync(home) : [])
      vi.spyOn(fs, 'fsyncSync').mockImplementation(() => {
        throw refusal('EIO', 'fsync')
      })
      const e7 = await refused(call(path.join(root, 'h.mp4'), { git: w6.git }))
      expect(e7.code).toBe(P.CODE.DISK)
      // (Order 657, ruling 11: another place inside the one that was named is tried before it is offered. The disk
      // refuses there too, so none is offered: the way is stop, and the words name what must be changed first)
      expect(e7.message).toBe(`the scratch place ${path.join(root, 'scratch')} cannot be used: the system says EIO at fsync. Nothing was fetched. Name another with --scratch. No other place for --scratch is offered in ${path.join(root, 'scratch')}, where the call chose: the system says EIO at fsync there. Nothing more is called by itself. This must be changed first: name a --scratch in a folder that this user may write, on a disk that gives a file a second name (NTFS on Windows). Then call the line again`)
      expect({ way: e7.way, next: cut(e7).next, newScratch: e7.more?.newScratch }).toEqual({ way: 'stop', next: null, newScratch: undefined })
      expect(fs.readdirSync(path.join(root, 'scratch')).filter((n) => n.startsWith('film-parts-place'))).toEqual([])
      vi.restoreAllMocks()
      vi.spyOn(fs, 'writeSync').mockImplementation(() => {
        throw refusal('ENOSPC', 'write')
      })
      const e8 = await refused(call(path.join(root, 'i.mp4'), { git: w6.git }))
      expect(e8.code).toBe(P.CODE.ROOM)
      expect(e8.code).toBe(13)
      expect(e8.message).toMatch(/^the scratch place .*scratch is full \(ENOSPC at write\): not even the record of this call could be written there\. Nothing was fetched\. Free room there or name another with --scratch$/)
      vi.restoreAllMocks()
      expect(w6.calls).toEqual([])
      // (the mark of the one call that takes hard ends away is written by the same system call on some versions
      //  of node: it may stand there empty, and the next call takes it over)
      expect(inHome().filter((n) => n !== 'sweep.lock')).toEqual([])
    } finally {
      vi.restoreAllMocks()
    }
    // 7. the command says such a refusal in one line too, with no line of its own code behind it (a.mp4 is a file:
    //    no folder can be made under it)
    const r = cli(['join', '--repo', origin, '--branch', BRANCH, '--name', name, '--out', path.join(root, 'a.mp4', 'x', 'y.mp4')])
    expect(r.code).toBe(42)
    expect(r.err.trim().split('\n').length).toBe(1)
    expect(r.err).toMatch(/^film-parts: the system refused a step of the work \(E[A-Z]+ at mkdir/)
    expect(r.last).toMatchObject({ ok: false, code: 42 })
  })
})

describe('film-parts: nothing holds a call', () => {
  it('the minutes of a call are a true end: it ends by them wherever it stands, with all it started, and looks for that end only so long', async () => {
    const root = room()
    const f = makeFilm(root, THREE())
    const real = { sleep: undefined }

    // 1. origin holds a push for 40 s (a hook that waits): the call ends when its 10 s are over, not when the hook lets go
    const origin = makeOrigin(root)
    holdPushes(origin, 40)
    const t1 = Date.now()
    const e1 = await refused(sendIt(f, origin, path.join(root, 'parts'), { ...real, minutes: 10 / 60 }).run)
    const took1 = Date.now() - t1
    expect(hookPid(origin)).not.toBe(null) // the push was under way
    expect(e1.code).toBe(P.CODE.TIME)
    expect(e1.message).toMatch(/minutes were over/)
    expect(e1.message).toMatch(/push 1/)
    expect(took1).toBeGreaterThanOrEqual(10_000)
    expect(took1).toBeLessThan(10_000 + 5_000)
    // what the push had started is ended with it: the hook is gone, and origin took nothing
    expect(await goneWithin(hookPid(origin)!, 3000)).toBe(true)
    expect(headOf(origin)).toBe(null)

    // 2. minutes that are over before the films are read: nothing is started after them, not one call of git
    const origin2 = makeOrigin(root, 'origin2.git')
    const w = watched()
    const e2 = await refused(sendIt(f, origin2, path.join(root, 'parts2'), { ...real, minutes: 1e-6, git: w.git }).run)
    expect(e2.code).toBe(P.CODE.TIME)
    expect(w.calls).toEqual([])
    expect(headOf(origin2)).toBe(null)
    expect(fs.existsSync(path.join(root, 'parts2'))).toBe(false)

    // 3. a call that had sent something when its minutes were over says RUNNING, and the next call goes on from there
    const origin3 = makeOrigin(root, 'origin3.git')
    let held = false
    const w3 = watched((word) => {
      // the hook is laid when the first part is on origin: the push after it is held
      if (word === 'push' && !held && headOf(origin3) && treeAt(origin3, headOf(origin3)!).size >= 4) {
        holdPushes(origin3, 40)
        held = true
      }
      return undefined
    })
    const t3 = Date.now()
    const r3: any = await sendIt(f, origin3, path.join(root, 'parts3'), { ...real, minutes: 12 / 60, git: w3.git }).run
    expect(r3.state).toBe('RUNNING')
    expect(r3.ok).toBe(true)
    expect(r3.sent.pushes).toBeGreaterThanOrEqual(2)
    expect(r3.note).toMatch(/minutes were over/)
    expect(Date.now() - t3).toBeLessThan(12_000 + 5_000)
    expect(await goneWithin(hookPid(origin3)!, 3000)).toBe(true)
    fs.rmSync(path.join(origin3, 'hooks', 'pre-receive'))
    const r3b: any = await sendIt(f, origin3, path.join(root, 'parts3')).run
    expect(r3b.state).toBe('DONE')

    // 4. a push that gives no sign is ended after its stall time with all it started; the call does not wait for the hook
    const origin4 = makeOrigin(root, 'origin4.git')
    holdPushes(origin4, 40)
    const t4 = Date.now()
    const e4 = await refused(sendIt(f, origin4, path.join(root, 'parts4'), { stall: 2, tries: 1 }).run)
    expect(e4.code).toBe(P.CODE.PUSH)
    expect(hookPid(origin4)).not.toBe(null)
    expect(Date.now() - t4).toBeLessThan(20_000)
    expect(await goneWithin(hookPid(origin4)!, 3000)).toBe(true)

    // 5. a call that is ended from outside takes with it what it started (Windows has no such signal to hand on)
    if (process.platform !== 'win32') {
      const origin5 = makeOrigin(root, 'origin5.git')
      holdPushes(origin5, 40)
      const child = spawn(process.execPath, [TOOL, 'send', '--film', f.film, '--clone', path.join(root, 'parts5'), '--repo', origin5, '--branch', BRANCH, '--part-bytes', String(PART), '--gap', '0', '--minutes', '0'], { stdio: ['ignore', 'pipe', 'ignore'] })
      let said = ''
      child.stdout!.setEncoding('utf8').on('data', (d: string) => (said += d))
      const read = new Promise((r) => child.stdout!.once('end', r))
      const ended = new Promise((r) => child.once('exit', (code) => r(code)))
      for (const end = Date.now() + 30_000; Date.now() < end && hookPid(origin5) === null; ) await new Promise((r) => setTimeout(r, 50))
      expect(hookPid(origin5)).not.toBe(null)
      child.kill('SIGTERM')
      expect(await ended).toBe(143)
      expect(await goneWithin(hookPid(origin5)!, 3000)).toBe(true)
      // and it says so in a last line of JSON of its own, with the way on as one word: the same line again
      await Promise.race([read, new Promise((r) => setTimeout(r, 5000))])
      expect(JSON.parse(said.split('\n').filter(Boolean).at(-1) ?? 'null')).toMatchObject({ tool: 'film-parts', word: 'send', ok: false, code: 143, way: 'again' })
    }
  })

  it('a sign in that the server refuses is named as no access, code 20, at the sending and at the receiving end', async () => {
    const root = room()
    const f = makeFilm(root, THREE())
    const server = await refusingServer(root)
    try {
      const e1 = await refused(sendIt(f, server.address, path.join(root, 'parts'), server.http).run)
      expect(e1.code).toBe(P.CODE.ACCESS)
      expect(e1.message).toMatch(/^no access to http:\/\/127\.0\.0\.1:\d+\/films\.git: /)
      expect(e1.message).toMatch(/never asks for a name or a password/)
      const asked = server.seen.length
      expect(asked).toBeGreaterThan(0)
      const e2 = await refused(P.join({ repo: server.address, branch: BRANCH, name: 'a.mp4', out: path.join(root, 'a.mp4'), scratch: root, wait: 0, ...server.http }))
      expect(e2.code).toBe(P.CODE.ACCESS)
      expect(fs.existsSync(path.join(root, 'a.mp4'))).toBe(false)
      const e3 = await refused(P.sums({ repo: server.address, branch: BRANCH, scratch: root, wait: 0, ...server.http }))
      expect(e3.code).toBe(P.CODE.ACCESS)
      // a refused sign in is not tried again: one asking a call (git asks once without a sign in, and no more)
      expect(server.seen.length - asked).toBeLessThanOrEqual(2 * asked)
    } finally {
      await server.close()
    }
  })

  it('asks no sign in helper that could open a window: only those that answer from what is stored; and ssh is told never to ask', async () => {
    const root = room()
    const f = makeFilm(root, THREE())
    // which helpers are asked: Git Credential Manager (it is told never to ask), gh, and git's own store and cache
    for (const yes of ['manager', 'manager-core', 'store', 'store --file /home/x/.sign-in', 'cache', 'cache --timeout=3600', '/usr/local/bin/git-credential-manager', 'C:/Program Files/Git/mingw64/bin/git-credential-manager.exe', '!gh auth git-credential', '!/usr/bin/gh auth git-credential', "!'C:\\Program Files\\GitHub CLI\\gh.exe' auth git-credential", '!"C:\\Program Files\\GitHub CLI\\gh.exe" auth git-credential']) expect([yes, P.asksNothing(yes)]).toEqual([yes, true])
    for (const no of ['osxkeychain', 'libsecret', 'wincred', '!f() { echo username=x; }; f', '/opt/ask-me', '!gh auth login', 'manager; other', 'store; other', '!gh auth git-credential; other', '!/usr/bin/gh auth git-credential && other', '']) expect([no, P.asksNothing(no)]).toEqual([no, false])

    const server = await refusingServer(root)
    const before = { ...process.env }
    try {
      // this machine has a helper that would ask (it notes that it was called), once for every address and once for
      // this one; and git's own store, which answers from a file
      const called = path.join(root, 'helper-called.txt')
      const asks = path.join(root, 'asks.mjs')
      fs.writeFileSync(asks, `import fs from 'node:fs'\nfs.appendFileSync(${JSON.stringify(called)}, process.argv.slice(2).join(' ') + '\\n')\n`)
      const node = process.execPath.replace(/\\/g, '/')
      const line = `!"${node}" "${asks.replace(/\\/g, '/')}"`
      const stored = path.join(root, 'stored-sign-in')
      fs.writeFileSync(stored, `http://nobody:not-a-real-one@${server.host}\n`)
      server.set('credential.helper', line)
      server.set('credential.helper', `store --file "${stored.replace(/\\/g, '/')}"`)
      server.set(`credential.http://${server.host}.helper`, `${line} for-this-address`)
      const e1 = await refused(sendIt(f, server.address, path.join(root, 'parts'), server.http).run)
      expect(e1.code).toBe(P.CODE.ACCESS)
      // the helper that could ask was never started, by neither of its two settings
      expect(fs.existsSync(called)).toBe(false)
      // the one that answers from a file was asked, and what it gave went to the server
      expect(server.seen.some((x) => x.auth === `Basic ${Buffer.from('nobody:not-a-real-one').toString('base64')}`)).toBe(true)
      // the line says that two were left out, and nothing of what they are
      expect(e1.message).toMatch(/2 sign in helpers of this machine were not asked/)
      expect(e1.message).not.toMatch(/asks\.mjs|not-a-real-one|for-this-address/)
      // the receiving end the same
      const n = server.seen.length
      const e2 = await refused(P.sums({ repo: server.address, branch: BRANCH, scratch: root, wait: 0, ...server.http }))
      expect(e2.code).toBe(P.CODE.ACCESS)
      expect(fs.existsSync(called)).toBe(false)
      expect(server.seen.length).toBeGreaterThan(n)
      expect(e2.message).toMatch(/2 sign in helpers of this machine were not asked/)

      // ssh: what the machine set for it is kept and told never to ask; a program that is not ssh is not started
      expect(P.sshLine('')).toBe('ssh -oBatchMode=yes')
      expect(P.sshLine('ssh -i /home/x/.ssh/films')).toBe('ssh -i /home/x/.ssh/films -oBatchMode=yes')
      expect(P.sshLine('"C:/Windows/System32/OpenSSH/ssh.exe" -i key')).toBe('"C:/Windows/System32/OpenSSH/ssh.exe" -i key -oBatchMode=yes')
      expect(P.sshLine("'C:\\Program Files\\PuTTY\\plink.exe'")).toBe("'C:\\Program Files\\PuTTY\\plink.exe' -batch")
      expect(P.sshLine('/opt/a-wrapper --ask')).toBe('ssh -oBatchMode=yes')
      const bin = path.join(root, 'bin')
      fs.mkdirSync(bin)
      const told = path.join(root, 'ssh-told.txt')
      fs.writeFileSync(path.join(bin, 'ssh'), `#!/bin/sh\necho "$@" > "${told.replace(/\\/g, '/')}"\necho "ask: $SSH_ASKPASS_REQUIRE" >> "${told.replace(/\\/g, '/')}"\nexit 255\n`, { mode: 0o755 })
      process.env.GIT_SSH_COMMAND = `"${path.join(bin, 'ssh').replace(/\\/g, '/')}" -i a-key-of-the-machine`
      const e3 = await refused(sendIt(f, 'ssh://git@127.0.0.1:1/films.git', path.join(root, 'parts-ssh'), { tries: 1 }).run)
      expect([P.CODE.FETCH, P.CODE.ACCESS]).toContain(e3.code)
      const lines = fs.readFileSync(told, 'utf8').split('\n')
      expect(lines[0]).toMatch(/^-i a-key-of-the-machine -oBatchMode=yes /)
      expect(lines[1]).toBe('ask: never')
    } finally {
      for (const k of ['GIT_SSH_COMMAND', 'GIT_SSH']) {
        if (before[k] === undefined) delete process.env[k]
        else process.env[k] = before[k]
      }
      await server.close()
    }
  })

  it('a refusal by a rule of origin (a hook that says no) is named as that, code 22, and is not tried again', async () => {
    const root = room()
    const origin = makeOrigin(root)
    fs.mkdirSync(path.join(origin, 'hooks'), { recursive: true })
    fs.writeFileSync(path.join(origin, 'hooks', 'pre-receive'), '#!/bin/sh\necho "no films on this server: ask its keeper" >&2\nexit 1\n', { mode: 0o755 })
    const f = makeFilm(root, THREE())
    const w = watched()
    const s = sendIt(f, origin, path.join(root, 'parts'), { git: w.git })
    const e = await refused(s.run)
    expect(e.code).toBe(P.CODE.REFUSED)
    expect(e.code).toBe(22)
    // one push, no wait, no second try
    expect(w.of('push').length).toBe(1)
    expect(s.sleeps).toEqual([])
    expect(s.lines.filter((l) => /try \d+ of \d+ failed/.test(l))).toEqual([])
    // the line names git's word for it and what the rule itself said
    expect(e.message).toMatch(/^origin refused push 1 by a rule of its own \(pre-receive hook declined\): no films on this server: ask its keeper\. /)
    expect(e.message).toMatch(/is not tried again/)
    expect(headOf(origin)).toBe(null)
  })
})

describe('film-parts: the states', () => {
  it('DONE is said only with the pin passed before the finished mark is written: a pin that fails after the parts were sent leaves no mark', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    const answer = path.join(f.film, 'pin-answer.json')
    const pass = (yes: boolean) => fs.writeFileSync(answer, JSON.stringify(yes ? { pass: true, pin: PIN, engine: ENGINE } : { pass: false, pin: PIN, engine: ENGINE, why: 'the head moved off the pin' }))
    // the checkout leaves the pin while the parts are on their way: at the second push of the call
    const w = watched((word_, _args, n) => {
      if (word_ === 'push' && n === 2) pass(false)
      return undefined
    })
    const e = await refused(sendIt(f, origin, clone, { git: w.git }).run)
    expect(e.code).toBe(P.CODE.PIN)
    expect(e.message).toMatch(/the finished mark is not written/)
    expect(e.message).toMatch(/the head moved off the pin/)
    expect(e.more).toMatchObject({ ok: false, state: 'FAILED', whole: false, pinAfterPass: false })
    // every part is on origin and no mark: the receiving end does not take it for a whole sending
    const tree = treeAt(origin, headOf(origin)!)
    expect(tree.has(P.DONE_PATH)).toBe(false)
    expect([...tree.keys()].filter((p) => p.endsWith('.part')).length).toBe(8)
    expect((await refused(P.sums({ repo: origin, branch: BRANCH }))).code).toBe(P.CODE.UNFINISHED)
    // while the pin does not pass, the same line changes nothing on origin
    const head = headOf(origin)
    expect((await refused(sendIt(f, origin, clone).run)).code).toBe(P.CODE.PIN)
    expect(headOf(origin)).toBe(head)
    // the pin passes again: the same line writes the mark alone, and DONE carries the pin's line from before the mark
    pass(true)
    const before = pinCalls(f.film).length
    const w2 = watched()
    const r: any = await sendIt(f, origin, clone, { git: w2.git }).run
    expect(r).toMatchObject({ ok: true, state: 'DONE', whole: true, pinAfterPass: true })
    expect(r.pinAfter).toMatch(/^PASS/)
    expect(r.sent).toMatchObject({ pushes: 1, parts: 0 })
    expect(w2.of('push').length).toBe(1)
    // the pin was asked twice by that call: at its start, and before the mark
    expect(pinCalls(f.film).length - before).toBe(2)
    expect(treeAt(origin, headOf(origin)!).has(P.DONE_PATH)).toBe(true)

    // a sending that stands whole on origin, and a pin that does not pass when the call looks again: no DONE either
    const w3 = watched((word_, _args, n) => {
      if (word_ === 'ls-remote' && n === 1) pass(false)
      return undefined
    })
    const e3 = await refused(sendIt(f, origin, clone, { git: w3.git }).run)
    expect(e3.code).toBe(P.CODE.PIN)
    expect(e3.more).toMatchObject({ ok: false, whole: true, pinAfterPass: false })
    expect(w3.of('push').length).toBe(0)
  })

  it('join --unfinished never gives the final name and never says DONE while the finished mark is missing, even with every part there', async () => {
    const { root, origin, f } = await sentThree()
    const name = 'Snow Globe - With Prompt - 3840x2160.mp4'
    const out = path.join(root, 'with.mp4')
    // the mark is taken off the branch: every part is there, and the sending is not marked whole
    const whole = readBranch(origin)
    const marked = headOf(origin)!
    const open = new Map(whole)
    open.delete(P.DONE_PATH)
    writeBranch(origin, open)
    const e = await refused(P.join({ repo: origin, branch: BRANCH, name, out, unfinished: true }))
    expect(e.code).toBe(P.CODE.UNFINISHED)
    expect(e.code).toBe(31)
    expect(e.message).toMatch(/has no finished mark/)
    expect(e.message).toMatch(/is not given its name/)
    expect(e.more).toMatchObject({ ok: false, state: 'UNDER WAY', finished: false, partsProven: 4 })
    // the proven bytes stay under the unfinished name; the final name is not there
    expect(fs.existsSync(out)).toBe(false)
    expect(fs.readFileSync(`${out}.unfinished`).equals(f.files.get(name)!)).toBe(true)
    // the same call again says the same and fetches no part a second time
    const w = watched()
    const e2 = await refused(P.join({ repo: origin, branch: BRANCH, name, out, unfinished: true, git: w.git }))
    expect(e2.code).toBe(P.CODE.UNFINISHED)
    expect(e2.more).toMatchObject({ state: 'UNDER WAY', partsResumed: 4, partsFetched: 0 })
    expect(fs.existsSync(out)).toBe(false)
    // sums with the switch: every part proven, and still not ok and not DONE
    expect(await P.sums({ repo: origin, branch: BRANCH, unfinished: true })).toMatchObject({ ok: false, state: 'UNDER WAY', finished: false, partsProven: 8 })
    // the command: code 31, and the last line says the same
    const c = cli(['join', '--repo', origin, '--branch', BRANCH, '--name', name, '--out', out, '--unfinished'])
    expect(c.code).toBe(31)
    expect(c.last).toMatchObject({ ok: false, code: 31, state: 'UNDER WAY', finished: false })
    expect(fs.existsSync(out)).toBe(false)
    // the mark comes: the same line names the file, with not one part fetched again
    g(origin, ['update-ref', `refs/heads/${BRANCH}`, marked])
    const j: any = await P.join({ repo: origin, branch: BRANCH, name, out })
    expect(j).toMatchObject({ ok: true, state: 'DONE', finished: true, partsResumed: 4, partsFetched: 0 })
    expect(fs.readFileSync(out).equals(f.files.get(name)!)).toBe(true)
    expect(fs.existsSync(`${out}.unfinished`)).toBe(false)
  })
})

describe('film-parts: an origin that hands out no branch without its files', () => {
  it('is refused with a clear line and code 43 before anything is fetched: by join, by sums and by a sender in a new folder', async () => {
    const { root, origin, f } = await sentThree()
    const name = 'Snow Globe - With Prompt - 3840x2160.mp4'
    const out = path.join(root, 'with.mp4')
    const fetches = (w: ReturnType<typeof watched>) => w.of('fetch').length
    // origin takes git's filter no longer: asked for a branch without its files, it would send every part with it
    g(origin, ['config', 'uploadpack.allowFilter', 'false'])
    const w = watched()
    const e = await refused(P.join({ repo: origin, branch: BRANCH, name, out, git: w.git }))
    expect(e.code).toBe(P.CODE.NO_FILTER)
    expect(e.code).toBe(43)
    expect(e.message).toMatch(/does not hand out a branch without its files/)
    expect(e.message).toMatch(/[Nn]othing was fetched/)
    expect(fetches(w)).toBe(0)
    expect(fs.existsSync(out)).toBe(false)
    expect(fs.existsSync(`${out}.unfinished`)).toBe(false)
    const w2 = watched()
    expect((await refused(P.sums({ repo: origin, branch: BRANCH, git: w2.git }))).code).toBe(43)
    expect(fetches(w2)).toBe(0)
    // a sender in a new parts folder must read what origin holds: the same refusal, and origin stays as it is
    const head = headOf(origin)
    const w3 = watched()
    const e3 = await refused(sendIt(f, origin, path.join(root, 'parts-2'), { git: w3.git }).run)
    expect(e3.code).toBe(43)
    expect(fetches(w3)).toBe(0)
    expect(w3.of('push').length).toBe(0)
    expect(headOf(origin)).toBe(head)
    // the command: code 43, and its last line says so
    const c = cli(['join', '--repo', origin, '--branch', BRANCH, '--name', name, '--out', out])
    expect(c.code).toBe(43)
    expect(c.last).toMatchObject({ ok: false, code: 43 })

    // git's older way of speaking (protocol 0) names what origin can do in another place: it is read there as well
    const olderCalls: string[][] = []
    const older: Git = (args, o) => (olderCalls.push(args), P.runGit(['-c', 'protocol.version=0', ...args], o))
    expect((await refused(P.sums({ repo: origin, branch: BRANCH, git: older }))).code).toBe(43)
    expect(olderCalls.filter((a) => word(a) === 'fetch').length).toBe(0)

    // a far end that says it takes the filter and then does not: the fetch is ended at git's own word, it is not
    // tried again, and the call is refused in the same way
    const lyingCalls: string[][] = []
    const lying: Git = async (args, o) => {
      lyingCalls.push(args)
      if (word(args) !== 'ls-remote') return P.runGit(args, o)
      g(origin, ['config', 'uploadpack.allowFilter', 'true'])
      try {
        return await P.runGit(args, o)
      } finally {
        g(origin, ['config', 'uploadpack.allowFilter', 'false'])
      }
    }
    const e5 = await refused(P.sums({ repo: origin, branch: BRANCH, git: lying, sleep: async () => {} }))
    expect(e5.code).toBe(43)
    expect(e5.message).toMatch(/the fetch was ended/)
    expect(lyingCalls.filter((a) => word(a) === 'fetch').length).toBe(1)

    // the filter is taken again: the same lines pass, in both of git's ways of speaking
    g(origin, ['config', 'uploadpack.allowFilter', 'true'])
    // (in its older way of speaking a server hands out a file by its name only where it is set so, as GitHub is)
    g(origin, ['config', 'uploadpack.allowAnySHA1InWant', 'true'])
    expect(await P.sums({ repo: origin, branch: BRANCH, git: older })).toMatchObject({ ok: true, state: 'DONE', filter: 'held' })
    const j: any = await P.join({ repo: origin, branch: BRANCH, name, out })
    expect(j).toMatchObject({ ok: true, state: 'DONE', filter: 'held' })
    expect(fs.readFileSync(out).equals(f.files.get(name)!)).toBe(true)
    const r3: any = await sendIt(f, origin, path.join(root, 'parts-3')).run
    expect(r3).toMatchObject({ ok: true, state: 'DONE', whole: true })
    expect(headOf(origin)).toBe(head)
  })

  it('an origin that hands out no file by its name says so once: code 43 at the first file, and no second try is waited for', async () => {
    const { origin } = await sentThree()
    // git's older way of speaking (protocol 0) hands out a file by its name only where the server is set so
    const calls: string[][] = []
    const older: Git = (args, o) => (calls.push(args), P.runGit(['-c', 'protocol.version=0', ...args], o))
    const sleeps: number[] = []
    const e = await refused(P.sums({ repo: origin, branch: BRANCH, git: older, sleep: async (ms: number) => void sleeps.push(ms) }))
    expect(e.code).toBe(43)
    expect(e.message).toMatch(/does not hand out a file by its name/)
    expect(e.message).toMatch(/No part was fetched/)
    expect(sleeps).toEqual([])
    // two fetches: the head, which is names alone, and one try for the first file
    expect(calls.filter((a) => word(a) === 'fetch').length).toBe(2)
  })

  it('what origin says it can do is read from both of git\'s ways of speaking, and "not seen" is not taken for yes', () => {
    const line = (text: string, who = '          git<') => `23:59:59.000000 pkt-line.c:85           packet: ${who} ${text}`
    // protocol 2: a line of its own for what a fetch can do
    expect(P.filterIn([line('version 2'), line('ls-refs=unborn'), line('fetch=shallow wait-for-done filter'), line('0000')].join('\n'))).toBe(true)
    expect(P.filterIn([line('version 2'), line('fetch=shallow wait-for-done'), line('0000')].join('\r\n'))).toBe(false)
    expect(P.filterIn([line('version 2'), line('fetch'), line('0000')].join('\n'))).toBe(false)
    // protocol 0: behind the first name
    const oid = 'b5eca51581d46b214995799c5ff1044ea66a2b3e'
    expect(P.filterIn(line(`${oid} HEAD\\0multi_ack thin-pack no-done symref=HEAD:refs/heads/main filter object-format=sha1 agent=git/x`))).toBe(true)
    expect(P.filterIn(line(`${oid} refs/heads/film/4k-parts\\0multi_ack thin-pack include-tag object-format=sha1`, '   ls-remote<'))).toBe(false)
    // a name that only looks like the word does not count, nor does what this end sent or what a far end of a
    // folder on this machine was sent
    expect(P.filterIn(line('fetch=shallow nofilter filters'))).toBe(false)
    expect(P.filterIn(line('fetch=shallow filter', '   ls-remote>'))).toBe(null)
    expect(P.filterIn(line('fetch=shallow filter', '  upload-pack<'))).toBe(null)
    // nothing seen: not yes
    expect(P.filterIn('')).toBe(null)
    expect(P.filterIn(line('version 2'))).toBe(null)
  })
})

describe('film-parts: the PC\'s line', () => {
  it('gives author and trailer by itself: on a machine with no git name at all every commit carries them', () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    // the help names the PC's line, and that line gives both
    const help = spawnSync(process.execPath, [TOOL, 'help'], { encoding: 'utf8' }).stdout
    const line = /node tools\/film-parts\.mjs send --film \S+ --clone \S+ --repo \S+ --branch \S+ --author "([^"]+)" --trailer "([^"]+)"/.exec(help)
    expect(line).not.toBe(null)
    const [, author, trailer] = line!
    expect(author).toBe('Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>')
    expect(trailer).toBe('Co-authored-by: Perplexity <noreply@perplexity.ai>')
    // the same line stands at the head of the tool's file, for a reader of the file
    expect(fs.readFileSync(TOOL, 'utf8')).toContain(`--branch film/4k-parts --author "${author}" --trailer "${trailer}"`)

    // a machine with no git name anywhere: an empty home folder, no file of settings for the user or the machine,
    // and no name in the environment
    const home = path.join(root, 'an empty home')
    fs.mkdirSync(home)
    const env: Record<string, string> = {}
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(GIT_.*|EMAIL|XDG_CONFIG_HOME|HOME|USERPROFILE|HOMEDRIVE|HOMEPATH)$/i.test(k)) env[k] = v
    Object.assign(env, { HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, 'none'), GIT_CONFIG_NOSYSTEM: '1' })
    const r = spawnSync(process.execPath, [TOOL, 'send', '--film', f.film, '--clone', clone, '--repo', origin, '--branch', BRANCH, '--part-bytes', String(PART), '--push-bytes', String(3 * PART), '--gap', '0', '--minutes', '0', '--author', author, '--trailer', trailer], { encoding: 'utf8', env })
    expect(r.stderr).toBe('')
    expect(r.status).toBe(0)
    expect(JSON.parse(r.stdout.split('\n').filter(Boolean).at(-1)!)).toMatchObject({ ok: true, state: 'DONE', whole: true })
    // git on that machine knows no name indeed, in the parts folder as anywhere
    for (const key of ['user.name', 'user.email']) expect(spawnSync('git', ['-C', clone, 'config', '--get', key], { env }).status).toBe(1)
    // and the tool laid nothing into that home folder: no file of settings, and no other file. On Windows the
    // PowerShell that reads the hour for the tool's marks writes into AppData there: that name alone is let through
    const laid = laidInHome(home)
    expect(laid.notOfTheSystem).toEqual([])
    if (process.platform !== 'win32') expect(laid.all).toEqual([])
    else console.log(`MEASURED (win32) after a whole send by the PC's line the home folder that was empty holds: ${laid.all.join(', ') || 'nothing'}`)
    // every commit of the branch is by the given author, as author and as committer, and ends once with the trailer
    const commits = g(origin, ['log', '--format=%an <%ae>%x00%cn <%ce>%x00%B%x01', `refs/heads/${BRANCH}`]).split('\x01').map((c) => c.replace(/^\n/, '')).filter((c) => c.trim())
    expect(commits.length).toBeGreaterThanOrEqual(4)
    for (const c of commits) {
      const [by, committed, body] = c.split('\0')
      expect(by).toBe(author)
      expect(committed).toBe(author)
      expect(body.trimEnd().split('\n').at(-1)).toBe(trailer)
      expect(body.split(trailer).length - 1).toBe(1)
      expect(body.trimEnd().split('\n').at(-2)).toBe('')
    }
    // without the two switches the same machine still commits: by the tool's own name, and no call is stopped
    const origin2 = makeOrigin(root, 'origin2.git')
    const r2 = spawnSync(process.execPath, [TOOL, 'send', '--film', f.film, '--clone', path.join(root, 'parts2'), '--repo', origin2, '--branch', BRANCH, '--part-bytes', String(PART), '--push-bytes', String(3 * PART), '--gap', '0', '--minutes', '0'], { encoding: 'utf8', env })
    expect(r2.status).toBe(0)
    expect(g(origin2, ['log', '-1', '--format=%an <%ae>|%cn <%ce>', `refs/heads/${BRANCH}`]).trim()).toBe('film-parts <film-parts@users.noreply.github.com>|film-parts <film-parts@users.noreply.github.com>')
  })
})

describe('film-parts: the receiving end reads the sending that was handed over, and no other', () => {
  it('a manifest hash that is named must be the one on the branch: another sending there, whole and well formed, is refused with code 30 before one part is fetched', async () => {
    const s = await theSending()
    const root = room()
    const named = s.result.manifestSha256 as string
    const first = [...s.f.files.keys()][0]
    // the sending that was handed over passes with its hash named, and says that hash
    const good = await P.sums({ repo: s.origin, branch: BRANCH, scratch: path.join(root, 's1'), manifestSha256: named })
    expect(good).toMatchObject({ ok: true, state: 'DONE', manifestSha256: named })
    // another sending of this very tool, whole and finished, on a branch of the same name
    const origin2 = makeOrigin(root, 'another.git')
    const f2 = makeFilm(root, { [first]: randomBytes(2 * PART + 7) }, 'film2')
    const other = (await sendIt(f2, origin2, path.join(root, 'parts2')).run) as any
    expect(other).toMatchObject({ ok: true, state: 'DONE' })
    expect(other.manifestSha256).not.toBe(named)
    // unnamed, it is read as any sending is: nothing tells the two apart
    expect(await P.sums({ repo: origin2, branch: BRANCH, scratch: path.join(root, 's0') })).toMatchObject({ ok: true, state: 'DONE' })
    const w = watched()
    const out = path.join(root, 'joined.mp4')
    for (const run of [
      () => P.sums({ repo: origin2, branch: BRANCH, scratch: path.join(root, 's2'), manifestSha256: named, git: w.git }),
      () => P.join({ repo: origin2, branch: BRANCH, name: first, out, scratch: path.join(root, 's3'), manifestSha256: named, git: w.git }),
    ]) {
      const e = await refused(run())
      expect(e.code).toBe(P.CODE.MANIFEST)
      expect(e.message).toContain(named)
      expect(e.message).toContain(other.manifestSha256)
    }
    // each of the two fetched the head without its files and the manifest by its name, and nothing after that
    expect(w.of('fetch').length).toBe(4)
    expect(fs.readdirSync(root).filter((n) => n.startsWith('joined'))).toEqual([])
    // a hash of another shape is a wrong switch, said before origin is asked anything
    const w2 = watched()
    expect((await refused(P.sums({ repo: s.origin, branch: BRANCH, manifestSha256: named.slice(1), git: w2.git }))).code).toBe(P.CODE.USAGE)
    expect(w2.calls).toEqual([])
    // the command takes the switch for both words
    const no = cli(['sums', '--repo', origin2, '--branch', BRANCH, '--manifest-sha256', named])
    expect(no.code).toBe(30)
    expect(no.last).toMatchObject({ ok: false, code: 30 })
    const yes = cli(['join', '--repo', s.origin, '--branch', BRANCH, '--name', first, '--out', out, '--manifest-sha256', named])
    expect(yes.code).toBe(0)
    expect(yes.last).toMatchObject({ ok: true, state: 'DONE', manifestSha256: named })
    expect(sha256(fs.readFileSync(out))).toBe(sha256(s.f.files.get(first)!))
  })
})

/** Every file under a folder, as one text. */
function allText(dir: string): string {
  let text = ''
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    text += e.isDirectory() ? allText(p) : `${p}\n${fs.readFileSync(p, 'latin1')}\n`
  }
  return text
}

describe('film-parts: the address of origin', () => {
  it('an address with a name or a word of access inside is refused before git sees it: it is never printed and never written into the parts folder', async () => {
    const root = room()
    const f = makeFilm(root, { 'One.mp4': randomBytes(1500) })
    const hidden = 'Wd9-not-to-be-seen'
    const addresses = [`https://someone:${hidden}@films.invalid/films.git`, `https://${hidden}@films.invalid/films.git`, `ssh://someone:${hidden}@films.invalid/films.git`]
    for (const [i, address] of addresses.entries()) {
      const clone = path.join(root, `parts-${i}`)
      const w = watched()
      const s = sendIt(f, address, clone, { git: w.git, tries: 1 })
      const e = await refused(s.run)
      // nothing of it reached git, a line, the answer, or a file of the parts folder
      expect(w.calls.flat().join(' ')).not.toContain(hidden)
      expect(fs.existsSync(clone) ? allText(clone) : '').not.toContain(hidden)
      expect(`${e.message} ${JSON.stringify(e.more)} ${s.lines.join(' ')}`).not.toContain(hidden)
      expect(e.code).toBe(P.CODE.USAGE)
      expect(e.message).toContain('films.invalid/films.git')
      // the receiving end: the same, and git is not called at all
      const w2 = watched()
      for (const run of [() => P.sums({ repo: address, branch: BRANCH, git: w2.git, tries: 1 }), () => P.join({ repo: address, branch: BRANCH, name: 'One.mp4', out: path.join(root, 'o.mp4'), git: w2.git, tries: 1 })]) {
        const e2 = await refused(run())
        expect(e2.code).toBe(P.CODE.USAGE)
        expect(`${e2.message} ${JSON.stringify(e2.more)}`).not.toContain(hidden)
      }
      expect(w2.calls).toEqual([])
    }
    // the origin of the render checkout, taken when no --repo is given, is held to the same
    expect(spawnSync('git', ['init', '--quiet', f.film]).status).toBe(0)
    expect(spawnSync('git', ['-C', f.film, 'config', 'remote.origin.url', addresses[0]]).status).toBe(0)
    const clone = path.join(root, 'parts-own')
    const s = sendIt(f, undefined as any, clone, { tries: 1 })
    const e = await refused(s.run)
    expect(e.code).toBe(P.CODE.USAGE)
    expect(`${e.message} ${JSON.stringify(e.more)} ${s.lines.join(' ')}`).not.toContain(hidden)
    expect(fs.existsSync(clone) ? allText(clone) : '').not.toContain(hidden)
    // by the command: no line of either output carries it
    const r = cli(['sums', '--repo', addresses[0], '--branch', BRANCH])
    expect(r.code).toBe(2)
    expect(r.out + r.err).not.toContain(hidden)
    // ssh with its usual name and no password is an address like any other: it goes on to git
    for (const address of ['git@films.invalid:films.git', 'ssh://git@films.invalid/films.git']) {
      const w3 = watched(() => gitFails('fatal: this test lets git reach nothing'))
      const e3 = await refused(P.sums({ repo: address, branch: BRANCH, git: w3.git, tries: 1 }))
      expect(e3.code).not.toBe(P.CODE.USAGE)
      expect(w3.calls.length).toBeGreaterThan(0)
    }
  })

  it('reaches origin over https or ssh or in a folder of this machine and by no other way: another is refused before git is called, and git itself is told to take no other', async () => {
    const root = room()
    const f = makeFilm(root, { 'One.mp4': randomBytes(1500) })
    const server = await refusingServer(root)
    try {
      expect(P.WAYS).toEqual(['file', 'https', 'ssh'])
      for (const [address, way] of [['https://github.com/a/b', 'https'], ['git@github.com:a/b.git', 'ssh'], ['ssh://git@github.com/a/b', 'ssh'], ['C:\\render\\parts', 'file'], ['C:/render/parts', 'file'], ['/data/parts.git', 'file'], ['file:///data/parts.git', 'file'], ['folder/with:colon', 'file'], [server.address, 'http'], ['git://h/x', 'git'], ['ext::sh -c x', 'ext'], ['fd::7', 'fd']]) expect([address, P.wayOf(address)]).toEqual([address, way])
      // an address of another way: code 2 from each word, and no call of git carries it
      const others = [server.address, 'git://films.invalid/films.git', 'ftp://films.invalid/films.git', `ext::${process.execPath} -e 0`, 'fd::7']
      for (const [i, address] of others.entries()) {
        const clone = path.join(root, `parts-${i}`)
        const w = watched()
        const e = await refused(sendIt(f, address, clone, { git: w.git, tries: 1 }).run)
        expect([address, e.code]).toEqual([address, P.CODE.USAGE])
        expect(e.message).toContain(`goes by "${P.wayOf(address)}"`)
        expect(w.calls.some((a) => a.includes(address))).toBe(false)
        expect(fs.existsSync(clone)).toBe(false)
        const w2 = watched()
        for (const run of [() => P.sums({ repo: address, branch: BRANCH, git: w2.git, tries: 1 }), () => P.join({ repo: address, branch: BRANCH, name: 'One.mp4', out: path.join(root, 'o.mp4'), git: w2.git, tries: 1 })]) expect((await refused(run())).code).toBe(P.CODE.USAGE)
        expect(w2.calls).toEqual([])
      }
      expect(cli(['sums', '--repo', server.address, '--branch', BRANCH]).code).toBe(2)
      expect(server.seen).toEqual([])
      // A setting of the machine turns an https address into one in the clear. The tool's own look sees https; git
      // would go the other way. git is told the tool's list on every call: nothing reaches the server, the call
      // ends at its first step with a line that names the setting, and it is not tried again.
      server.set(`url.${server.address.replace(/films\.git$/, '')}.insteadOf`, 'https://films.invalid/')
      const turned = 'https://films.invalid/films.git'
      const s = sendIt(f, turned, path.join(root, 'parts-turned'))
      const e1 = await refused(s.run)
      expect(e1.code).toBe(P.CODE.GIT)
      expect(e1.message).toMatch(/turns https:\/\/films\.invalid\/films\.git into the way "http", which this tool does not use/)
      expect(s.sleeps).toEqual([])
      const sleeps: number[] = []
      for (const run of [() => P.sums({ repo: turned, branch: BRANCH, scratch: root, sleep: async (ms: number) => void sleeps.push(ms) }), () => P.join({ repo: turned, branch: BRANCH, name: 'One.mp4', out: path.join(root, 'o.mp4'), scratch: root, sleep: async (ms: number) => void sleeps.push(ms) })]) {
        const e2 = await refused(run())
        expect(e2.code).toBe(P.CODE.GIT)
        expect(e2.message).toContain('the way "http"')
      }
      expect(sleeps).toEqual([])
      expect(server.seen).toEqual([])
    } finally {
      await server.close()
    }
  })
})

/**
 * Settings of this machine's user that a test writes itself: while they stand, git reads no setting of this machine
 * or of its user but this one file. `end()` puts back what stood before.
 */
function ownSettings(root: string) {
  const file = path.join(root, `settings-${randomBytes(4).toString('hex')}.gitconfig`)
  fs.writeFileSync(file, '')
  const before = { global: process.env.GIT_CONFIG_GLOBAL, system: process.env.GIT_CONFIG_NOSYSTEM }
  process.env.GIT_CONFIG_GLOBAL = file
  process.env.GIT_CONFIG_NOSYSTEM = '1'
  return {
    file,
    /** One more setting, as git itself writes it. */
    set: (key: string, value: string) => {
      const r = spawnSync('git', ['config', '--file', file, '--add', key, value])
      if (r.status !== 0) throw new Error(`git config ${key}: ${r.stderr}`)
    },
    clear: () => fs.writeFileSync(file, ''),
    end: () => {
      for (const [k, v] of [['GIT_CONFIG_GLOBAL', before.global], ['GIT_CONFIG_NOSYSTEM', before.system]] as const) {
        if (v === undefined) delete process.env[k]
        else process.env[k] = v
      }
    },
  }
}
/** A folder as a shell of git reads it between single quotes. */
const forShell = (p: string) => p.replace(/\\/g, '/')

describe('film-parts: git goes to the address that was named, and to no other', () => {
  it('a setting that turns the named address into another ends send before origin is reached: code 40, a line that names both, and nothing on either', async () => {
    const root = room()
    const named = makeOrigin(root, 'named.git')
    const other = makeOrigin(root, 'other.git')
    const f = makeFilm(root, { 'One.mp4': randomBytes(2500) })
    const mine = ownSettings(root)
    try {
      mine.set(`url.${other}.insteadOf`, named)
      const w = watched()
      const s = sendIt(f, named, path.join(root, 'parts'), { git: w.git })
      const e = await refused(s.run)
      expect(e.code).toBe(P.CODE.GIT)
      expect(e.code).toBe(40)
      expect(e.message).toContain(`would read ${other}, not ${named} alone`)
      // no call reached an origin: none was asked for a name, nothing was fetched, nothing was pushed
      expect([w.of('ls-remote'), w.of('fetch'), w.of('push')]).toEqual([[], [], []])
      expect([headOf(named), headOf(other)]).toEqual([null, null])
      // such an end is not tried again
      expect(s.sleeps).toEqual([])
      // by the command: its own code, and the line on the error output
      const r = cli(['send', '--film', f.film, '--clone', path.join(root, 'parts-2'), '--repo', named, '--branch', BRANCH])
      expect(r.code).toBe(40)
      expect(r.err).toContain(`would read ${other}, not ${named} alone`)
      expect([headOf(named), headOf(other)]).toEqual([null, null])
    } finally {
      mine.end()
    }
  })

  it('a setting that gives pushes an address of their own ends send the same way, wherever it stands: of the user, or in the parts folder itself', async () => {
    const root = room()
    const f = makeFilm(root, { 'One.mp4': randomBytes(2500) })
    const mine = ownSettings(root)
    try {
      // 1. of the user: pushes to the named address are turned to another; origin is given an address for pushes;
      //    origin is given a second address beside the first
      const cases: [string, (named: string, other: string) => void, (named: string, other: string) => string][] = [
        ['turned', (named, other) => mine.set(`url.${other}.pushInsteadOf`, named), (named, other) => `would push to ${other}, not to ${named} alone`],
        ['for pushes', (_named, other) => mine.set('remote.origin.pushurl', other), (named, other) => `would push to ${other}, not to ${named} alone`],
        ['a second', (_named, other) => mine.set('remote.origin.url', other), (named, other) => `would read ${other} and ${named}, not ${named} alone`],
      ]
      for (const [i, [, set, line]] of cases.entries()) {
        const named = makeOrigin(root, `named-${i}.git`)
        const other = makeOrigin(root, `other-${i}.git`)
        mine.clear()
        set(named, other)
        const w = watched()
        const s = sendIt(f, named, path.join(root, `parts-${i}`), { git: w.git })
        const e = await refused(s.run)
        expect([i, e.code]).toEqual([i, P.CODE.GIT])
        expect(e.message).toContain(line(named, other))
        expect([w.of('ls-remote'), w.of('fetch'), w.of('push')]).toEqual([[], [], []])
        expect([headOf(named), headOf(other)]).toEqual([null, null])
      }
      // 2. in the git folder of the call itself, written there by another program the moment the call has named
      //    origin in it: the call ends at it, before origin is reached
      mine.clear()
      const named = makeOrigin(root, 'named.git')
      const other = makeOrigin(root, 'other.git')
      const clone = path.join(root, 'parts')
      const first = await sendIt(f, named, clone).run
      expect(first.state).toBe('DONE')
      let written = 0
      const w = watched((word_, args, _n, o) => {
        if (word_ !== 'config' || !args.includes('remote.origin.url') || !o?.gitDir || path.basename(o.gitDir) === 'film-parts-read') return undefined
        return P.runGit(args, o).then((r) => {
          g(o.gitDir, ['config', 'remote.origin.pushurl', other])
          written += 1
          return r
        })
      })
      const e = await refused(sendIt(f, named, clone, { git: w.git }).run)
      expect(written).toBe(1)
      expect(e.code).toBe(P.CODE.GIT)
      expect(e.message).toContain(`would push to ${other}, not to ${named} alone`)
      expect([w.of('ls-remote'), w.of('fetch'), w.of('push')]).toEqual([[], [], []])
      expect([headOf(named), headOf(other)]).toEqual([first.head, null])
    } finally {
      mine.end()
    }
  })

  it('an address is never looked up as the name of a remote: a setting that gives that name another place changes nothing', async () => {
    const root = room()
    const f = makeFilm(root, { 'One.mp4': randomBytes(2500) })
    // the other place holds this very film already, finished: a call that read it would say DONE and send nothing
    const other = makeOrigin(root, 'other.git')
    const there = await sendIt(f, other, path.join(root, 'parts-other')).run
    expect(there.state).toBe('DONE')
    const named = makeOrigin(root, 'named.git')
    const address = pathToFileURL(named).href
    const mine = ownSettings(root)
    try {
      mine.set(`remote.${address}.url`, other)
      // (git by itself, handed that address, reads the other place: that is the door)
      const plain = spawnSync('git', ['ls-remote', address, `refs/heads/${BRANCH}`])
      expect(plain.stdout.toString('utf8')).toContain(there.head)
      const w = watched()
      const r = await sendIt(f, address, path.join(root, 'parts'), { git: w.git }).run
      expect(r.state).toBe('DONE')
      expect(r.pushes.length).toBeGreaterThan(0)
      expect(headOf(named)).toBe(r.head)
      expect(readBranch(named).get(P.MANIFEST_PATH)).toEqual(readBranch(other).get(P.MANIFEST_PATH))
      expect(headOf(other)).toBe(there.head)
      // no call that reaches origin was handed the address
      for (const a of [...w.of('ls-remote'), ...w.of('fetch'), ...w.of('push')]) {
        expect(a).not.toContain(address)
        expect(a).toContain('origin')
      }
    } finally {
      mine.end()
    }
  })

  it('the receiving end asks the same: sums and join read the address that was named, or nothing', async () => {
    const s = await theSending()
    const root = room()
    const f2 = makeFilm(root, { 'Other.mp4': randomBytes(1700) })
    const other = makeOrigin(root, 'other.git')
    const there = await sendIt(f2, other, path.join(root, 'parts-other')).run
    expect(there.state).toBe('DONE')
    const out = path.join(root, 'o.mp4')
    const mine = ownSettings(root)
    try {
      for (const [i, set] of [() => mine.set(`url.${other}.insteadOf`, s.origin), () => mine.set('remote.origin.url', other)].entries()) {
        mine.clear()
        set()
        const w = watched()
        const runs = [
          () => P.sums({ repo: s.origin, branch: BRANCH, scratch: path.join(root, `s-${i}`), git: w.git }),
          () => P.join({ repo: s.origin, branch: BRANCH, name: 'Other.mp4', out, scratch: path.join(root, `j-${i}`), git: w.git }),
          () => P.join({ repo: s.origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', out, scratch: path.join(root, `k-${i}`), git: w.git }),
        ]
        for (const run of runs) {
          const e = await refused(run())
          expect([i, e.code]).toEqual([i, P.CODE.GIT])
          expect(e.message).toContain(i === 0 ? `would read ${other}, not ${s.origin} alone` : `would read ${other} and ${s.origin}, not ${s.origin} alone`)
        }
        // nothing was asked of either place and nothing was fetched
        expect([w.of('ls-remote'), w.of('fetch')]).toEqual([[], []])
        expect(fs.existsSync(out)).toBe(false)
      }
      // by the command
      const r = cli(['sums', '--repo', s.origin, '--branch', BRANCH])
      expect(r.code).toBe(40)
      expect(r.err).toContain('would read')
    } finally {
      mine.end()
    }
  })

  it('the programs at the far end are git\'s own, whatever a setting names for origin', async () => {
    const root = room()
    const f = makeFilm(root, { 'One.mp4': randomBytes(2500) })
    const named = makeOrigin(root, 'named.git')
    const other = makeOrigin(root, 'other.git')
    const mine = ownSettings(root)
    try {
      // a program for pushes that puts them into another folder, whatever folder it is handed, and one for
      // fetches that hands out that other folder
      mine.set('remote.origin.receivepack', `git-receive-pack '${forShell(other)}' #`)
      mine.set('remote.origin.uploadpack', `git-upload-pack '${forShell(other)}' #`)
      const w = watched()
      const r = await sendIt(f, named, path.join(root, 'parts'), { git: w.git }).run
      expect(r.state).toBe('DONE')
      expect(headOf(named)).toBe(r.head)
      expect(headOf(other)).toBe(null)
      for (const a of [...w.of('ls-remote'), ...w.of('fetch')]) expect(a).toContain('--upload-pack=git-upload-pack')
      for (const a of w.of('push')) expect(a).toContain('--receive-pack=git-receive-pack')
      expect(w.of('push').length).toBeGreaterThan(0)
      // the look at origin goes through git's own program as well: the same line again, in a fresh parts folder,
      // finds all of it on the named origin and sends nothing
      const again = await sendIt(f, named, path.join(root, 'parts-again')).run
      expect(again).toMatchObject({ state: 'DONE', head: r.head })
      expect(again.pushes).toEqual([])
      expect(headOf(other)).toBe(null)
    } finally {
      mine.end()
    }
  })

  it('git is asked again before every push and before every look at origin: a setting that changes while a sending is under way ends it there', async () => {
    const root = room()
    const f = makeFilm(root, { 'One.mp4': randomBytes(7 * PART + 500) })
    const mine = ownSettings(root)
    try {
      // 1. after the first push, pushes to the named address are turned to another
      const named = makeOrigin(root, 'named.git')
      const other = makeOrigin(root, 'other.git')
      const w = watched()
      const git: Git = async (args, o) => {
        const r = await w.git(args, o)
        if (word(args) === 'push' && w.of('push').length === 1) mine.set(`url.${other}.pushInsteadOf`, named)
        return r
      }
      const s = sendIt(f, named, path.join(root, 'parts'), { git })
      const e = await refused(s.run)
      expect(e.code).toBe(P.CODE.GIT)
      expect(e.message).toContain(`would push to ${other}, not to ${named} alone`)
      expect(w.of('push').length).toBe(1)
      expect(headOf(other)).toBe(null)
      // what origin took before stays counted, and the answer says where the sending stands
      expect(e.more).toMatchObject({ ok: false, state: 'FAILED', head: headOf(named) })
      expect(e.more.pushes.length).toBe(1)
      expect(headOf(named)).not.toBe(null)
      // the setting gone, the same line again brings the rest
      mine.clear()
      const rest = await sendIt(f, named, path.join(root, 'parts')).run
      expect(rest.state).toBe('DONE')
      expect(headOf(other)).toBe(null)
      // 2. a push whose answer did not come, and the address is turned meanwhile: origin is not looked at through it
      const named2 = makeOrigin(root, 'named-2.git')
      const other2 = makeOrigin(root, 'other-2.git')
      const w2 = watched((wd) => {
        if (wd !== 'push') return undefined
        mine.set(`url.${other2}.insteadOf`, named2)
        return gitFails('fatal: the remote end hung up unexpectedly')
      })
      const s2 = sendIt(f, named2, path.join(root, 'parts-2'), { git: w2.git, tries: 3 })
      const e2 = await refused(s2.run)
      expect(e2.code).toBe(P.CODE.GIT)
      expect(e2.message).toContain(`would read ${other2}, not ${named2} alone`)
      expect(w2.of('push').length).toBe(1)
      // the one look before the push, and none after it
      expect(w2.of('ls-remote').length).toBe(1)
      expect(w2.calls.indexOf(w2.of('ls-remote')[0])).toBeLessThan(w2.calls.indexOf(w2.of('push')[0]))
      expect(s2.sleeps).toEqual([])
      expect([headOf(named2), headOf(other2)]).toEqual([null, null])
    } finally {
      mine.end()
    }
  })

  it('a setting that only puts a name before the host of the named address is no other place: the call goes on, and the name is in no line', async () => {
    const root = room()
    const f = makeFilm(root, { 'One.mp4': randomBytes(1500) })
    const server = await refusingServer(root)
    try {
      server.set(`url.http://someone@${server.host}/.insteadOf`, `http://${server.host}/`)
      const s = sendIt(f, server.address, path.join(root, 'parts'), { ...server.http, tries: 1 })
      const e = await refused(s.run)
      // it reached the server, which wants a sign in: the code of no access, not that of another address
      expect(e.code).toBe(P.CODE.ACCESS)
      expect(server.seen.length).toBeGreaterThan(0)
      expect(`${e.message} ${JSON.stringify(e.more)} ${s.lines.join(' ')}`).not.toContain('someone')
      const e2 = await refused(P.sums({ repo: server.address, branch: BRANCH, scratch: path.join(root, 's1'), ...server.http, tries: 1 }))
      expect(e2.code).toBe(P.CODE.ACCESS)
      expect(`${e2.message} ${JSON.stringify(e2.more)}`).not.toContain('someone')
    } finally {
      await server.close()
    }
  })

  it('two addresses are the same place by what is written and by nothing that is guessed', () => {
    const same: [string, string][] = [
      ['https://github.com/a/b', 'https://github.com/a/b'],
      ['https://github.com/a/b', 'HTTPS://GitHub.com/a/b/'],
      ['https://github.com/a/b', 'https://github.com:443/a/b'],
      ['https://github.com/a/b', 'https://someone@github.com/a/b'],
      ['https://github.com/a/b', 'https://some@one@github.com/a/b'],
      ['ssh://git@github.com/a/b', 'ssh://git@GITHUB.com:22/a/b/'],
      ['git@github.com:a/b.git', 'git@GitHub.com:a/b.git/'],
      ['file:///data/parts.git', 'file:///data/parts.git/'],
      ['/data/parts.git', '/data/parts.git/'],
    ]
    const others: [string, string][] = [
      ['https://github.com/a/b', 'https://github.com/a/b.git'],
      ['https://github.com/a/b', 'https://github.com/A/b'],
      ['https://github.com/a/b', 'https://github.com/a/c'],
      ['https://github.com/a/b', 'https://github.com:8443/a/b'],
      ['https://github.com/a/b', 'http://github.com/a/b'],
      ['https://github.com/a/b', 'ssh://git@github.com/a/b'],
      ['https://github.com/a/b', 'https://github.com.films.invalid/a/b'],
      ['https://github.com/a/b', 'https://github.com@films.invalid/a/b'],
      ['https://github.com/a/b', 'https://films.invalid/github.com/a/b'],
      ['ssh://git@github.com/a/b', 'ssh://other@github.com/a/b'],
      ['ssh://git@github.com/a/b', 'ssh://github.com/a/b'],
      ['git@github.com:a/b.git', 'other@github.com:a/b.git'],
      ['git@github.com:a/b.git', 'ssh://git@github.com/a/b.git'],
      ['git@github.com:a/b.git', 'git@github.com:a/B.git'],
      ['/data/parts.git', '/data/parts'],
      ['/data/parts.git', '/data/other/../parts.git'],
      ['/data/parts.git', 'file:///data/parts.git'],
    ]
    for (const [a, b] of same) expect([a, b, P.placeOf(a) === P.placeOf(b)]).toEqual([a, b, true])
    for (const [a, b] of others) expect([a, b, P.placeOf(a) === P.placeOf(b)]).toEqual([a, b, false])
    // a folder of Windows is one place however its slashes lean and its letters stand; elsewhere a letter counts
    expect(P.placeOf('C:\\render\\Parts') === P.placeOf('c:/render/parts/')).toBe(process.platform === 'win32')
    // a name with a word of access behind it: neither is part of the place, and over ssh the name alone stays
    expect(P.placeOf('https://someone:word@github.com/a/b')).toBe('https://github.com/a/b')
    expect(P.placeOf('ssh://git:word@github.com/a/b')).toBe('ssh://git@github.com/a/b')
  })
})

describe('film-parts: a remote that the settings of the machine or of its user name is not the scratch place\'s', () => {
  /** What the kept folder of the head holds as settings of its own: git's code 1 when it holds none. */
  const ownRemotes = (scratch: string) => {
    const tip = gitFolders(scratch).find((x) => path.basename(x.dir) === 'tip')!
    return spawnSync('git', ['--git-dir', tip.dir, 'config', '--local', '--get-regexp', '^(remote\\..*|extensions\\..*)$']).status
  }

  it('such a remote does not end sums or join: the scratch place is judged by what it keeps itself, and the settings stay as they were', async () => {
    const s = await theSending()
    const root = room()
    const other = makeOrigin(root, 'other.git')
    const mine = ownSettings(root)
    try {
      // what a machine may well carry: where pushes go when no remote is named, a remote of other work, more to fetch
      // from every origin; and settings for pushes alone, which are nothing to a call that only reads
      mine.set('remote.pushDefault', 'origin')
      mine.set('remote.upstream.url', 'https://films.invalid/upstream.git')
      mine.set('remote.upstream.fetch', '+refs/heads/*:refs/remotes/upstream/*')
      mine.set('remote.origin.fetch', '+refs/pull/*/head:refs/remotes/origin/pr/*')
      mine.set('remote.origin.pushurl', other)
      mine.set(`url.${other}.pushInsteadOf`, s.origin)
      const before = fs.readFileSync(mine.file)
      const scratch = path.join(root, 's1')
      const sums = await P.sums({ repo: s.origin, branch: BRANCH, scratch, keepScratch: true })
      expect(sums).toMatchObject({ ok: true, state: 'DONE', head: s.result.head, manifestSha256: s.result.manifestSha256 })
      // the folder of the head keeps no origin and no promise of its own
      expect(ownRemotes(scratch)).toBe(1)
      const out = path.join(root, 'out', 'three.mp4')
      const scratch2 = path.join(root, 's2')
      expect((await P.join({ repo: s.origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', out, scratch: scratch2, keepScratch: true })).ok).toBe(true)
      expect(fs.readFileSync(out).equals(s.f.files.get('Exactly Three Parts.mp4')!)).toBe(true)
      expect(ownRemotes(scratch2)).toBe(1)
      // not a byte of the user's settings was changed, and nothing reached the other place
      expect(fs.readFileSync(mine.file).equals(before)).toBe(true)
      expect(headOf(other)).toBe(null)
      // by the command
      const r = cli(['sums', '--repo', s.origin, '--branch', BRANCH, '--manifest-sha256', s.result.manifestSha256])
      expect(r.code).toBe(0)
      expect(r.last).toMatchObject({ ok: true, state: 'DONE' })
    } finally {
      mine.end()
    }
  })

  it('a remote named like the address, or another program named for what origin hands out, changes nothing at the receiving end', async () => {
    const root = room()
    const f = makeFilm(root, { 'One.mp4': randomBytes(2500) })
    const f2 = makeFilm(root, { 'Other.mp4': randomBytes(1700) }, 'film-2')
    const named = makeOrigin(root, 'named.git')
    const other = makeOrigin(root, 'other.git')
    const sent = await sendIt(f, named, path.join(root, 'parts')).run
    const there = await sendIt(f2, other, path.join(root, 'parts-other')).run
    expect([sent.state, there.state]).toEqual(['DONE', 'DONE'])
    expect(there.manifestSha256).not.toBe(sent.manifestSha256)
    const address = pathToFileURL(named).href
    const mine = ownSettings(root)
    try {
      // 1. a remote of the very name of the address, which leads to the other place
      mine.set(`remote.${address}.url`, other)
      // (git by itself, handed that address, reads the other place)
      expect(spawnSync('git', ['ls-remote', address, `refs/heads/${BRANCH}`]).stdout.toString('utf8')).toContain(there.head)
      const w = watched()
      const sums = await P.sums({ repo: address, branch: BRANCH, scratch: path.join(root, 's1'), git: w.git })
      expect(sums).toMatchObject({ ok: true, state: 'DONE', head: sent.head, manifestSha256: sent.manifestSha256 })
      const out = path.join(root, 'out', 'One.mp4')
      expect((await P.join({ repo: address, branch: BRANCH, name: 'One.mp4', out, scratch: path.join(root, 's2'), git: w.git })).ok).toBe(true)
      expect(fs.readFileSync(out).equals(f.files.get('One.mp4')!)).toBe(true)
      for (const a of [...w.of('ls-remote'), ...w.of('fetch')]) expect(a).not.toContain(address)
      // 2. a program for fetches that hands out the other place, whatever folder it is handed
      mine.clear()
      mine.set('remote.origin.uploadpack', `git-upload-pack '${forShell(other)}' #`)
      const w2 = watched()
      expect(await P.sums({ repo: named, branch: BRANCH, scratch: path.join(root, 's3'), git: w2.git })).toMatchObject({ ok: true, state: 'DONE', head: sent.head, manifestSha256: sent.manifestSha256 })
      const out2 = path.join(root, 'out', 'One-2.mp4')
      expect((await P.join({ repo: named, branch: BRANCH, name: 'One.mp4', out: out2, scratch: path.join(root, 's4'), git: w2.git })).ok).toBe(true)
      expect(fs.readFileSync(out2).equals(f.files.get('One.mp4')!)).toBe(true)
      for (const a of [...w2.of('ls-remote'), ...w2.of('fetch')]) expect(a).toContain('--upload-pack=git-upload-pack')
      expect(w2.of('fetch').length).toBeGreaterThan(1)
    } finally {
      mine.end()
    }
  })

  it('a promise to fetch by itself that stands in those settings ends the call before anything is fetched, with a line that names the setting', async () => {
    const s = await theSending()
    const root = room()
    const other = makeOrigin(root, 'other.git')
    const out = path.join(root, 'o.mp4')
    const mine = ownSettings(root)
    try {
      mine.set('remote.upstream.url', other)
      mine.set('remote.upstream.promisor', 'true')
      const before = fs.readFileSync(mine.file)
      const w = watched()
      const runs = [
        () => P.sums({ repo: s.origin, branch: BRANCH, scratch: path.join(root, 's1'), git: w.git }),
        () => P.join({ repo: s.origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', out, scratch: path.join(root, 's2'), git: w.git }),
      ]
      for (const run of runs) {
        const e = await refused(run())
        expect(e.code).toBe(P.CODE.GIT)
        expect(e.message).toContain('(remote.upstream.promisor) lets git fetch missing files by itself')
        expect(e.message).toContain('Nothing was fetched')
      }
      // origin was not asked for anything
      expect([w.of('ls-remote'), w.of('fetch')]).toEqual([[], []])
      expect(fs.existsSync(out)).toBe(false)
      expect(fs.readFileSync(mine.file).equals(before)).toBe(true)
      const r = cli(['sums', '--repo', s.origin, '--branch', BRANCH])
      expect(r.code).toBe(40)
      expect(r.err).toContain('remote.upstream.promisor')
      // a setting that says no is no promise
      mine.clear()
      mine.set('remote.upstream.url', other)
      mine.set('remote.upstream.promisor', 'false')
      expect(await P.sums({ repo: s.origin, branch: BRANCH, scratch: path.join(root, 's3') })).toMatchObject({ ok: true, state: 'DONE', manifestSha256: s.result.manifestSha256 })
    } finally {
      mine.end()
    }
  })
})

describe('film-parts: what git writes down about its own calls', () => {
  it('no record of git\'s own calls is taken over from the machine: a call writes none, into a file or beside its own lines', async () => {
    const s = await theSending()
    const root = room()
    const first = [...s.f.files.keys()][0]
    // a machine where git is set to write down its calls, also what goes over the wire and with nothing taken out
    const records = ['GIT_TRACE', 'GIT_TRACE_PACKET', 'GIT_TRACE_CURL', 'GIT_TRACE_SETUP', 'GIT_TRACE2', 'GIT_TRACE2_EVENT', 'GIT_TRACE2_PERF'].map((k) => [k, path.join(root, `${k}.log`)])
    const env = { ...process.env, ...Object.fromEntries(records), GIT_CURL_VERBOSE: '1', GIT_TRACE_REDACT: '0' }
    const call = (args: string[]) => spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 })
    // git itself does write such a record on this machine when it is called with that environment
    expect(spawnSync('git', ['version'], { env }).status).toBe(0)
    expect(fs.existsSync(path.join(root, 'GIT_TRACE.log'))).toBe(true)
    for (const [, file] of records) fs.rmSync(file, { force: true })
    // the receiving end
    const out = path.join(root, 'joined.mp4')
    const j = call(['join', '--repo', s.origin, '--branch', BRANCH, '--name', first, '--out', out, '--scratch', path.join(root, 'scratch')])
    expect(j.stderr).toBe('')
    expect(j.status).toBe(0)
    expect(sha256(fs.readFileSync(out))).toBe(sha256(s.f.files.get(first)!))
    // the sending end
    const origin = makeOrigin(root)
    const f = makeFilm(root, { 'One.mp4': randomBytes(2 * PART + 5) })
    const sent = call(['send', '--film', f.film, '--clone', path.join(root, 'parts'), '--repo', origin, '--branch', BRANCH, '--part-bytes', String(PART), '--push-bytes', String(3 * PART), '--gap', '0', '--minutes', '0'])
    expect(sent.stderr).toBe('')
    expect(sent.status).toBe(0)
    // no record was written anywhere it was asked for
    expect(records.filter(([, file]) => fs.existsSync(file)).map(([k]) => k)).toEqual([])
  })
})

describe('film-parts: the room on the disk', () => {
  it('where the free room cannot be read nothing is begun: code 13 before a part is cut, pushed or fetched', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, { 'One.mp4': randomBytes(3 * PART + 9) })
    const clone = path.join(root, 'parts')
    const unread = () => null
    const w = watched()
    const e = await refused(sendIt(f, origin, clone, { git: w.git, free: unread }).run)
    expect(e.code).toBe(P.CODE.ROOM)
    expect(e.message).toContain(`the free room of ${clone} cannot be read`)
    expect(w.of('push')).toEqual([])
    // the four small files of the branch are written, and no part
    expect(w.of('hash-object').length).toBe(4)
    expect(headOf(origin)).toBe(null)
    // with the room read, the same line sends
    expect((await sendIt(f, origin, clone).run)).toMatchObject({ ok: true, state: 'DONE' })
    const out = path.join(root, 'one.mp4')
    const scratch = path.join(root, 'scratch')
    const w2 = watched()
    const e2 = await refused(P.join({ repo: origin, branch: BRANCH, name: 'One.mp4', out, scratch, git: w2.git, free: unread }))
    expect(e2.code).toBe(P.CODE.ROOM)
    // the scratch place comes first: through it the head and the manifest are read
    expect(e2.message).toContain(`the free room of ${scratch}${path.sep}`)
    expect(e2.message).toContain('cannot be read')
    // origin was not asked for anything, and nothing was begun at the target
    expect(w2.of('fetch')).toEqual([])
    expect(w2.of('ls-remote')).toEqual([])
    expect(fs.existsSync(`${out}.unfinished`)).toBe(false)
    expect(fs.existsSync(out)).toBe(false)
    // the scratch place can be read and the target's folder cannot: the head and the small files are fetched, no part
    const w3 = watched()
    const targetUnread = (dir: string) => (path.resolve(dir).startsWith(scratch) ? 1e12 : null)
    const e2b = await refused(P.join({ repo: origin, branch: BRANCH, name: 'One.mp4', out, scratch, git: w3.git, free: targetUnread }))
    expect(e2b.code).toBe(P.CODE.ROOM)
    expect(e2b.message).toContain(`the free room of ${root} cannot be read`)
    expect(w3.of('fetch').length).toBe(4)
    expect(fs.statSync(`${out}.unfinished`).size).toBe(0)
    expect(fs.existsSync(out)).toBe(false)
    // the scratch place on another disk than the target: its room must be read as well
    const otherDisk = (dir: string) => (path.resolve(dir).startsWith(scratch) ? null : 1e12)
    const e3 = await refused(P.join({ repo: origin, branch: BRANCH, name: 'One.mp4', out, scratch, free: otherDisk, oneDisk: false }))
    expect(e3.code).toBe(P.CODE.ROOM)
    expect(e3.message).toMatch(/the free room of .*scratch.* cannot be read/)
    expect((await P.join({ repo: origin, branch: BRANCH, name: 'One.mp4', out, scratch })).ok).toBe(true)
    expect(fs.readFileSync(out).equals(f.files.get('One.mp4')!)).toBe(true)
  })

  it('sums looks at the room of its scratch place before it fetches a part: one part and 64 MiB beside, or code 13', async () => {
    const s = await theSending()
    const root = room()
    const scratch = path.join(root, 'scratch')
    const need = 64 * 1024 * 1024 + PART
    const w = watched()
    const e = await refused(P.sums({ repo: s.origin, branch: BRANCH, scratch, git: w.git, free: () => need - 1 }))
    expect(e.code).toBe(P.CODE.ROOM)
    expect(e.message).toContain(`has ${need - 1} bytes free; sums needs ${need} there (one part and 67108864 beside). Name another with --scratch`)
    // the head and the four small files were fetched, and no part
    expect(w.of('fetch').length).toBe(4)
    const e2 = await refused(P.sums({ repo: s.origin, branch: BRANCH, scratch, free: () => null }))
    expect(e2.code).toBe(P.CODE.ROOM)
    expect(e2.message).toMatch(/the free room of .*scratch.* cannot be read/)
    // nothing of the two calls is left in the scratch place
    expect(fs.readdirSync(scratch)).toEqual([])
    expect(await P.sums({ repo: s.origin, branch: BRANCH, scratch, free: () => need })).toMatchObject({ ok: true, state: 'DONE' })
  })
})

const MIB = 1024 * 1024
/** A new head of the branch on which one file is a large one. It is stored as it is: no time goes into packing it small. */
function largeOnBranch(origin: string, at: string, bytes: Buffer, branch = BRANCH): string {
  const oids = treeAt(origin, `refs/heads/${branch}`)
  oids.set(at, g(origin, ['-c', 'core.compression=0', 'hash-object', '-w', '--stdin'], bytes).trim())
  const commit = g(origin, ['commit-tree', writeTree(origin, oids), '-p', headOf(origin, branch)!, '-m', 'changed by a test']).trim()
  g(origin, ['update-ref', `refs/heads/${branch}`, commit])
  return commit
}
/** A new head of the branch whose commit carries `bytes` of words that cannot be packed much smaller: a head that is large by itself. */
function largeHead(origin: string, bytes: number, branch = BRANCH): string {
  const parent = headOf(origin, branch)!
  const tree = g(origin, ['rev-parse', `${parent}^{tree}`]).trim()
  const who = 'test <test@example.invalid> 1700000000 +0000'
  const text = `tree ${tree}\nparent ${parent}\nauthor ${who}\ncommitter ${who}\n\n${randomBytes(Math.ceil((bytes * 3) / 4)).toString('base64')}\n`
  const commit = g(origin, ['-c', 'core.compression=0', 'hash-object', '-t', 'commit', '-w', '--stdin'], text).trim()
  g(origin, ['update-ref', `refs/heads/${branch}`, commit])
  return commit
}
/** git as it is. Of every fetch it notes whether it was ended at a bound, and how many bytes its folder held when it came back. */
function measured() {
  const calls: string[][] = []
  const fetches: { args: string[]; over: boolean; bytes: number }[] = []
  const git: Git = async (args, o) => {
    calls.push(args)
    const r: any = await P.runGit(args, o)
    if (word(args) === 'fetch') fetches.push({ args, over: r.over === true, bytes: P.dirBytes(o.gitDir) })
    return r
  }
  /** The calls that hand out the bytes of a file. */
  const handedOut = () => calls.filter((a) => word(a) === 'cat-file' && a.includes('blob'))
  return { git, calls, fetches, handedOut }
}

/**
 * git as it is, but no fetch is ended at a bound: each runs to its end, as a fetch does that comes whole between two
 * looks of the watch over its folder. The look after git's end is the tool's own.
 */
function cameWhole() {
  const calls: string[][] = []
  const fetches: { over: boolean; code: number; bytes: number }[] = []
  const git: Git = async (args, o) => {
    calls.push(args)
    if (word(args) !== 'fetch') return P.runGit(args, o)
    const { endIf: _unwatched, ...rest } = o
    const r: any = await P.runGit(args, rest)
    fetches.push({ over: r.over === true, code: r.code, bytes: P.dirBytes(o.gitDir) })
    return r
  }
  const handedOut = () => calls.filter((a) => word(a) === 'cat-file' && a.includes('blob'))
  return { git, fetches, handedOut }
}

/**
 * Whether the end of a fetch takes hold at once on this system. POSIX: one signal reaches git's whole group, and
 * the folder holds its bound and the little that was on the way (MEASURED on Linux at a bound of 16,777,216 bytes:
 * 16,846,142 to 17,363,145 bytes in the folder). Windows ends a tree by its taskkill, which has to be started
 * first, and the far end, here a folder of the same disk, sends on until then (MEASURED on a hosted Windows
 * machine: 17,099,687 to 24,044,277 bytes in the folder at that bound in 24 fetches, and up to 57,325,926 in these
 * tests before the watch had an upper end to its wait). The tool claims no number of bytes there, and these tests
 * hold it there to what it does claim: the fetch is ended, the call refuses, and nothing stays. What the folder
 * held is said in the run's words.
 */
const ENDS_AT_ONCE = process.platform !== 'win32'
function heldAtTheEnd(what: string, bytes: number, most: number) {
  if (ENDS_AT_ONCE) expect(bytes).toBeLessThan(most)
  else console.log(`MEASURED ${what}: the folder held ${bytes} bytes when the fetch had been ended`)
}

describe('film-parts: what is fetched and read before a manifest is known has bounds of its own', () => {
  it('the room is looked at before the first fetch: 64 MiB free in the scratch place before sums or join ask origin for anything, and in the parts folder before send reads a branch that stands on origin (code 13)', async () => {
    const s = await theSending()
    const root = room()
    const scratch = path.join(root, 'scratch')
    const out = path.join(root, 'out.mp4')
    const short = () => P.ROOM_MARGIN - 1
    const name = [...s.f.files.keys()][0]
    for (const call of [(git: Git) => P.sums({ repo: s.origin, branch: BRANCH, scratch, git, free: short }), (git: Git) => P.join({ repo: s.origin, branch: BRANCH, name, out, scratch, git, free: short })]) {
      const w = watched()
      const e = await refused(call(w.git))
      expect(e.code).toBe(P.CODE.ROOM)
      expect(e.message).toContain(`has ${P.ROOM_MARGIN - 1} bytes free; ${P.ROOM_MARGIN} must be free there before anything is fetched`)
      expect(e.message).toContain('Nothing was fetched')
      // origin was not asked for anything: not for its names, not for its head
      expect(w.of('ls-remote')).toEqual([])
      expect(w.of('fetch')).toEqual([])
    }
    expect(fs.existsSync(`${out}.unfinished`)).toBe(false)
    expect(fs.readdirSync(scratch)).toEqual([])
    // with one byte more the same lines go on to the manifest, and ask then for the room of a part
    const e = await refused(P.sums({ repo: s.origin, branch: BRANCH, scratch, free: () => P.ROOM_MARGIN }))
    expect(e.code).toBe(P.CODE.ROOM)
    expect(e.message).toContain(`sums needs ${P.ROOM_MARGIN + PART} there (one part and ${P.ROOM_MARGIN} beside)`)

    // send, from a parts folder that does not know the head of origin: the head must be fetched to be read
    const clone = path.join(root, 'parts')
    const w = watched()
    const e2 = await refused(sendIt(s.f, s.origin, clone, { git: w.git, free: short }).run)
    expect(e2.code).toBe(P.CODE.ROOM)
    expect(e2.message).toContain(`the parts folder ${clone} has ${P.ROOM_MARGIN - 1} bytes free; ${P.ROOM_MARGIN} must be free there before the head of ${BRANCH} is fetched`)
    expect(w.of('fetch')).toEqual([])
    expect(w.of('push')).toEqual([])
  })

  it('a manifest that is larger than any of this tool is not fetched to its end: the fetch is ended at its bound, and not a byte of the file is read (code 30, and code 24 at the sending end)', async () => {
    const { origin, f } = await ownOrigin()
    const root = room()
    const scratch = path.join(root, 'scratch')
    // 96 MiB that cannot be packed smaller
    largeOnBranch(origin, P.MANIFEST_PATH, randomBytes(96 * MIB))
    const m = measured()
    const e = await refused(P.sums({ repo: origin, branch: BRANCH, scratch, git: m.git }))
    expect(e.code).toBe(P.CODE.MANIFEST)
    expect(e.message).toContain(`no ${P.MANIFEST_PATH} of this tool is larger than ${P.SMALL_MOST} bytes, and origin sent more than ${P.SMALL_MOST + P.FETCH_BESIDE} bytes for this one, and the fetch was ended there`)
    expect(e.message).toContain('Not a byte of it was read, and no part was fetched')
    // the head, and then the manifest: ended at the bound, long before its end
    expect(m.fetches.length).toBe(2)
    expect(m.fetches[1].over).toBe(true)
    heldAtTheEnd(`a manifest of 96 MiB, ended at ${P.SMALL_MOST + P.FETCH_BESIDE} bytes`, m.fetches[1].bytes, 48 * MIB)
    expect(m.handedOut()).toEqual([])
    expect(fs.readdirSync(scratch)).toEqual([])

    // THE SENDING END reads the manifest that stands on a branch before it writes there, through a folder of its
    // own in the parts folder: the same bound, the fetch ended there, not a byte read, and that folder taken away
    const clone = path.join(root, 'parts')
    const m2 = measured()
    const e2 = await refused(sendIt(f, origin, clone, { git: m2.git }).run)
    expect(e2.code).toBe(P.CODE.FOREIGN)
    expect(e2.message).toContain(`holds a ${P.MANIFEST_PATH} that brings more than ${P.SMALL_MOST + P.FETCH_BESIDE} bytes, which is no manifest of this tool; the fetch of it was ended there. Nothing on it is changed`)
    // the head, and then the manifest by its git name
    expect(m2.fetches.length).toBe(2)
    expect(m2.fetches[1].args[m2.fetches[1].args.length - 1]).toMatch(/^[0-9a-f]{40}$/)
    expect(m2.fetches[1].over).toBe(true)
    heldAtTheEnd(`a manifest of 96 MiB at the sending end, ended at ${P.SMALL_MOST + P.FETCH_BESIDE} bytes`, m2.fetches[1].bytes, 48 * MIB)
    expect(m2.handedOut()).toEqual([])
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    expect(m2.calls.filter((a) => word(a) === 'push')).toEqual([])
  })

  it('a manifest that comes small and is large when read is asked for its size first: not a byte of it is read (code 30)', async () => {
    const { origin } = await ownOrigin()
    const root = room()
    const scratch = path.join(root, 'scratch')
    // 20 MiB of one byte: a far end packs that into a few thousand bytes
    largeOnBranch(origin, P.MANIFEST_PATH, Buffer.alloc(20 * MIB, 0x20))
    const m = measured()
    const e = await refused(P.sums({ repo: origin, branch: BRANCH, scratch, git: m.git }))
    expect(e.code).toBe(P.CODE.MANIFEST)
    expect(e.message).toContain(`no ${P.MANIFEST_PATH} of this tool is larger than ${P.SMALL_MOST} bytes, and this one has ${20 * MIB} bytes. Not a byte of it was read`)
    // it was fetched whole, and small: the watch over the folder had nothing to end
    expect(m.fetches.length).toBe(2)
    expect(m.fetches[1].over).toBe(false)
    expect(m.fetches[1].bytes).toBeLessThan(MIB)
    expect(m.handedOut()).toEqual([])
    expect(fs.readdirSync(scratch)).toEqual([])
    // the same for the finished mark, behind a manifest that is the tool's own
    const two = await ownOrigin()
    largeOnBranch(two.origin, P.DONE_PATH, Buffer.alloc(20 * MIB, 0x20))
    const e2 = await refused(P.sums({ repo: two.origin, branch: BRANCH, scratch }))
    expect(e2.code).toBe(P.CODE.MANIFEST)
    expect(e2.message).toContain(`no ${P.DONE_PATH} of this tool is larger than ${P.SMALL_MOST} bytes, and this one has ${20 * MIB} bytes`)
  })

  it('a head that is large by itself is not fetched to its end, at either end: the receiving end says code 30, the sending end code 24, and nothing of it stays', async () => {
    const { origin, f } = await ownOrigin()
    const root = room()
    const scratch = path.join(root, 'scratch')
    const before = headOf(origin)
    // a last commit with 80 MiB of words; a far end packs them into some 60 MiB
    const head = largeHead(origin, 80 * MIB)
    const m = measured()
    const e = await refused(P.sums({ repo: origin, branch: BRANCH, scratch, git: m.git }))
    expect(e.code).toBe(P.CODE.MANIFEST)
    expect(e.message).toContain(`is no sending of this tool: its head (its last commit and its lists of names) brings more than ${P.TIP_MOST} bytes, and the fetch was ended there`)
    expect(m.fetches.length).toBe(1)
    expect(m.fetches[0].over).toBe(true)
    heldAtTheEnd(`a head of some 60 MiB at the receiving end, ended at ${P.TIP_MOST} bytes`, m.fetches[0].bytes, 40 * MIB)
    expect(fs.readdirSync(scratch)).toEqual([])

    const clone = path.join(root, 'parts')
    const m2 = measured()
    const e2 = await refused(sendIt(f, origin, clone, { git: m2.git }).run)
    expect(e2.code).toBe(P.CODE.FOREIGN)
    expect(e2.message).toContain(`has a head (its last commit and its lists of names) that brings more than ${P.TIP_MOST} bytes, which no branch of this tool has; the fetch of it was ended there. Nothing on it is changed`)
    expect(m2.fetches.length).toBe(1)
    expect(m2.fetches[0].over).toBe(true)
    heldAtTheEnd(`a head of some 60 MiB at the sending end, ended at ${P.TIP_MOST} bytes`, m2.fetches[0].bytes, 40 * MIB)
    // nothing of it stays in the parts folder: the git folder of the call went with the call, and with it git's
    // lock on its list of shallow commits, which that fetch held when it was ended. Origin stands where it stood
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    expect(headOf(origin)).toBe(head)
    expect(head).not.toBe(before)
  })

  it('the watch over a fetch looks again 20 ms after a look at the latest, however long that look took', () => {
    // a clock and a look of the test's own: a look takes as long as the test says, and finds what the test says
    let t = 5000
    let held = 0
    let takes = 0
    let looks = 0
    const look = () => {
      looks += 1
      t += takes
      return held
    }
    const w = P.grownPast('a folder', 100, look, () => t)
    // the watch begins with one look: what stood there before the fetch is not counted
    expect(looks).toBe(1)
    // a quick look: the next one is not begun sooner than ten times what it took
    takes = 1
    expect(w.soon()).toBe(false)
    expect(looks).toBe(2)
    t += 9
    expect(w.soon()).toBe(false)
    expect(looks).toBe(2)
    t += 1
    expect(w.soon()).toBe(false)
    expect(looks).toBe(3)
    // A LOOK THAT WAS HELD UP FOR 100 ms. Ten times that is a second, and a fetch brings a great deal in a second:
    // the next look is begun LOOK_WAIT_MS after it at the latest
    expect(P.LOOK_WAIT_MS).toBe(20)
    t += 10
    takes = 100
    expect(w.soon()).toBe(false)
    expect(looks).toBe(4)
    takes = 1
    held = 101
    t += P.LOOK_WAIT_MS - 1
    expect(w.soon()).toBe(false)
    expect(looks).toBe(4)
    t += 1
    expect(w.soon()).toBe(true)
    expect(looks).toBe(5)
    // between two looks the answer is what the last look found
    t += 5
    expect(w.soon()).toBe(true)
    expect(looks).toBe(5)
    // and asked outright, as it is when git has ended, the watch looks at once
    held = 100
    expect(w.now()).toBe(false)
    expect(looks).toBe(6)
    held = 101
    expect(w.now()).toBe(true)
    expect(looks).toBe(7)
  })

  // ---- version 1.4.7 (Order 664): the look of the watch counts a file once, however many names it has ----
  // WHAT WAS MEASURED (by the render builder; git 2.53.0, node v20.20.2, ext4): on Linux git gives a finished pack
  // its name as a second name for the same file (a hard link), and takes the name under which it was written away
  // after that. Between the two steps the one pack stands under two names. A look that added the size of every
  // name found it twice then, and the watch over the fetch of a true part said that origin had sent too much.

  /** Whether the disk of the tests gives a file a second name. Where it gives none, the tests that need one are skipped by name. */
  const TWO_NAMES = (() => {
    const dir = room()
    try {
      fs.writeFileSync(path.join(dir, 'a'), 'x')
      fs.linkSync(path.join(dir, 'a'), path.join(dir, 'b'))
      return fs.lstatSync(path.join(dir, 'b')).nlink === 2
    } catch {
      return false
    }
  })()
  if (!TWO_NAMES) console.warn(`film-parts: the disk of the tests (${os.tmpdir()}) gives a file no second name: the tests of the look of the watch that need one are skipped by name, not passed`)
  /** The size of the one file of these tests: above FETCH_BESIDE, so that twice its size passes the bound of a watch over it. */
  const ONE = 3 * 1_048_576 + 4321
  /** The count as it was before version 1.4.7, written out once more here: the size of every name. */
  const everyName = (dir: string): number => {
    let sum = 0
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      sum += e.isDirectory() ? everyName(p) : fs.lstatSync(p).size
    }
    return sum
  }
  /** The look at one name as the tool takes it: the system's numbers, exact. */
  const exact = (p: string) => fs.lstatSync(p, { bigint: true })

  it.runIf(TWO_NAMES)('the look of the watch, (a): one file under two names is counted once, and a pack that has its name as a second name before its first name is gone does not bring the folder past its bound', () => {
    expect(P.FETCH_BESIDE).toBe(1_048_576)
    expect(ONE).toBeGreaterThan(1_048_576)
    const dir = path.join(room(), 'the git folder of a part')
    const packs = path.join(dir, 'objects', 'pack')
    fs.mkdirSync(packs, { recursive: true })
    fs.writeFileSync(path.join(dir, 'HEAD'), 'ref: refs/heads/main\n')
    const before = P.dirBytes(dir)
    expect(before).toBe(21)
    // the watch as the tool sets it over the fetch of a part: the bytes of the part, and FETCH_BESIDE on top
    const watch = P.grownPast(dir, ONE + P.FETCH_BESIDE)
    // git writes the pack under a name for the time being
    const written = path.join(packs, 'tmp_pack_Ab12Cd')
    fs.writeFileSync(written, Buffer.alloc(ONE, 1))
    expect(watch.now()).toBe(false)
    expect(P.dirBytes(dir) - before).toBe(ONE)
    // THE MOMENT BETWEEN THE TWO STEPS: the pack has its name as a second name, and its first name still stands
    const named = path.join(packs, `pack-${'5'.repeat(40)}.pack`)
    fs.linkSync(written, named)
    const [a, b] = [exact(written), exact(named)]
    expect([a.nlink, b.nlink, a.ino === b.ino, a.dev === b.dev]).toEqual([2n, 2n, true, true])
    // (the size of every name is twice the pack, which is past the bound: that is what the look found before)
    expect(everyName(dir) - before).toBe(2 * ONE)
    expect(2 * ONE).toBeGreaterThan(ONE + P.FETCH_BESIDE)
    expect(watch.now()).toBe(false)
    expect(watch.soon()).toBe(false)
    expect(P.dirBytes(dir) - before).toBe(ONE)
    // ... and after it, when the first name is gone
    fs.unlinkSync(written)
    expect(watch.now()).toBe(false)
    expect(P.dirBytes(dir) - before).toBe(ONE)

    // THE SAME WHERE THE TWO NAMES STAND IN TWO FOLDERS OF THE WALK, as git lays an object that stands by itself:
    // objects/tmp_obj_<x> first, then objects/<2 hex>/<38 hex> as a second name
    const loose = path.join(dir, 'objects', 'tmp_obj_Zz99Yy')
    fs.writeFileSync(loose, Buffer.alloc(70_000, 2))
    fs.mkdirSync(path.join(dir, 'objects', 'ab'))
    fs.linkSync(loose, path.join(dir, 'objects', 'ab', 'c'.repeat(38)))
    expect(everyName(dir) - before).toBe(ONE + 2 * 70_000)
    expect(P.dirBytes(dir) - before).toBe(ONE + 70_000)
    expect(watch.now()).toBe(false)

    // THE WATCH IS NOT BLIND BY THIS: what truly comes on top is seen, also while the pack has its two names
    fs.linkSync(named, written)
    fs.writeFileSync(path.join(packs, 'tmp_pack_Ef34Gh'), Buffer.alloc(P.FETCH_BESIDE, 3))
    expect(P.dirBytes(dir) - before).toBe(ONE + 70_000 + P.FETCH_BESIDE)
    expect(watch.now()).toBe(true)
  })

  it('the look of the watch, (b): two files of the same size and the same bytes are two files, the look counts both, and the watch says that the bound is passed', () => {
    const dir = path.join(room(), 'the git folder of a part')
    const packs = path.join(dir, 'objects', 'pack')
    fs.mkdirSync(packs, { recursive: true })
    const watch = P.grownPast(dir, ONE + P.FETCH_BESIDE)
    const bytes = Buffer.alloc(ONE, 1)
    fs.writeFileSync(path.join(packs, 'one.pack'), bytes)
    expect(watch.now()).toBe(false)
    expect(P.dirBytes(dir)).toBe(ONE)
    fs.writeFileSync(path.join(packs, 'two.pack'), bytes)
    expect([exact(path.join(packs, 'one.pack')).nlink, exact(path.join(packs, 'two.pack')).nlink]).toEqual([1n, 1n])
    expect(P.dirBytes(dir)).toBe(2 * ONE)
    expect(P.dirBytes(dir)).toBe(everyName(dir))
    expect(watch.now()).toBe(true)
  })

  it('the look of the watch, (c): files that have one name each are counted as before, at every name: the look gives what a walk that adds the size of every name gives', () => {
    const dir = path.join(room(), 'a git folder')
    const sizes: number[] = []
    const lay = (rel: string[], bytes: number) => {
      const p = path.join(dir, ...rel)
      fs.mkdirSync(path.dirname(p), { recursive: true })
      fs.writeFileSync(p, Buffer.alloc(bytes, 4))
      sizes.push(bytes)
    }
    lay(['HEAD'], 21)
    lay(['config'], 77)
    lay(['empty'], 0)
    lay(['objects', 'pack', `pack-${'6'.repeat(40)}.pack`], 1_048_576 + 5)
    lay(['objects', 'pack', `pack-${'6'.repeat(40)}.idx`], 1100)
    lay(['objects', 'ab', 'd'.repeat(38)], 10)
    lay(['objects', 'ab', 'e'.repeat(38)], 10)
    fs.mkdirSync(path.join(dir, 'refs', 'heads'), { recursive: true })
    // a link by name, where the system lets this user lay one: its own size counts, not what it names
    try {
      fs.symlinkSync('HEAD', path.join(dir, 'a link by name'))
      sizes.push(fs.lstatSync(path.join(dir, 'a link by name')).size)
    } catch {
      // none here
    }
    const all = sizes.reduce((x, y) => x + y, 0)
    expect(everyName(dir)).toBe(all)
    expect(P.dirBytes(dir)).toBe(all)
    // a folder that is not there holds nothing, as before
    expect(P.dirBytes(path.join(dir, 'not there'))).toBe(0)
    // and the watch over it says what it said: past the bound by one byte, and not at the bound
    const watch = P.grownPast(dir, 5000)
    lay(['objects', 'cd', 'f'.repeat(38)], 5000)
    expect(watch.now()).toBe(false)
    lay(['objects', 'cd', '0'.repeat(38)], 1)
    expect(watch.now()).toBe(true)
  })

  it.runIf(TWO_NAMES)('the look of the watch, (d): a file with one name inside the folder and its other name outside it is counted once and whole, and two such files are two files', () => {
    const root = room()
    const dir = path.join(root, 'inside')
    const outside = path.join(root, 'outside')
    fs.mkdirSync(path.join(dir, 'objects', 'pack'), { recursive: true })
    fs.mkdirSync(outside)
    const watch = P.grownPast(dir, ONE + P.FETCH_BESIDE)
    const one = path.join(dir, 'objects', 'pack', 'one.pack')
    fs.writeFileSync(one, Buffer.alloc(ONE, 1))
    fs.linkSync(one, path.join(outside, 'the other name of one'))
    expect(exact(one).nlink).toBe(2n)
    expect(P.dirBytes(dir)).toBe(ONE)
    expect(P.dirBytes(dir)).toBe(everyName(dir))
    expect(watch.now()).toBe(false)
    const two = path.join(dir, 'objects', 'pack', 'two.pack')
    fs.writeFileSync(two, Buffer.alloc(ONE, 1))
    fs.linkSync(two, path.join(outside, 'the other name of two'))
    expect(exact(two).nlink).toBe(2n)
    expect(P.dirBytes(dir)).toBe(2 * ONE)
    expect(P.dirBytes(dir)).toBe(everyName(dir))
    expect(watch.now()).toBe(true)
  })

  it.runIf(TWO_NAMES)('the look of the watch, (e): a look in which the numbers of a file are missing counts every name, as before', () => {
    const dir = path.join(room(), 'the git folder of a part')
    const packs = path.join(dir, 'objects', 'pack')
    fs.mkdirSync(packs, { recursive: true })
    fs.writeFileSync(path.join(packs, 'tmp_pack_Ab12Cd'), Buffer.alloc(ONE, 1))
    fs.linkSync(path.join(packs, 'tmp_pack_Ab12Cd'), path.join(packs, `pack-${'5'.repeat(40)}.pack`))
    // one file under two names, and a look that cannot tell: each of these looks at a name gives the size and the
    // link count as they are, and not the two numbers by which a file is known
    const looks: [string, (p: string) => any][] = [
      ['no number of the disk', (p) => ({ size: exact(p).size, nlink: exact(p).nlink, dev: undefined, ino: exact(p).ino })],
      ['no number of the file', (p) => ({ size: exact(p).size, nlink: exact(p).nlink, dev: exact(p).dev, ino: undefined })],
      ['the number of the file reads 0', (p) => ({ size: exact(p).size, nlink: exact(p).nlink, dev: exact(p).dev, ino: 0n })],
      ['numbers that are not exact (floating numbers)', (p) => fs.lstatSync(p)],
      ['a number of the file that is not exact', (p) => ({ size: exact(p).size, nlink: exact(p).nlink, dev: exact(p).dev, ino: Number(exact(p).ino) })],
    ]
    for (const [what, look] of looks) expect([what, P.dirBytes(dir, look)]).toEqual([what, 2 * ONE])
  })

  it('the look of the watch, (f): the rule of the count at its corners, with numbers that the test hands to the look', () => {
    const dir = path.join(room(), 'a folder')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, 'x'), Buffer.alloc(3000, 1))
    fs.writeFileSync(path.join(dir, 'y'), Buffer.alloc(5000, 1))
    fs.writeFileSync(path.join(dir, 'z'), Buffer.alloc(5000, 1))
    const [X, Y, Z] = [3000, 5000, 5000]
    /** A look at a name that gives its true size, and for the names that the test names the numbers of the test. */
    const hands = (numbers: Record<string, { nlink: any; dev: any; ino: any }>) => (p: string) => ({ ...exact(p), size: exact(p).size, ...numbers[path.basename(p)] })
    // TWO NAMES WITH THE SAME NUMBERS AND THE SAME SIZE, EACH SEEN WITH A LINK COUNT OF 1, are two files (the system
    // gave the number out again within the look, or the disk's numbers say nothing): both are counted, as before
    expect(P.dirBytes(dir, hands({ y: { nlink: 1n, dev: 7n, ino: 9n }, z: { nlink: 1n, dev: 7n, ino: 9n } }))).toBe(X + Y + Z)
    // THE SAME NUMBERS, THE SAME SIZE, AND ONE OF THE LOOKS FOUND A LINK COUNT ABOVE 1 (the other name was given or
    // taken away between the two looks): one file, counted once, whichever of the two it was
    expect(P.dirBytes(dir, hands({ y: { nlink: 1n, dev: 7n, ino: 9n }, z: { nlink: 2n, dev: 7n, ino: 9n } }))).toBe(X + Y)
    expect(P.dirBytes(dir, hands({ y: { nlink: 2n, dev: 7n, ino: 9n }, z: { nlink: 1n, dev: 7n, ino: 9n } }))).toBe(X + Y)
    expect(P.dirBytes(dir, hands({ y: { nlink: 2n, dev: 7n, ino: 9n }, z: { nlink: 2n, dev: 7n, ino: 9n } }))).toBe(X + Y)
    expect(P.dirBytes(dir, hands({ y: { nlink: 3n, dev: 7n, ino: 9n }, z: { nlink: 3n, dev: 7n, ino: 9n } }))).toBe(X + Y)
    // THE SAME NUMBERS AND A LINK COUNT ABOVE 1, BUT TWO SIZES: one file has one size, so these are two files (the
    // number was given out again within the look): every name is counted, as before, whichever was seen linked
    expect(P.dirBytes(dir, hands({ x: { nlink: 2n, dev: 7n, ino: 9n }, y: { nlink: 2n, dev: 7n, ino: 9n } }))).toBe(X + Y + Z)
    expect(P.dirBytes(dir, hands({ x: { nlink: 2n, dev: 7n, ino: 9n }, y: { nlink: 1n, dev: 7n, ino: 9n } }))).toBe(X + Y + Z)
    expect(P.dirBytes(dir, hands({ x: { nlink: 1n, dev: 7n, ino: 9n }, y: { nlink: 2n, dev: 7n, ino: 9n } }))).toBe(X + Y + Z)
    // and three names of which two have one size: nothing is left out, in whichever order they are seen
    expect(P.dirBytes(dir, hands({ x: { nlink: 3n, dev: 7n, ino: 9n }, y: { nlink: 3n, dev: 7n, ino: 9n }, z: { nlink: 3n, dev: 7n, ino: 9n } }))).toBe(X + Y + Z)
    // THE SAME NUMBER OF THE FILE ON TWO DISKS: two files
    expect(P.dirBytes(dir, hands({ y: { nlink: 2n, dev: 7n, ino: 9n }, z: { nlink: 2n, dev: 8n, ino: 9n } }))).toBe(X + Y + Z)
    // TWO NUMBERS OF THE FILE ON ONE DISK: two files
    expect(P.dirBytes(dir, hands({ y: { nlink: 2n, dev: 7n, ino: 9n }, z: { nlink: 2n, dev: 7n, ino: 10n } }))).toBe(X + Y + Z)
    // A LINK COUNT THAT IS NOT EXACT IS NO LINK COUNT ABOVE 1: every name is counted
    expect(P.dirBytes(dir, hands({ y: { nlink: 2, dev: 7n, ino: 9n }, z: { nlink: 2, dev: 7n, ino: 9n } }))).toBe(X + Y + Z)
    expect(P.dirBytes(dir, hands({ y: { nlink: undefined, dev: 7n, ino: 9n }, z: { nlink: undefined, dev: 7n, ino: 9n } }))).toBe(X + Y + Z)
    // A NUMBER OF THE FILE THAT READS 0, OR ONE OF THE TWO NUMBERS NOT EXACT: every name is counted
    expect(P.dirBytes(dir, hands({ y: { nlink: 2n, dev: 7n, ino: 0n }, z: { nlink: 2n, dev: 7n, ino: 0n } }))).toBe(X + Y + Z)
    expect(P.dirBytes(dir, hands({ y: { nlink: 2n, dev: 7, ino: 9n }, z: { nlink: 2n, dev: 7, ino: 9n } }))).toBe(X + Y + Z)
    expect(P.dirBytes(dir, hands({ y: { nlink: 2n, dev: 7n, ino: 9 }, z: { nlink: 2n, dev: 7n, ino: 9 } }))).toBe(X + Y + Z)
    // A NAME THAT CANNOT BE LOOKED AT (it went between the listing and the look) IS PASSED OVER, as before, and so
    // is one whose size cannot be read
    expect(
      P.dirBytes(dir, (p) => {
        if (path.basename(p) === 'x') throw Object.assign(new Error('gone'), { code: 'ENOENT' })
        return exact(p)
      }),
    ).toBe(Y + Z)
    expect(P.dirBytes(dir, (p) => (path.basename(p) === 'x' ? { nlink: 1n, dev: 7n, ino: 9n } : exact(p)))).toBe(Y + Z)
    // and the look of the tool itself, with nothing handed to it, finds the three files
    expect(P.dirBytes(dir)).toBe(X + Y + Z)
  })

  it('the look of the watch, (g): a number of the file that reads as all ones is no number of a file, and every name is counted, as before', () => {
    // Windows gives all 64 bits set to each file for which it has no number of its own in 64 bits (READ in Microsoft's
    // [MS-FSCC] 2.1.9: such a number "MUST be ignored"). Several files of one disk can read so at once: they are not one file
    const dir = path.join(room(), 'a folder')
    fs.mkdirSync(dir)
    fs.writeFileSync(path.join(dir, 'y'), Buffer.alloc(5000, 1))
    fs.writeFileSync(path.join(dir, 'z'), Buffer.alloc(5000, 1))
    const [Y, Z] = [5000, 5000]
    /** A look at a name that gives its true size, and for every name the same numbers of the test. */
    const hands = (numbers: { nlink: any; dev: any; ino: any }) => (p: string) => ({ size: exact(p).size, ...numbers })
    // two files of one disk and of one size, each seen with a link count above 1, and the system has a number for
    // neither: node reads the 64 bits as -1 where it reads them with a sign, and as 18446744073709551615 without
    for (const none of [-1n, 0xffffffffffffffffn]) expect([none, P.dirBytes(dir, hands({ nlink: 2n, dev: 7n, ino: none }))]).toEqual([none, Y + Z])
    // THE NUMBERS BESIDE IT ARE NUMBERS OF A FILE: two names with one of them, one size and a link count above 1 are
    // one file, as the rule has it. Else a file with a large number would be counted at every name again
    for (const one of [9n, 0xfffffffffffffffen, -2n, 0x7fffffffffffffffn, -0x8000000000000000n]) expect([one, P.dirBytes(dir, hands({ nlink: 2n, dev: 7n, ino: one }))]).toEqual([one, Y])
  })

  it('a fetch that has run to its end before the watch looked again is refused and removed like one that was ended, and its line does not say that it was ended (codes 30, 24 and 34)', async () => {
    const said = 'had ended before the watch over it looked again'
    const root = room()
    const scratch = path.join(root, 'scratch')

    // THE HEAD. A last commit with 28 MiB of words, some 21 MiB on the way: more than the bound of a head
    const one = await ownOrigin()
    const before = headOf(one.origin)!
    const head = largeHead(one.origin, 28 * MIB)
    const m = cameWhole()
    const e = await refused(P.sums({ repo: one.origin, branch: BRANCH, scratch, git: m.git }))
    expect(e.code).toBe(P.CODE.MANIFEST)
    expect(e.message).toContain(`is no sending of this tool: its head (its last commit and its lists of names) brings more than ${P.TIP_MOST} bytes, and the fetch ${said}. Nothing of it is used, and no part was fetched`)
    expect(e.message).not.toContain('was ended')
    // git ended by itself with all of it, and the folder stood past its bound
    expect(m.fetches.length).toBe(1)
    expect(m.fetches[0]).toMatchObject({ over: false, code: 0 })
    expect(m.fetches[0].bytes).toBeGreaterThan(P.TIP_MOST)
    expect(fs.readdirSync(scratch)).toEqual([])

    // the same head at the sending end
    const clone = path.join(root, 'parts')
    const m2 = cameWhole()
    const e2 = await refused(sendIt(one.f, one.origin, clone, { git: m2.git }).run)
    expect(e2.code).toBe(P.CODE.FOREIGN)
    expect(e2.message).toContain(`has a head (its last commit and its lists of names) that brings more than ${P.TIP_MOST} bytes, which no branch of this tool has; the fetch of it ${said}. Nothing on it is changed`)
    expect(e2.message).not.toContain('was ended')
    expect(m2.fetches.length).toBe(1)
    expect(m2.fetches[0]).toMatchObject({ over: false, code: 0 })
    expect(m2.fetches[0].bytes).toBeGreaterThan(P.TIP_MOST)
    // nothing of it stays in the parts folder: the git folder of the call went with the call
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    expect(headOf(one.origin)).toBe(head)
    // and that folder is as good as before: when the branch stands again where this tool left it, the same line is DONE
    g(one.origin, ['update-ref', `refs/heads/${BRANCH}`, before])
    const again = await sendIt(one.f, one.origin, clone).run
    expect(again).toMatchObject({ ok: true, state: 'DONE', head: before })

    // THE MANIFEST. 20 MiB that cannot be packed smaller: more than a small file and what a fetch brings beside it
    const two = await ownOrigin()
    largeOnBranch(two.origin, P.MANIFEST_PATH, randomBytes(20 * MIB))
    const m3 = cameWhole()
    const e3 = await refused(P.sums({ repo: two.origin, branch: BRANCH, scratch, git: m3.git }))
    expect(e3.code).toBe(P.CODE.MANIFEST)
    expect(e3.message).toContain(`no ${P.MANIFEST_PATH} of this tool is larger than ${P.SMALL_MOST} bytes, and origin sent more than ${P.SMALL_MOST + P.FETCH_BESIDE} bytes for this one, and the fetch ${said}. Not a byte of it was read, and no part was fetched`)
    expect(e3.message).not.toContain('was ended')
    expect(m3.fetches.length).toBe(2)
    expect(m3.fetches[1]).toMatchObject({ over: false, code: 0 })
    expect(m3.fetches[1].bytes).toBeGreaterThan(P.SMALL_MOST + P.FETCH_BESIDE)
    expect(m3.handedOut()).toEqual([])
    expect(fs.readdirSync(scratch)).toEqual([])

    // the same manifest at the sending end, which reads what stands on the branch through a folder of its own
    const clone2 = path.join(root, 'parts2')
    const m4 = cameWhole()
    const e4 = await refused(sendIt(two.f, two.origin, clone2, { git: m4.git }).run)
    expect(e4.code).toBe(P.CODE.FOREIGN)
    expect(e4.message).toContain(`holds a ${P.MANIFEST_PATH} that brings more than ${P.SMALL_MOST + P.FETCH_BESIDE} bytes, which is no manifest of this tool; the fetch of it ${said}. Nothing on it is changed`)
    expect(e4.message).not.toContain('was ended')
    expect(m4.fetches.length).toBe(2)
    expect(m4.fetches[1]).toMatchObject({ over: false, code: 0 })
    expect(m4.fetches[1].bytes).toBeGreaterThan(P.SMALL_MOST + P.FETCH_BESIDE)
    expect(m4.handedOut()).toEqual([])
    expect(fs.readdirSync(clone2)).toEqual(['film-parts.json'])

    // A PART. The manifest names 1,000 bytes for it, and by its git name stands a file of 2 MiB
    const three = await ownOrigin()
    const files = readBranch(three.origin)
    const at = [...files.keys()].filter((p) => p.endsWith('00002.part'))[0]
    const large = randomBytes(2 * MIB)
    files.set(at, large)
    changeManifest(files, (x) => {
      for (const f of x.files) for (const p of f.parts) if (`parts/${f.dir}/${p.name}` === at) p.blob = P.blobId(large)
    })
    writeBranch(three.origin, files)
    const m5 = cameWhole()
    const e5 = await refused(P.sums({ repo: three.origin, branch: BRANCH, scratch, git: m5.git }))
    expect(e5.code).toBe(P.CODE.PART)
    expect(e5.message).toMatch(new RegExp(`^part 2 of ".*" is not the part of the manifest, which names ${PART} bytes: origin sent more than ${PART + P.FETCH_BESIDE} bytes for it, and the fetch ${said}$`))
    // not a byte of that file was handed on
    const part = m5.handedOut().filter((a) => a.includes(P.blobId(large)))
    expect(part).toEqual([])
    expect(fs.readdirSync(scratch)).toEqual([])
  })

  it('lists of names that are written short and read long are read to their bound and no further, at either end (codes 30 and 24)', async () => {
    const { origin, f } = await ownOrigin()
    const root = room()
    const scratch = path.join(root, 'scratch')
    // one list of 1,000 names, named 500 times in a second, which is named twice on the branch: a million names
    // and some 80 MiB when git prints them, from lists that take a few thousand bytes on the way
    const blob = g(origin, ['hash-object', '-w', '--stdin'], 'x').trim()
    const pad = (i: number) => String(i).padStart(4, '0')
    const inner = g(origin, ['mktree'], Array.from({ length: 1000 }, (_, i) => `100644 blob ${blob}\tname-${pad(i)}-${'n'.repeat(40)}`).join('\n') + '\n').trim()
    const outer = g(origin, ['mktree'], Array.from({ length: 500 }, (_, i) => `040000 tree ${inner}\tlist-${pad(i)}`).join('\n') + '\n').trim()
    const top = g(origin, ['ls-tree', `refs/heads/${BRANCH}`]) + `040000 tree ${outer}\tparts-a\n040000 tree ${outer}\tparts-b\n`
    const head = g(origin, ['commit-tree', g(origin, ['mktree'], top).trim(), '-p', headOf(origin)!, '-m', 'changed by a test']).trim()
    g(origin, ['update-ref', `refs/heads/${BRANCH}`, head])
    const m = measured()
    const e = await refused(P.sums({ repo: origin, branch: BRANCH, scratch, git: m.git }))
    expect(e.code).toBe(P.CODE.MANIFEST)
    expect(e.message).toContain(`is no sending of this tool: its lists of names are longer than ${P.TIP_MOST} bytes`)
    // the head came whole and small; nothing else was fetched
    expect(m.fetches.length).toBe(1)
    expect(m.fetches[0].over).toBe(false)
    expect(m.fetches[0].bytes).toBeLessThan(MIB)

    const clone = path.join(root, 'parts')
    const e2 = await refused(sendIt(f, origin, clone).run)
    expect(e2.code).toBe(P.CODE.FOREIGN)
    expect(e2.message).toContain(`has lists of names that are longer than ${P.TIP_MOST} bytes, which no branch of this tool has. Nothing on it is changed`)
    expect(headOf(origin)).toBe(head)
  })
})

describe('film-parts: where the films lie', () => {
  it('only a film that really lies in the render checkout is sent: a record that leads out of it, by a path or by a link, is refused with code 11 before a byte is read', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const bytes = randomBytes(2 * PART + 3)
    const f = makeFilm(root, { 'One.mp4': bytes })
    const clone = path.join(root, 'parts')
    // the same bytes outside the checkout: every sum of the record holds for them
    const outside = path.join(root, 'elsewhere')
    fs.mkdirSync(outside)
    fs.writeFileSync(path.join(outside, 'One.mp4'), bytes)
    const record = (p: string) => fs.writeFileSync(f.checkFile, JSON.stringify({ ...f.check, files: [{ ...f.check.files[0], path: p }] }, null, 1))
    const cases: [string, string][] = [
      ['a path that leads out', '../elsewhere/One.mp4'],
      ['a full path elsewhere', path.join(outside, 'One.mp4')],
    ]
    // a link inside the checkout that leads out (a junction on Windows, which needs no right of its own)
    fs.symlinkSync(outside, path.join(f.film, 'out', 'linked'), 'junction')
    cases.push(['a link that leads out', 'out/linked/One.mp4'])
    for (const [what, p] of cases) {
      record(p)
      const w = watched()
      const e = await refused(sendIt(f, origin, clone, { git: w.git }).run)
      expect([what, e.code]).toEqual([what, P.CODE.CHECK])
      expect([what, e.code]).toEqual([what, 11])
      expect(e.message).toContain('does not lie in the render checkout')
      expect(e.message).toContain('nothing is sent')
      // the pin check was not begun, no part was cut, nothing was pushed, and no parts folder was made
      expect(pinCalls(f.film)).toEqual([])
      expect(w.of('hash-object')).toEqual([])
      expect(w.of('push')).toEqual([])
      expect(fs.existsSync(clone)).toBe(false)
      expect(headOf(origin)).toBe(null)
    }
    // a folder in the film's place is no film
    fs.mkdirSync(path.join(f.film, 'out', 'deliver', 'Folder.mp4'))
    record('out/deliver/Folder.mp4')
    const e = await refused(sendIt(f, origin, clone).run)
    expect(e.code).toBe(P.CODE.CHECK)
    expect(e.message).toContain('is no plain file')
    // with the film named where it lies, by a path that goes out and comes back in as well, the same line sends
    record(`../${path.basename(f.film)}/out/deliver/One.mp4`)
    expect(await sendIt(f, origin, clone).run).toMatchObject({ ok: true, state: 'DONE' })
    const out = path.join(root, 'one.mp4')
    expect((await P.join({ repo: origin, branch: BRANCH, name: 'One.mp4', out, scratch: path.join(root, 'scratch') })).ok).toBe(true)
    expect(fs.readFileSync(out).equals(bytes)).toBe(true)
  })

  it('the record itself lies in the render checkout: one that a link leads to from elsewhere is not read (code 11)', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, { 'One.mp4': randomBytes(PART + 3) })
    const clone = path.join(root, 'parts')
    // the folder of the record is moved out of the checkout, and a link stands in its place
    const handoff = path.dirname(f.checkFile)
    const outside = path.join(root, 'elsewhere')
    fs.renameSync(handoff, outside)
    fs.symlinkSync(outside, handoff, 'junction')
    expect(JSON.parse(fs.readFileSync(f.checkFile, 'utf8')).verdict).toBe('PASS')
    const w = watched()
    const e = await refused(sendIt(f, origin, clone, { git: w.git }).run)
    expect(e.code).toBe(P.CODE.CHECK)
    expect(e.message).toContain('does not lie in the render checkout')
    expect(pinCalls(f.film)).toEqual([])
    expect(w.of('push')).toEqual([])
    expect(headOf(origin)).toBe(null)
    // back in its place, the same line sends
    fs.rmSync(handoff, { recursive: true, force: true })
    fs.renameSync(outside, handoff)
    expect(await sendIt(f, origin, clone).run).toMatchObject({ ok: true, state: 'DONE' })
  })
})

describe('film-parts: the record is the one that was asked for', () => {
  const line = (f: Film, origin: string, clone: string, more: string[]) =>
    spawnSync(process.execPath, [TOOL, 'send', '--film', f.film, '--clone', clone, '--repo', origin, '--branch', BRANCH, '--part-bytes', String(PART), '--push-bytes', String(3 * PART), '--gap', '0', '--minutes', '0', ...more], { encoding: 'utf8' })

  it('--pin names the render that was asked for: a record of another pin is refused with code 11 before the pin check is begun', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, { 'One.mp4': randomBytes(PART + 3) })
    const clone = path.join(root, 'parts')
    const other = 'b'.repeat(40)
    const e = await refused(sendIt(f, origin, clone, { pin: other }).run)
    expect(e.code).toBe(P.CODE.CHECK)
    expect(e.message).toContain(`names the pin ${PIN}, and this line wants ${other} (--pin); nothing is sent`)
    expect(pinCalls(f.film)).toEqual([])
    expect(fs.existsSync(clone)).toBe(false)
    // a pin of another shape is a wrong switch, said before anything is read
    for (const pin of ['abc', PIN.toUpperCase(), `${PIN}0`]) expect((await refused(sendIt(f, origin, clone, { pin }).run)).code).toBe(P.CODE.USAGE)
    // the command takes the switch: another pin ends with 11, the record's own pin sends
    const no = line(f, origin, clone, ['--pin', other])
    expect(no.status).toBe(11)
    expect(no.stderr).toContain(`this line wants ${other}`)
    expect(headOf(origin)).toBe(null)
    const yes = line(f, origin, clone, ['--pin', PIN])
    expect(yes.stderr).toBe('')
    expect(yes.status).toBe(0)
    expect(JSON.parse(yes.stdout.trim().split('\n').at(-1)!)).toMatchObject({ ok: true, state: 'DONE', pin: PIN })
  })

  it('--names names the films that were asked for: a record with a film more, a film less or another film is refused with code 11', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, { 'One Film.mp4': randomBytes(PART + 3), 'Two.mp4': randomBytes(PART + 5) })
    const clone = path.join(root, 'parts')
    for (const names of [['One Film.mp4'], ['One Film.mp4', 'Two.mp4', 'Three.mp4'], ['One Film.mp4', 'Other.mp4'], ['one film.mp4', 'Two.mp4']]) {
      const e = await refused(sendIt(f, origin, clone, { names }).run)
      expect([names, e.code]).toEqual([names, P.CODE.CHECK])
      expect(e.message).toContain('names the films "One Film.mp4", "Two.mp4", and this line wants')
      expect(e.message).toContain('nothing is sent')
      expect(pinCalls(f.film)).toEqual([])
      expect(fs.existsSync(clone)).toBe(false)
    }
    // names of another shape are a wrong switch
    for (const names of [[], [''], ['a/b.mp4'], ['a\\b.mp4'], ['Two.mp4', 'Two.mp4'], 'Two.mp4']) expect([names, (await refused(sendIt(f, origin, clone, { names }).run)).code]).toEqual([names, P.CODE.USAGE])
    // the command takes the names in one switch, divided by a sign no file name holds; their order says nothing
    const no = line(f, origin, clone, ['--names', 'Two.mp4'])
    expect(no.status).toBe(11)
    expect(no.stderr).toContain('this line wants "Two.mp4" (--names)')
    expect(headOf(origin)).toBe(null)
    const yes = line(f, origin, clone, ['--names', 'Two.mp4/One Film.mp4'])
    expect(yes.stderr).toBe('')
    expect(yes.status).toBe(0)
    const last = JSON.parse(yes.stdout.trim().split('\n').at(-1)!)
    expect(last).toMatchObject({ ok: true, state: 'DONE' })
    expect(last.files.map((x: { name: string }) => x.name)).toEqual(['One Film.mp4', 'Two.mp4'])
  })
})

describe('film-parts: the scratch place', () => {
  it('a scratch place that cannot be made is refused with a line of its own (code 42), not as an error of the tool', async () => {
    const s = await theSending()
    const root = room()
    const inTheWay = path.join(root, 'a-file')
    fs.writeFileSync(inTheWay, 'x')
    const first = [...s.f.files.keys()][0]
    const out = path.join(root, 'joined.mp4')
    for (const scratch of [inTheWay, path.join(inTheWay, 'deeper')]) {
      const e = await refused(P.sums({ repo: s.origin, branch: BRANCH, scratch }))
      expect(e.code).toBe(P.CODE.DISK)
      expect(e.message).toContain(`the scratch place ${scratch} cannot be used`)
      expect(e.message).toContain('Name another with --scratch')
      const e2 = await refused(P.join({ repo: s.origin, branch: BRANCH, name: first, out, scratch }))
      expect(e2.code).toBe(P.CODE.DISK)
      // the command says the same in one line and ends with 42
      const r = spawnSync(process.execPath, [TOOL, 'sums', '--repo', s.origin, '--branch', BRANCH, '--scratch', scratch], { encoding: 'utf8' })
      expect(r.stderr).not.toContain('an error of the tool itself')
      expect(r.stderr).toContain('cannot be used')
      expect(r.status).toBe(42)
    }
    expect(fs.readFileSync(inTheWay, 'utf8')).toBe('x')
    expect(fs.existsSync(out)).toBe(false)
    expect(fs.existsSync(`${out}.unfinished`)).toBe(false)
  })
})

describe('film-parts: deep folders on Windows', () => {
  // what was measured on a hosted Windows machine: git works with a git folder of 203 characters and fails at 237
  // ("'$GIT_DIR' too big", "Filename too long"), and no program can be started in a folder of 305 characters
  const deep = (root: string, name: string, length: number) => path.join(root, name, 'x'.repeat(length - root.length - name.length - 2))

  it('send says in one line that a folder lies too deep, before it reads or makes anything (code 2); elsewhere depth stops nothing', async () => {
    const root = room()
    const origin = makeOrigin(root)
    // the deepest git folder of a call: the tool's own folder in the parts folder, in it the folder of the call
    // (machine, process, eight hex), and in that the small one through which another manifest is read
    const beside = path.join('x', P.SCRATCH_HOME, `${P.HOST}-${process.pid}-00000000`, 'film-parts-read').length - 1
    const clone = deep(root, 'parts', P.WIN_GIT_MOST + 1 - beside)
    expect(clone.length + beside).toBe(P.WIN_GIT_MOST + 1)
    const f = makeFilm(root, { 'One.mp4': randomBytes(PART + 3) })
    // the parts folder: that git folder would lie one character too deep
    const e = await refused(sendIt(f, origin, clone, { platform: 'win32' }).run)
    expect(e.code).toBe(P.CODE.USAGE)
    expect(e.message).toContain(`the parts folder ${clone} lies too deep for git on Windows: the deepest git folder of a call in it would have ${P.WIN_GIT_MOST + 1} characters`)
    expect(e.message).toContain('Name a shorter one with --clone')
    expect(pinCalls(f.film)).toEqual([])
    expect(fs.existsSync(path.join(root, 'parts'))).toBe(false)
    // the render checkout: the pin check is a program that must be started in it
    const far = makeFilm(root, { 'One.mp4': randomBytes(PART + 3) }, path.join('film-deep', 'y'.repeat(P.WIN_START_MOST - root.length - 10)))
    expect(far.film.length).toBe(P.WIN_START_MOST + 1)
    const e2 = await refused(sendIt(far, origin, path.join(root, 'parts'), { platform: 'win32' }).run)
    expect(e2.code).toBe(P.CODE.USAGE)
    expect(e2.message).toContain(`lies ${P.WIN_START_MOST + 1} characters deep`)
    expect(e2.message).toContain('Take the render into a shorter folder')
    expect(pinCalls(far.film)).toEqual([])
    expect(fs.existsSync(path.join(root, 'parts'))).toBe(false)
    expect(headOf(origin)).toBe(null)
    // one character less each, and the same lines send on that system
    const fits = makeFilm(root, { 'One.mp4': randomBytes(PART + 3) }, path.join('film-fits', 'y'.repeat(P.WIN_START_MOST - root.length - 11)))
    expect(fits.film.length).toBe(P.WIN_START_MOST)
    const cloneFits = deep(root, 'parts-fit', P.WIN_GIT_MOST - beside)
    expect(cloneFits.length + beside).toBe(P.WIN_GIT_MOST)
    expect(await sendIt(fits, origin, cloneFits, { platform: 'win32' }).run).toMatchObject({ ok: true, state: 'DONE' })
    // on a system without that bound the deep folders are taken as they are
    if (process.platform !== 'win32') expect(await sendIt(far, makeOrigin(root, 'second.git'), clone).run).toMatchObject({ ok: true, state: 'DONE' })
  })

  it('join and sums say the same of a scratch place, and leave nothing in it (code 2)', async () => {
    const s = await theSending()
    const root = room()
    const first = [...s.f.files.keys()][0]
    const out = path.join(root, 'joined.mp4')
    // the tool's own folder in the scratch place and a part's folder in that come on top of the named place
    const scratch = deep(root, 'scratch', P.WIN_GIT_MOST - 30)
    const e = await refused(P.sums({ repo: s.origin, branch: BRANCH, scratch, platform: 'win32' }))
    expect(e.code).toBe(P.CODE.USAGE)
    expect(e.message).toMatch(/lies too deep for git on Windows: a part's folder in it would have \d+ characters/)
    expect(e.message).toContain('Name a shorter one with --scratch')
    const w = watched()
    const e2 = await refused(P.join({ repo: s.origin, branch: BRANCH, name: first, out, scratch, git: w.git, platform: 'win32' }))
    expect(e2.code).toBe(P.CODE.USAGE)
    expect(w.calls).toEqual([])
    expect(fs.existsSync(path.join(root, 'scratch'))).toBe(false)
    expect(fs.existsSync(`${out}.unfinished`)).toBe(false)
    // a place short enough for both is taken
    const short = path.join(root, 's')
    expect(short.length + 60).toBeLessThan(P.WIN_GIT_MOST)
    expect(await P.sums({ repo: s.origin, branch: BRANCH, scratch: short, platform: 'win32' })).toMatchObject({ ok: true, state: 'DONE' })
    if (process.platform !== 'win32') expect(await P.sums({ repo: s.origin, branch: BRANCH, scratch })).toMatchObject({ ok: true, state: 'DONE' })
  })
})

describe('film-parts: one send in a parts folder', () => {
  it('a second send in a parts folder where one is at work ends with code 39 and changes nothing; the mark of a call that is gone is taken over, the mark of another machine never', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    const mark = path.join(clone, 'film-parts.at-work')
    // the first call is held at its first push
    let release = () => {}
    const held = new Promise<void>((r) => (release = r))
    let reached = () => {}
    const atPush = new Promise<void>((r) => (reached = r))
    const git: Git = async (args, o) => {
      if (word(args) === 'push') {
        reached()
        await held
      }
      return P.runGit(args, o)
    }
    const first = sendIt(f, origin, clone, { git })
    await atPush
    const before = allText(clone)
    // the same line again while the first is at work: in this process, and as a command of its own
    const w = watched()
    const e = await refused(sendIt(f, origin, clone, { git: w.git }).run)
    expect(e.code).toBe(P.CODE.BUSY)
    expect(e.code).toBe(39)
    expect(e.message).toContain(`another send is at work in the parts folder ${clone} (process ${process.pid} of this machine, since `)
    expect(e.message).toContain('two sends never work in one parts folder. Call the same line again when it has ended')
    expect(w.of('config')).toEqual([])
    expect(w.of('hash-object')).toEqual([])
    expect(w.of('push')).toEqual([])
    expect(fs.readFileSync(mark, 'utf8')).toMatch(new RegExp(`^${P.HOST} ${process.pid} \\S+\\n$`))
    const r = spawnSync(process.execPath, [TOOL, 'send', '--film', f.film, '--clone', clone, '--repo', origin, '--branch', BRANCH, '--part-bytes', String(PART), '--push-bytes', String(2 * PART), '--gap', '0', '--minutes', '0'], { encoding: 'utf8' })
    expect(r.stderr).toContain('another send is at work in the parts folder')
    expect(r.status).toBe(39)
    expect(allText(clone)).toBe(before)
    expect(headOf(origin)).toBe(null)
    // the first goes on and ends as it would have alone; its mark is gone with it
    release()
    expect(await first.run).toMatchObject({ ok: true, state: 'DONE' })
    expect(fs.existsSync(mark)).toBe(false)
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    // a call that was ended hard leaves its mark: the next call sees that the process is gone and takes it over
    fs.writeFileSync(mark, `${P.HOST} 2147483646 2026-01-01T00:00:00.000Z\n`)
    expect(await sendIt(f, origin, clone, { alive: () => false }).run).toMatchObject({ ok: true, state: 'DONE' })
    expect(fs.existsSync(mark)).toBe(false)
    // a mark of another machine is never taken over: from here nobody can see whether that call still runs
    const theirs = 'othermachine 4242 2026-01-01T00:00:00.000Z\n'
    fs.writeFileSync(mark, theirs)
    const e2 = await refused(sendIt(f, origin, clone).run)
    expect(e2.code).toBe(P.CODE.BUSY)
    expect(e2.message).toContain('names a send on another machine (othermachine, process 4242')
    // the way on needs no hand: the same line when that call has ended, or a new folder
    expect(e2.message).toContain('The mark is not touched. Call the same line again when it has ended there. If its mark stays (a hard end there leaves it, and this machine never takes it over), name a new folder with --clone (the sending goes on there from what the branch holds, and no part is sent twice)')
    expect(e2.message).not.toMatch(/remove|by hand/)
    expect(fs.readFileSync(mark, 'utf8')).toBe(theirs)
  })
})

describe('film-parts: a folder of its own is taken away with all that still arrives in it', () => {
  it('a program that is not gone yet writes into the scratch folder while it is removed: the removal begins again, the call keeps its answer, and nothing stays', async () => {
    const { origin } = await theSending()
    const root = room()
    const scratch = path.join(root, 'scratch')
    // a program of its own that writes files into a folder as fast as it can for 700 ms, or to the system's first no
    const writer = path.join(root, 'writer.mjs')
    fs.writeFileSync(writer, `import fs from 'node:fs'\nimport path from 'node:path'\nconst [dir, done] = process.argv.slice(2)\nconst end = Date.now() + 700\nlet n = 0\ntry {\n  while (Date.now() < end) fs.writeFileSync(path.join(dir, 'late-' + n++), 'x')\n} catch {}\nfs.writeFileSync(done, String(n))\n`)
    const count = path.join(root, 'writer.count')
    let ended: Promise<unknown> = Promise.resolve()
    // the fetch of the head is answered with a refused sign in, and what it "started" goes on writing into its folder
    let fetches = 0
    const git: Git = async (args, o) => {
      if (word(args) !== 'fetch' || ++fetches !== 1) return P.runGit(args, o)
      const pack = path.join(o.gitDir, 'objects', 'pack')
      const child = spawn(process.execPath, [writer, pack, count], { stdio: 'ignore' })
      ended = new Promise((r) => child.once('exit', r))
      for (const end = Date.now() + 20_000; Date.now() < end && !fs.existsSync(path.join(pack, 'late-0')); ) await new Promise((r) => setTimeout(r, 5))
      return gitFails('fatal: Authentication failed for \'https://example.invalid/films.git/\'')
    }
    const t0 = Date.now()
    const e = await refused(P.sums({ repo: origin, branch: BRANCH, scratch, git }))
    const took = Date.now() - t0
    await ended
    // the call's own answer, and not the system's word about a folder that was not empty
    expect(e.code).toBe(P.CODE.ACCESS)
    expect(e.code).toBe(20)
    expect(e.message).toMatch(/^no access to /)
    expect(e.message).not.toMatch(/ENOTEMPTY|could not be taken away/)
    // files did arrive while the folder was being removed, and not one of them is left
    expect(Number(fs.readFileSync(count, 'utf8'))).toBeGreaterThan(1)
    expect(took).toBeLessThan(10_000)
    expect(fs.readdirSync(scratch)).toEqual([])
  })
})

/**
 * A folder that the system will not let go, and the call that lets it go again. Windows does not remove a folder
 * in which a program stands; elsewhere a folder that may not be written in keeps what it holds.
 */
function holdFolder(dir: string): () => Promise<void> {
  if (process.platform === 'win32') {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { cwd: dir, stdio: 'ignore' })
    return async () => {
      const ended = new Promise((r) => child.once('exit', r))
      child.kill()
      await ended
    }
  }
  fs.chmodSync(dir, 0o555)
  return async () => fs.chmodSync(dir, 0o755)
}

describe('film-parts: tidying up never takes the place of a call\'s answer', () => {
  // (a folder cannot be held against the one who may do everything)
  const can = process.platform === 'win32' || process.getuid?.() !== 0

  it.runIf(can)('a scratch folder that the system does not let go stays and is named beside the answer: DONE stays DONE, a refusal keeps its code and its line', async () => {
    const { origin, f } = await theSending()
    const root = room()
    const scratch = path.join(root, 'scratch')
    const name = 'Snow Globe - With Prompt - 3840x2160.mp4'
    const releases: (() => Promise<void>)[] = []
    /** git as it is; after its fetch number `at` the folder that this fetch filled is held */
    const holding = (at: number): Git => {
      let fetches = 0
      return async (args, o) => {
        const r = await P.runGit(args, o)
        if (word(args) === 'fetch' && ++fetches === at) releases.push(holdFolder(path.join(o.gitDir, 'objects')))
        return r
      }
    }
    try {
      // 1. sums proves every part and says DONE; the folder that stayed is named beside it, and it is there
      const r: any = await P.sums({ repo: origin, branch: BRANCH, scratch, git: holding(1), tidyMs: 300 })
      expect(r).toMatchObject({ ok: true, state: 'DONE', parts: 8, partsProven: 8 })
      expect(r.note).toMatch(/^the scratch folder .* could not be taken away: the system says E[A-Z]+ at [a-z]+\. It stays where it is, which costs room and nothing else$/)
      expect(r.leftBehind.length).toBe(1)
      expect(r.note).toContain(r.leftBehind[0])
      expect(fs.existsSync(path.join(r.leftBehind[0], 'tip', 'objects'))).toBe(true)

      // 2. a refusal keeps its own code and its own line; what stayed is said behind it
      const e = await refused(P.sums({ repo: origin, branch: BRANCH, scratch, manifestSha256: '0'.repeat(64), git: holding(1), tidyMs: 300 }))
      expect(e.code).toBe(P.CODE.MANIFEST)
      expect(e.code).toBe(30)
      expect(e.message).toMatch(/^the branch .* holds the manifest [0-9a-f]{64}, not the manifest 0{64} that was named/)
      expect(e.message).toMatch(/No part of it was fetched\. the scratch folder .* could not be taken away: the system says E[A-Z]+ at [a-z]+\./)
      expect((e.more as any).leftBehind.length).toBe(1)

      // 3. join: the film is whole and named, DONE, and the folder that stayed is named beside it
      const out = path.join(root, 'with.mp4')
      const j: any = await P.join({ repo: origin, branch: BRANCH, name, out, scratch, git: holding(1), tidyMs: 300 })
      expect(j).toMatchObject({ ok: true, state: 'DONE', partsFetched: 4 })
      expect(j.note).toMatch(/could not be taken away/)
      expect(fs.readFileSync(out).equals(f.files.get(name)!)).toBe(true)
      expect(fs.readdirSync(root).filter((n) => n.startsWith('with.mp4'))).toEqual(['with.mp4'])

      // 4. the command beside it, in a scratch place where nothing is held: code 0, DONE, and no note
      const c = cli(['sums', '--repo', origin, '--branch', BRANCH, '--scratch', path.join(root, 'scratch-cli')])
      expect(c.code).toBe(0)
      expect(c.last).toMatchObject({ ok: true, state: 'DONE' })
      expect(c.last.note).toBeUndefined()

      // 5. the folder of one part that is not let go: that part counts, and no further part is fetched beside it
      //    (fetches: the head, the manifest, the finished mark, vercel.json, then the parts)
      const out2 = path.join(root, 'again.mp4')
      const w = watched()
      const first = holding(5)
      const e5 = await refused(P.join({ repo: origin, branch: BRANCH, name, out: out2, scratch, git: (args: string[], o: any) => (w.calls.push(args), first(args, o)), tidyMs: 300 }))
      expect(e5.code).toBe(P.CODE.DISK)
      expect(e5.code).toBe(42)
      expect(e5.message).toMatch(/^the folder of one fetched file, .* could not be taken away: the system says E[A-Z]+ at [a-z]+\. It stays where it is, which costs room and nothing else\. No further file is fetched beside it: one part at a time stands in the scratch place\. Nothing that was proven is lost; call the same line again/)
      expect(w.of('fetch').length).toBe(5)
      // the part that was fetched and proven stands in the unfinished file
      expect(fs.readFileSync(`${out2}.unfinished`).equals(f.files.get(name)!.subarray(0, PART))).toBe(true)
      // the system lets go: the same line goes on behind that part
      for (const release of releases.splice(0)) await release()
      const j2: any = await P.join({ repo: origin, branch: BRANCH, name, out: out2, scratch })
      expect(j2).toMatchObject({ ok: true, state: 'DONE', partsResumed: 1, partsFetched: 3 })
      expect(j2.note).toBeUndefined()
      expect(fs.readFileSync(out2).equals(f.files.get(name)!)).toBe(true)
    } finally {
      for (const release of releases) await release()
    }
  })

  it.runIf(can)('send: a git folder of a call that the system does not let go stays and is named beside the answer; the sending goes on to DONE, later calls work in folders of their own, and it goes with the first call after the system lets go', async () => {
    const { root, origin, result } = await sentThree()
    const releases: (() => Promise<void>)[] = []
    /** git as it is; the folder that the fetch of a manifest filled is held, once */
    const holding: Git = async (args, o) => {
      const r = await P.runGit(args, o)
      if (word(args) === 'fetch' && path.basename(o.gitDir) === 'film-parts-read' && !releases.length) releases.push(holdFolder(path.join(o.gitDir, 'objects')))
      return r
    }
    try {
      // a new sending from a parts folder that never saw the one before: its manifest is read from origin, through
      // a small folder inside the git folder of the call
      const second = makeFilm(root, { 'Second Take.mp4': randomBytes(2 * PART + 1) }, 'film-2')
      const clone = path.join(root, 'parts-2')
      const home = path.join(clone, P.SCRATCH_HOME)
      const r: any = await sendIt(second, origin, clone, { git: holding, tidyMs: 300 }).run
      expect(releases.length).toBe(1)
      expect(r).toMatchObject({ ok: true, state: 'DONE', parts: 3, whole: true })
      // the git folder of that call stays, with its record, and is named beside the answer
      const left = fs.readdirSync(home).filter((n) => !n.endsWith('.owner'))
      expect(left.length).toBe(1)
      const stays = [left[0], `${left[0]}.owner`]
      expect(fs.readdirSync(home).sort()).toEqual(stays)
      expect(r.note).toMatch(/^the git folder of this call .* could not be taken away: the system says E[A-Z]+ at [a-z]+\. It stays where it is, which costs room and nothing else$/)
      expect(r.leftBehind).toEqual([path.join(home, left[0])])
      expect(g(origin, ['merge-base', '--is-ancestor', result.head, r.head])).toBe('')
      expect(await P.sums({ repo: origin, branch: BRANCH })).toMatchObject({ ok: true, state: 'DONE', parts: 3 })
      // the same line again works in a git folder of its own: nothing is sent, DONE, no note; the held one stays
      const again: any = await sendIt(second, origin, clone, { tidyMs: 300 }).run
      expect(again).toMatchObject({ ok: true, state: 'DONE', sent: { pushes: 0 }, leftoversRemoved: 0 })
      expect(again.note).toBeUndefined()
      expect(fs.readdirSync(home).sort()).toEqual(stays)
      // a third sending from that parts folder reads the manifest that stands on the branch through a fresh folder
      // in its own git folder: the held one is in nobody's way
      const third = makeFilm(root, { 'Third Take.mp4': randomBytes(PART + 7) }, 'film-3')
      const r3: any = await sendIt(third, origin, clone, { tidyMs: 300 }).run
      expect(r3).toMatchObject({ ok: true, state: 'DONE', parts: 2, whole: true, leftoversRemoved: 0 })
      expect(r3.note).toBeUndefined()
      expect(fs.readdirSync(home).sort()).toEqual(stays)
      // the system lets go: the next call takes that folder away by its record, and says so
      for (const release of releases.splice(0)) await release()
      const s4 = sendIt(third, origin, clone)
      expect(await s4.run).toMatchObject({ ok: true, state: 'DONE', sent: { pushes: 0 }, leftoversRemoved: 1 })
      expect(s4.lines).toContain(`1 git folder that an earlier call left in ${clone} was taken away`)
      expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])

      // WITHIN ONE CALL that small folder is needed a second time when the branch moved under the call: the
      // manifest is read again, through a fresh one. Where the first is still held the call ends with code 42 and
      // sends nothing, and the same line again works in a git folder of its own
      const fourth = makeFilm(root, { 'Fourth Take.mp4': randomBytes(PART + 9) }, 'film-4')
      const clone4 = path.join(root, 'parts-4')
      const head = headOf(origin)
      let pushes = 0
      const moved: Git = async (args, o) => {
        // (the first push is answered as origin answers when the branch moved meanwhile)
        if (word(args) === 'push' && ++pushes === 1) return gitFails(' ! [rejected]        the commit -> film/4k-parts (fetch first)')
        return holding(args, o)
      }
      const e = await refused(sendIt(fourth, origin, clone4, { git: moved, tidyMs: 300 }).run)
      expect(releases.length).toBe(1)
      expect(e.code).toBe(P.CODE.DISK)
      expect(e.code).toBe(42)
      expect(e.message).toMatch(/film-parts-read could not be taken away: the system says E[A-Z]+ at [a-z]+\. .*An earlier look of this call left it, and the manifest that stands on film\/4k-parts must be read through a fresh one: nothing is sent\. Call the same line again: it works in a git folder of its own/)
      expect(pushes).toBe(1)
      expect(headOf(origin)).toBe(head)
      // the same line again, while the system still holds that folder: DONE
      const r4: any = await sendIt(fourth, origin, clone4, { tidyMs: 300 }).run
      expect(r4).toMatchObject({ ok: true, state: 'DONE', parts: 2, whole: true })
      expect(r4.note).toBeUndefined()
      for (const release of releases.splice(0)) await release()
      expect(await sendIt(fourth, origin, clone4).run).toMatchObject({ ok: true, state: 'DONE', sent: { pushes: 0 }, leftoversRemoved: 1 })
      expect(fs.readdirSync(clone4)).toEqual(['film-parts.json'])
    } finally {
      for (const release of releases) await release()
    }
  })
})

/**
 * A program for git to start (as an alias of git, through git's own sh): it starts one more of itself, says
 * "ready" when that one stands, and waits. The one it started does not go when it is asked to. `within` the
 * call's group it writes to the disk without a pause, so that the system lets it go only between two of its
 * writes; `apart` from the group it only holds the pipes of the call. `left`: it stands apart in the same way, and
 * the program that started it ends by itself when it has said "ready": git has ended then, and its pipes are held.
 */
const stage = (root: string, how: 'within' | 'apart' | 'left') => {
  const dir = path.join(root, how)
  fs.mkdirSync(dir)
  const script = path.join(root, 'hold.mjs')
  fs.writeFileSync(
    script,
    [
      `import { spawn } from 'node:child_process'`,
      `import fs from 'node:fs'`,
      `import path from 'node:path'`,
      WHOLE,
      `const [dir, how, role] = process.argv.slice(2)`,
      `if (role === 'inner') {`,
      `  for (const s of ['SIGTERM', 'SIGHUP', 'SIGINT']) process.on(s, () => {})`,
      `  const fd = fs.openSync(path.join(dir, 'busy'), 'w')`,
      `  const block = Buffer.alloc(32 * 1024 * 1024, 1)`,
      `  whole(path.join(dir, 'inner.pid'), String(process.pid))`,
      `  if (how !== 'within') setTimeout(() => process.exit(0), 120000)`,
      `  else`,
      `    for (const until = Date.now() + 120000; Date.now() < until; ) {`,
      `      fs.writeSync(fd, block, 0, block.length, 0)`,
      `      fs.fsyncSync(fd)`,
      `    }`,
      `} else {`,
      `  spawn(process.execPath, [process.argv[1], dir, how, 'inner'], { stdio: ['ignore', 'inherit', 'inherit'], detached: how !== 'within' })`,
      `  whole(path.join(dir, 'outer.pid'), String(process.pid))`,
      `  const wait = setInterval(() => {`,
      `    if (!fs.existsSync(path.join(dir, 'inner.pid'))) return`,
      `    clearInterval(wait)`,
      `    process.stderr.write('ready\\n', () => how === 'left' && process.exit(0))`,
      `  }, 20)`,
      `  setTimeout(() => process.exit(0), 120000)`,
      `}`,
      '',
    ].join('\n'),
  )
  const unix = (p: string) => p.replace(/\\/g, '/')
  /** Whether one of the two stands: its file holds its number (see numberIn). */
  const stands = (who: string) => numberIn(path.join(dir, `${who}.pid`)) !== null
  /** The number of one of the two. Where its file holds none, that is said: no number is made up for it. */
  const pid = (who: string): number => {
    const n = numberIn(path.join(dir, `${who}.pid`))
    if (n === null) throw new Error(`the stage ${how}: the file of ${who} holds no number of a program`)
    return n
  }
  /**
   * (POSIX) A PATH on which the name git gives this program itself: for a call that is to start the program of the
   * stage and nothing else, whatever the name git gives on the machine (see the test that asks for it).
   */
  const inGitsPlace = () => {
    const bin = path.join(root, `${how}-in-gits-place`)
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\nexec "${process.execPath}" "${script}" "${dir}" ${how}\n`, { mode: 0o755 })
    return { PATH: `${bin}${path.delimiter}${process.env.PATH ?? ''}` }
  }
  return { args: ['-c', `alias.hold=!"${unix(process.execPath)}" "${unix(script)}" "${unix(dir)}" ${how}`, 'hold'], pid, stands, inGitsPlace }
}

describe('film-parts: the tests take the number of a program from a file only where it is whole', () => {
  it('an empty file is no number, nothing is ended by 0 or by a group, and the programs that stand in give a file its name only with the whole number in it', async () => {
    const root = room()
    const file = path.join(root, 'n.pid')
    // no file; a file as it is in the moment it is made (empty: Number('') is 0); and what else is no number of a program
    expect(numberIn(file)).toBe(null)
    for (const text of ['', '0', '1', '-4321', '4321\n', ' 4321', '43 21', '4.5', '0x10', '1e3', '04321', '99999999999999999999', 'NaN']) {
      fs.writeFileSync(file, text)
      expect([text, numberIn(file)]).toEqual([text, null])
    }
    fs.writeFileSync(file, '4321')
    expect(numberIn(file)).toBe(4321)

    // the stage: one of its two stands when its file holds its number, not when the file is there; no number is made up
    const s = stage(root, 'apart')
    for (const who of ['outer', 'inner']) {
      expect(s.stands(who)).toBe(false)
      expect(() => s.pid(who)).toThrow(/holds no number of a program/)
      fs.writeFileSync(path.join(root, 'apart', `${who}.pid`), '')
      expect(s.stands(who)).toBe(false)
      expect(() => s.pid(who)).toThrow(/holds no number of a program/)
      fs.rmSync(path.join(root, 'apart', `${who}.pid`))
    }
    // and the hook of the stand in for GitHub: the same
    const origin = path.join(root, 'origin')
    fs.mkdirSync(origin)
    expect(hookPid(origin)).toBe(null)
    fs.writeFileSync(path.join(origin, 'hook.pid'), '')
    expect(hookPid(origin)).toBe(null)
    fs.rmSync(path.join(origin, 'hook.pid'))

    // nothing is sent for what is no number of a program: 0 is the sender's own group, a number below 0 a group
    const sent: [number, string][] = []
    const note = (pid: number, name: string) => void sent.push([pid, name])
    for (const n of [0, -0, 1, -1, -4321, NaN, Infinity, -Infinity, 4321.5, 2 ** 53]) endNow(n, note)
    expect(sent).toEqual([])
    endNow(4321, note)
    expect(sent).toEqual([[4321, 'SIGKILL']])

    // the programs themselves, as they are started: each gives its file its name in one step. In that step nothing
    // is under the name yet, and what gets the name is the whole number (a look into each of them, as it runs)
    const renames = path.join(root, 'renames')
    const look = path.join(root, 'look.cjs')
    fs.writeFileSync(
      look,
      [
        `const fs = require('node:fs')`,
        `const path = require('node:path')`,
        `const rename = fs.renameSync`,
        `fs.renameSync = (from, to) => {`,
        `  fs.appendFileSync(process.env.RENAMES, JSON.stringify({ name: path.basename(to), there: fs.existsSync(to), text: fs.readFileSync(from, 'utf8') }) + '\\n')`,
        `  return rename(from, to)`,
        `}`,
        '',
      ].join('\n'),
    )
    const looked = () => (fs.existsSync(renames) ? fs.readFileSync(renames, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
    const until = async (what: () => boolean, ms: number) => {
      for (const end = Date.now() + ms; Date.now() < end && !what(); ) await new Promise((r) => setTimeout(r, 20))
      return what()
    }
    const env = { ...process.env, RENAMES: renames }
    const script = path.join(root, 'hold.mjs')
    const pids: number[] = []
    // (the one that is started by the other, by itself; the other, which ends when the one it started stands; the hook)
    const inner = spawn(process.execPath, ['--require', look, script, path.join(root, 'apart'), 'apart', 'inner'], { stdio: 'ignore', env })
    const l = stage(root, 'left')
    const outer = spawn(process.execPath, ['--require', look, script, path.join(root, 'left'), 'left'], { stdio: 'ignore', env })
    const outerEnded = new Promise((r) => outer.once('exit', (code) => r(code)))
    holdPushes(origin, 0, 3)
    const hook = spawn(process.execPath, ['--require', look, path.join('hooks', 'hold.mjs')], { cwd: origin, stdio: 'ignore', env })
    const hookEnded = new Promise((r) => hook.once('exit', (code) => r(code)))
    try {
      expect(await until(() => s.stands('inner') && l.stands('outer') && l.stands('inner') && hookPid(origin) !== null, 30000)).toBe(true)
      pids.push(l.pid('inner'))
      expect(s.pid('inner')).toBe(inner.pid)
      expect(l.pid('outer')).toBe(outer.pid)
      expect(hookPid(origin)).toBe(hook.pid)
      expect(await outerEnded).toBe(0)
      expect(await hookEnded).toBe(3)
      for (const [name, pid] of [['inner.pid', inner.pid], ['outer.pid', outer.pid], ['hook.pid', hook.pid]] as const) {
        // (one step where the system does not refuse it, more where it does for a moment: each found the same)
        const steps = looked().filter((r) => r.name === name)
        expect(steps.length).toBeGreaterThanOrEqual(1)
        expect(steps).toEqual(steps.map(() => ({ name, there: false, text: String(pid) })))
      }
      // nothing is left beside the names
      for (const dir of [path.join(root, 'apart'), path.join(root, 'left'), origin]) expect(fs.readdirSync(dir).filter((n) => n.endsWith('.part'))).toEqual([])
    } finally {
      inner.kill('SIGKILL')
      outer.kill('SIGKILL')
      hook.kill('SIGKILL')
      // (the one that the other started stands apart from it and from this test: it is ended by its number)
      if (l.stands('inner')) endNow(l.pid('inner'))
    }
    for (const pid of [inner.pid!, ...pids]) expect(await goneWithin(pid, 5000)).toBe(true)
  })

  it('the step that gives the name is tried again with the tool\'s patience where the system refuses it for a moment (Windows); a refusal that lasts, or one of another kind, is thrown on', () => {
    const root = room()
    /** The function of the programs that stand in, on a disk that refuses the step so often, with a clock that notes the waits and waits for none. */
    const onDisk = (refusals: string[]) => {
      const waits: number[] = []
      let tries = 0
      const disk = {
        writeFileSync: fs.writeFileSync,
        renameSync: (from: string, to: string) => {
          tries += 1
          const code = refusals.shift()
          if (code) throw Object.assign(new Error(`${code}: the step that gives the name`), { code })
          fs.renameSync(from, to)
        },
      }
      const clock = { wait: (_held: Int32Array, _at: number, _is: number, ms: number) => void waits.push(ms) }
      const whole: (file: string, text: string) => void = new Function('fs', 'Atomics', `${WHOLE}\nreturn whole`)(disk, clock)
      return { whole, waits, tries: () => tries }
    }
    // not refused: one step, no wait
    const plain = onDisk([])
    plain.whole(path.join(root, 'plain.pid'), '4321')
    expect([plain.tries(), plain.waits, fs.readFileSync(path.join(root, 'plain.pid'), 'utf8')]).toEqual([1, [], '4321'])
    // refused twice, as a scanner does it, and then let go: the name is there with all of its text, after two waits
    const twice = onDisk(['EPERM', 'EBUSY'])
    twice.whole(path.join(root, 'twice.pid'), '4321')
    expect([twice.tries(), twice.waits, fs.readFileSync(path.join(root, 'twice.pid'), 'utf8')]).toEqual([3, P.PATIENCE_MS.slice(0, 2), '4321'])
    expect(fs.existsSync(path.join(root, 'twice.pid.part'))).toBe(false)
    // refused for good: thrown on after the tool's waits, each of them once, and nothing stands under the name
    const forGood = onDisk(Array(20).fill('EACCES'))
    expect(() => forGood.whole(path.join(root, 'for-good.pid'), '4321')).toThrow(/EACCES/)
    expect([forGood.tries(), forGood.waits]).toEqual([P.PATIENCE_MS.length + 1, P.PATIENCE_MS])
    expect(fs.existsSync(path.join(root, 'for-good.pid'))).toBe(false)
    // a refusal of another kind is not one of a moment: thrown on at once
    const other = onDisk(['ENOSPC'])
    expect(() => other.whole(path.join(root, 'other.pid'), '4321')).toThrow(/ENOSPC/)
    expect([other.tries(), other.waits]).toEqual([1, []])
    expect(fs.existsSync(path.join(root, 'other.pid'))).toBe(false)
  })
})

describe('film-parts: a program that was told to end is seen to be gone before its answer is given', () => {
  it('a program that gives no sign is ended with all it started, and the answer comes when all of it is gone: not at the telling', async () => {
    const root = room()
    const s = stage(root, 'within')
    const r: any = await P.runGit(s.args, { stallMs: 4000 })
    // read at once, before anything else can pass: what the call started is gone when its answer is there
    const left = [s.pid('outer'), s.pid('inner')].filter((pid) => !gone(pid))
    expect(r.stderr).toContain('ready')
    expect(r).toMatchObject({ code: -1, stalled: true, timeUp: false })
    expect(left).toEqual([])
    expect(r.endSeen).toBe(true)
    // a program that ends by itself carries no such word
    const plain: any = await P.runGit(['--version'])
    expect(plain.code).toBe(0)
    expect('endSeen' in plain).toBe(false)
  })

  // (Windows ends a tree and knows no group that could be looked at; what stands apart there holds a pipe or is not seen)
  it.runIf(process.platform !== 'win32')('what cannot be seen to be gone is waited for only so long, and then said: the answer does not claim an end it did not see', async () => {
    const root = room()
    const s = stage(root, 'apart')
    const t0 = Date.now()
    const r: any = await P.runGit(s.args, { stallMs: 4000 })
    const took = Date.now() - t0
    const inner = s.pid('inner')
    try {
      expect(r).toMatchObject({ code: -1, stalled: true })
      // the program that stood apart from the call's group lives on and holds the pipe: its end was not seen
      expect(gone(inner)).toBe(false)
      expect(gone(s.pid('outer'))).toBe(true)
      expect(r.endSeen).toBe(false)
      // the wait has its bound: the stall time, then the look for the end, and no more
      expect(took).toBeGreaterThanOrEqual(4000 + P.SEEN_MS)
      expect(took).toBeLessThan(4000 + P.END_MS + P.SEEN_MS + 3000)
    } finally {
      endNow(inner)
    }
    expect(await goneWithin(inner, 3000)).toBe(true)

    // and the words of a call say it: a fetch that was ended and not seen to be gone
    const { origin } = await theSending()
    const unseen: Git = async (args, o) => (word(args) === 'fetch' ? { code: -1, stdout: Buffer.alloc(0), stderr: '', stalled: true, timeUp: false, atWord: false, missing: false, endSeen: false } : P.runGit(args, o))
    const e = await refused(P.sums({ repo: origin, branch: BRANCH, scratch: path.join(root, 'scratch'), git: unseen, tries: 1 }))
    expect(e.code).toBe(P.CODE.FETCH)
    expect(e.message).toContain(`it gave no sign and was ended; whether all that it had started is gone could not be seen within ${P.SEEN_MS / 1000} s`)
    const seen: Git = async (args, o) => (word(args) === 'fetch' ? { code: -1, stdout: Buffer.alloc(0), stderr: '', stalled: true, timeUp: false, atWord: false, missing: false, endSeen: true } : P.runGit(args, o))
    const e2 = await refused(P.sums({ repo: origin, branch: BRANCH, scratch: path.join(root, 'scratch'), git: seen, tries: 1 }))
    expect(e2.message).toContain('it gave no sign and was ended with all that it had started.')
    expect(e2.message).not.toContain('could not be seen')
  })

  it.runIf(process.platform === 'linux')('one that has ended and only waits to be taken off the list counts as gone', async () => {
    // a group of one: its leader is ended, and this process does not take it off the list while it stands in this line
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { detached: true, stdio: 'ignore' })
    const ended = new Promise((r) => child.once('exit', r))
    await new Promise((r) => setTimeout(r, 300))
    expect(P.groupEnded(child.pid!)).toBe(false)
    process.kill(child.pid!, 'SIGKILL')
    const stat = () => fs.readFileSync(`/proc/${child.pid}/stat`, 'utf8')
    const state = (text: string) => text.slice(text.lastIndexOf(')') + 2, text.lastIndexOf(')') + 3)
    for (const end = Date.now() + 5000; Date.now() < end && state(stat()) !== 'Z'; );
    expect(state(stat())).toBe('Z')
    // it still answers a signal, and it is gone all the same
    expect(() => process.kill(-child.pid!, 0)).not.toThrow()
    expect(P.groupEnded(child.pid!)).toBe(true)
    await ended
    expect(P.groupEnded(child.pid!)).toBe(true)
  })
})

describe('film-parts: a program is ended by its number only while that number is its own', () => {
  /** A child as node gives it, for the questions the tool asks of one: its number, and whether and how it has ended. */
  const standIn = (over: { pid?: number; exitCode?: number | null; signalCode?: string | null } = {}) => {
    const child: any = new EventEmitter()
    return Object.assign(child, { pid: 4242, exitCode: null, signalCode: null, told: 0, kill: () => ((child.told += 1), true) }, over)
  }
  /** Windows' taskkill, stood in for: it notes the number it is handed and is through a moment later. */
  const taskkill = () => {
    const asked: number[] = []
    const kill = (pid: number) => {
      asked.push(pid)
      const k: any = new EventEmitter()
      k.unref = () => {}
      setTimeout(() => k.emit('exit', 0), 5)
      return k
    }
    return { asked, kill }
  }

  it('knows of a child whether it still runs: only so long is its number its own', async () => {
    expect(P.stillRuns(standIn())).toBe(true)
    expect(P.stillRuns(standIn({ exitCode: 0 }))).toBe(false)
    expect(P.stillRuns(standIn({ exitCode: 128 }))).toBe(false)
    expect(P.stillRuns(standIn({ signalCode: 'SIGKILL' }))).toBe(false)
    // one that never started has no number at all
    expect(P.stillRuns(standIn({ pid: undefined }))).toBe(false)
    // and a real one: while it runs, and from the moment node has seen its end
    const child = spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] })
    expect(P.stillRuns(child)).toBe(true)
    const ended = new Promise((r) => child.once('exit', () => r(P.stillRuns(child))))
    child.stdin!.end()
    expect(await ended).toBe(false)
  })

  it('taskkill is handed the number of a child that runs, and never the number of one that has ended', async () => {
    const { asked, kill } = taskkill()
    const runs = standIn({ pid: 1111 })
    await new Promise<void>((r) => P.endTree(runs, r, 'win32', kill))
    expect(asked).toEqual([1111])
    // one that has ended by itself, by a code or by a signal: its number may be another program's by now. The
    // call goes on at once all the same, and node's own hold on the child is asked as before (it does nothing then)
    for (const ended of [standIn({ pid: 2222, exitCode: 0 }), standIn({ pid: 3333, exitCode: 1 }), standIn({ pid: 4444, signalCode: 'SIGTERM' })]) {
      const t0 = Date.now()
      await new Promise<void>((r) => P.endTree(ended, r, 'win32', kill))
      expect(Date.now() - t0).toBeLessThan(P.END_MS / 2)
      expect(ended.told).toBe(1)
    }
    expect(asked).toEqual([1111])
    // (one without a number is not handed to it either)
    await new Promise<void>((r) => P.endTree(standIn({ pid: undefined }), r, 'win32', kill))
    expect(asked).toEqual([1111])
  })

  it('a call that is ended from outside hands taskkill the programs that run, and not one that has ended while its pipe is still held', async () => {
    const root = room()
    const { asked, kill } = taskkill()
    const until = async (what: () => boolean, ms: number) => {
      for (const end = Date.now() + ms; Date.now() < end && !what(); ) await new Promise((r) => setTimeout(r, 20))
      return what()
    }
    // one that runs: its number is handed over (the stand-in ends nothing: the run is ended a little later, for
    // want of a sign, by the tool itself)
    const a = stage(root, 'within')
    const running: Promise<any> = P.runGit(a.args, { stallMs: 3000 })
    expect(await until(() => a.stands('outer') && a.stands('inner'), 20000)).toBe(true)
    P.endAll('win32', kill)
    expect(asked.length).toBe(1)
    expect(gone(asked[0])).toBe(false)
    expect(await running).toMatchObject({ code: -1, stalled: true })

    // one that has ended by itself, while a program that stands apart holds its pipes: the run is not answered
    // yet, and it is still on the tool's list. Its number is not handed over.
    // THE NAME git DOES NOT GIVE GIT ALONE ON EVERY MACHINE (see the last test of this group). This half took for
    // granted that what the call started has ended a moment after the program of the stage. On the hosted Linux
    // machine the name git gives a script of the host, and that script stays for a second more while its pipes
    // are held. MEASURED there: node saw the end of what the call started 1007 to 1015 ms after the program of
    // the stage was gone (6 rounds, the machine quiet) and 1039 to 1177 ms after it (150 rounds, the machine
    // busy); with that program in git's place, 0 to 4 ms before the look that found it gone (153 rounds, quiet
    // and busy). The half asks 1000 ms after the stage's end, so it passed by 15 to 40 ms where the machine was
    // quiet, and failed once in a whole run of the suite and every time on the busy machine: the number of a
    // program that still ran was handed over, as it must be. So on POSIX the program of the stage stands in
    // git's place here too, by a PATH of the call's own. Windows gives git, or its small starter, which ends
    // with it.
    const b = stage(root, 'left')
    const waiting: Promise<any> = P.runGit(b.args, { stallMs: 30000, ...(process.platform === 'win32' ? {} : { env: b.inGitsPlace() }) })
    expect(await until(() => b.stands('outer') && b.stands('inner'), 20000)).toBe(true)
    const inner = b.pid('inner')
    try {
      expect(await goneWithin(b.pid('outer'), 10000)).toBe(true)
      // what the call started has ended by now; for END_MS from its end the tool waits for the pipes
      await new Promise((r) => setTimeout(r, P.END_MS / 2))
      P.endAll('win32', kill)
      expect(asked.length).toBe(1)
      const r = await waiting
      // it had ended by itself and well (code 0); the end of what holds its pipes was not seen, and it is there
      expect(r).toMatchObject({ code: 0, stalled: false, timeUp: false, endSeen: false })
      expect(r.stderr).toContain('ready')
      expect(gone(inner)).toBe(false)
    } finally {
      endNow(inner)
    }
    expect(await goneWithin(inner, 5000)).toBe(true)
  })

  /**
   * A program of its own that uses the library as the tool does: it starts git through it, and when git and what
   * git started stand, it ends by itself with code 7 and tells nothing to end (code 9 where they never stand).
   * `as-on-windows`: in the moment before its end it takes the system's name to be Windows', so that what the
   * library does at the end of a tool there is done where no Windows is.
   */
  const endsByItself = (root: string) => {
    const script = path.join(root, 'ends.mjs')
    fs.writeFileSync(
      script,
      [
        `import fs from 'node:fs'`,
        `import path from 'node:path'`,
        `import * as P from ${JSON.stringify(pathToFileURL(LIB).href)}`,
        `const [args, dir, how] = process.argv.slice(2)`,
        `const stands = (who) => {`,
        `  try {`,
        `    return /^[1-9][0-9]*$/.test(fs.readFileSync(path.join(dir, who + '.pid'), 'utf8'))`,
        `  } catch {`,
        `    return false`,
        `  }`,
        `}`,
        `P.runGit(JSON.parse(args), { stallMs: 100000 })`,
        `const wait = setInterval(() => {`,
        `  if (!stands('outer') || !stands('inner')) return`,
        `  clearInterval(wait)`,
        `  if (how === 'as-on-windows') Object.defineProperty(process, 'platform', { value: 'win32' })`,
        `  process.exit(7)`,
        `}, 20)`,
        `setTimeout(() => process.exit(9), 60000)`,
        '',
      ].join('\n'),
    )
    return script
  }
  /** The group a program stands in, where the system says it in a file (Linux); null elsewhere. */
  const groupOf = (pid: number): number | null => {
    try {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'latin1')
      return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[2])
    } catch {
      return null
    }
  }

  it.runIf(process.platform !== 'win32')('at its own end the tool ends what still runs in the way of the system it runs on: the code of the exit is not taken for the name of a system', async () => {
    const root = room()
    const s = stage(root, 'apart')
    // Windows' taskkill, stood in for where the library looks for it: it notes the words it is handed and ends nothing
    const said = path.join(root, 'taskkill-said')
    fs.mkdirSync(path.join(root, 'System32'))
    fs.writeFileSync(path.join(root, 'System32', 'taskkill.exe'), `#!/bin/sh\nprintf '%s\\n' "$@" > "$TASKKILL_SAID.part" && mv "$TASKKILL_SAID.part" "$TASKKILL_SAID"\n`, { mode: 0o755 })
    const child = spawn(process.execPath, [endsByItself(root), JSON.stringify(s.args), path.join(root, 'apart'), 'as-on-windows'], { stdio: 'ignore', env: { ...process.env, SystemRoot: root, TASKKILL_SAID: said } })
    const pids: number[] = []
    try {
      expect(await new Promise((r) => child.once('exit', (code) => r(code)))).toBe(7)
      pids.push(s.pid('outer'), s.pid('inner'))
      for (const end = Date.now() + 10_000; Date.now() < end && !fs.existsSync(said); ) await new Promise((r) => setTimeout(r, 20))
      expect(fs.existsSync(said)).toBe(true)
      // one number, with all that the program of that number started (/T), and the end that cannot be refused (/F)
      const words = fs.readFileSync(said, 'utf8').split('\n')
      expect([words[0], ...words.slice(2)]).toEqual(['/pid', '/T', '/F', ''])
      expect(words[1]).toMatch(/^[1-9][0-9]*$/)
      const git = Number(words[1])
      pids.push(git)
      // the number is git's: its program runs, and where the system says so, it leads the group of what git started
      expect(gone(git)).toBe(false)
      const group = groupOf(pids[0])
      if (group !== null) expect(group).toBe(git)
      // and no signal was sent, as it is on the systems that have them: the stand-in ends nothing, and all still runs
      expect(gone(pids[0])).toBe(false)
      expect(gone(pids[1])).toBe(false)
    } finally {
      child.kill('SIGKILL')
      for (const pid of pids) endNow(pid)
    }
    for (const pid of pids) expect(await goneWithin(pid, 5000)).toBe(true)
  })

  it.runIf(process.platform !== 'win32')('at its own end on Windows the tool waits for taskkill: what taskkill has to do is done when the tool is gone', async () => {
    const root = room()
    const s = stage(root, 'apart')
    // Windows' taskkill, stood in for where the library looks for it. It takes its time, as the real one does
    // (some 70 ms on a hosted machine, 300 ms here), and then notes the words it was handed. It ends nothing
    const said = path.join(root, 'taskkill-said')
    fs.mkdirSync(path.join(root, 'System32'))
    fs.writeFileSync(
      path.join(root, 'taskkill.mjs'),
      [
        `import fs from 'node:fs'`,
        `setTimeout(() => {`,
        `  fs.writeFileSync(process.env.TASKKILL_SAID + '.part', JSON.stringify(process.argv.slice(2)))`,
        `  fs.renameSync(process.env.TASKKILL_SAID + '.part', process.env.TASKKILL_SAID)`,
        `}, 300)`,
        '',
      ].join('\n'),
    )
    fs.writeFileSync(path.join(root, 'System32', 'taskkill.exe'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(root, 'taskkill.mjs')}" "$@"\n`, { mode: 0o755 })
    const child = spawn(process.execPath, [endsByItself(root), JSON.stringify(s.args), path.join(root, 'apart'), 'as-on-windows'], { stdio: 'ignore', env: { ...process.env, SystemRoot: root, TASKKILL_SAID: said } })
    const pids: number[] = []
    try {
      // read in the moment the tool's end is seen, before anything else can pass
      const done = await new Promise((r) => child.once('exit', () => r(fs.existsSync(said))))
      pids.push(s.pid('outer'), s.pid('inner'))
      expect(child.exitCode).toBe(7)
      expect(done).toBe(true)
      const words: string[] = JSON.parse(fs.readFileSync(said, 'utf8'))
      expect([words[0], ...words.slice(2)]).toEqual(['/pid', '/T', '/F'])
      expect(words[1]).toMatch(/^[1-9][0-9]*$/)
      pids.push(Number(words[1]))
    } finally {
      child.kill('SIGKILL')
      for (const pid of pids) endNow(pid)
    }
    for (const pid of pids) expect(await goneWithin(pid, 5000)).toBe(true)
  })

  // (on Windows this is the real thing: the tool's own end, Windows' own taskkill, and programs that do not go by
  // themselves. Elsewhere the group is signalled)
  it('a tool that ends by itself while git still runs takes git with it, and all that git started', async () => {
    const root = room()
    const s = stage(root, 'within')
    const child = spawn(process.execPath, [endsByItself(root), JSON.stringify(s.args), path.join(root, 'within'), 'as-it-is'], { stdio: 'ignore' })
    const pids: number[] = []
    try {
      expect(await new Promise((r) => child.once('exit', (code) => r(code)))).toBe(7)
      pids.push(s.pid('outer'), s.pid('inner'))
      // (the one that git started does not go when it is asked to, and writes to the disk without a pause: see stage)
      for (const pid of pids) expect(await goneWithin(pid, 15_000)).toBe(true)
    } finally {
      child.kill('SIGKILL')
      for (const pid of pids) endNow(pid)
    }
  })

  it('a group that was found empty after its leader has ended is not signalled by its number again; of a leader that runs, that word is not believed', async () => {
    const nothing = () => Object.assign(new Error('kill ESRCH'), { code: 'ESRCH' })
    // (the numbers are such as no system hands out: nothing real can be meant by them, whoever is asked)
    const [A, B, C] = [2147485555, 2147486666, 2147487777]
    const note = (answer: 'nothing' | 'there') => {
      const sent: [number, string | number][] = []
      const send = (pid: number, name: string | number) => {
        sent.push([pid, name])
        if (answer === 'nothing') throw nothing()
      }
      return { sent, send }
    }
    // the leader has ended and the system says that nothing of its group is left: that question was the last
    const empty = note('nothing')
    const ended = standIn({ pid: A, exitCode: 0 })
    await new Promise<void>((r) => P.endTree(ended, r, 'linux', undefined, empty.send))
    expect(empty.sent).toEqual([[-A, 'SIGTERM']])
    await new Promise<void>((r) => P.endTree(ended, r, 'linux', undefined, empty.send))
    expect(empty.sent).toEqual([[-A, 'SIGTERM']])
    // the leader has ended and something of its group is left: it is told to end and then ended, as before, each time
    const held = note('there')
    const gone2 = standIn({ pid: B, signalCode: 'SIGTERM' })
    await new Promise<void>((r) => P.endTree(gone2, r, 'linux', undefined, held.send))
    await new Promise<void>((r) => P.endTree(gone2, r, 'linux', undefined, held.send))
    expect(held.sent).toEqual([[-B, 'SIGTERM'], [-B, 'SIGKILL'], [-B, 'SIGTERM'], [-B, 'SIGKILL']])
    // a leader that still runs holds its number. If the system says of it that nothing is there, that is not
    // taken for the end of its group: the signal that follows its end is sent
    const early = note('nothing')
    const runs = standIn({ pid: C })
    const through = new Promise<void>((r) => P.endTree(runs, r, 'linux', undefined, early.send))
    expect(early.sent).toEqual([[-C, 'SIGTERM']])
    runs.exitCode = 0
    runs.emit('exit', 0, null)
    await through
    expect(early.sent).toEqual([[-C, 'SIGTERM'], [-C, 'SIGKILL']])
    // and that one, after its end, was the last
    await new Promise<void>((r) => P.endTree(runs, r, 'linux', undefined, early.send))
    expect(early.sent).toEqual([[-C, 'SIGTERM'], [-C, 'SIGKILL']])
  })

  // THE NAME git DOES NOT GIVE GIT ALONE ON EVERY MACHINE. On the hosted Linux machine it gives a script of the
  // host: that starts the real git and, at its own end, one more program, which leaves the group a moment later.
  // MEASURED there with the machine busy (six such calls at a time beside six busy loops, four processors): at 210
  // of 900 ends something of the group was still there, for 4 to 68 ms more. This test took the name for git and
  // failed once in a whole run of the suite, and 8 times in 32 on the busy machine. The tool had done what it says
  // of a group that is not empty at that look: it ended it once, END_MS later, and the system said that nothing
  // was there. So the program of the stage stands in git's place here, by a PATH of the call's own: the group is
  // its own, and is empty when it has ended. That the call started this program and no other shows in the number:
  // the group that was looked at is the one this program led.
  it.runIf(process.platform !== 'win32')('a program in git\'s place that has ended by itself with nothing of its group left: the look at its end is the last use of its number', async () => {
    const root = room()
    const s = stage(root, 'left')
    const spy = vi.spyOn(process, 'kill')
    let inner = 0
    try {
      const r: any = await P.runGit(s.args, { stallMs: 30000, env: s.inGitsPlace() })
      // every signal this process sent to a group, in its order, and whether the system said that nothing is there
      const byNumber = spy.mock.calls.map(([pid, name], i) => ({ pid: Number(pid), name, nothing: spy.mock.results[i].type === 'throw' })).filter((c) => c.pid < 0)
      inner = s.pid('inner')
      expect(r).toMatchObject({ code: 0, stalled: false, endSeen: false })
      expect(r.stderr).toBe('ready\n')
      expect(gone(inner)).toBe(false)
      // one look when its end was seen: its group was empty. END_MS later, with its pipes still held by the
      // program that stands apart, nothing is ended by that number and nothing is looked for by it
      expect(byNumber.map((c) => [c.pid, c.name, c.nothing])).toEqual([[-s.pid('outer'), 0, true]])
    } finally {
      spy.mockRestore()
      endNow(inner)
    }
    expect(await goneWithin(inner, 5000)).toBe(true)
  })
})

describe('film-parts: a mark changes hands under the right to it inside a parts folder that carries the mark, and nowhere else', () => {
  // processes of this machine by their numbers: one that is there, two that have ended
  const LIVING = 2147480001
  const GONE = 2147480002
  const GONE2 = 2147480003
  const line = (pid: number, host = P.HOST) => `${host} ${pid} 2026-12-02T22:54:00.000Z\n`
  const alive = (pid: number) => pid === LIVING
  /** What stands at a name, so that a touch of any kind shows: its bytes, the file it is, its names, and when it last changed. */
  const seen = (p: string) => {
    const st = fs.lstatSync(p, { bigint: true })
    return { text: st.isFile() ? fs.readFileSync(p, 'utf8') : null, ino: st.ino, nlink: st.nlink, ctimeNs: st.ctimeNs, mtimeNs: st.mtimeNs }
  }
  /** A target in a folder of its own, and what stands beside it. */
  const target = (root: string, folder: string) => {
    fs.mkdirSync(path.join(root, folder))
    const out = path.join(root, folder, 'with.mp4')
    return { out, mark: `${out}.unfinished.lock`, beside: () => fs.readdirSync(path.join(root, folder)).sort() }
  }
  /** A parts folder that carries the tool's mark, the name of the mark of a send at work in it, and what it holds. */
  const parts = (root: string, folder: string) => {
    const clone = path.join(root, folder)
    fs.mkdirSync(clone)
    fs.writeFileSync(path.join(clone, 'film-parts.json'), P.PARTS_FOLDER_MARK)
    return { clone, mark: path.join(clone, 'film-parts.at-work'), inside: () => fs.readdirSync(clone).sort() }
  }
  /** What the line of a refusal says of a mark that a hard end left outside a parts folder (from version 1.4.4 on). */
  const leftThere = (p: string, pid: number, one: string, wayOn: string) =>
    `${p} is what a ${one} of this machine left that was ended hard (process ${pid}, since 2026-12-02T22:54:00.000Z). It lies in no parts folder of this tool, and there this tool takes nothing away that it finds: another's file that came to that name in the same moment would be lost with it. So the mark is not taken over, and nothing of what was left there is touched. To go on, ${wayOn}`
  const ANOTHER_OUT = 'name another file with --out (the join begins there with the first part)'

  it('a mark that another call took over a moment before is not touched: the second call ends with code 39, and the mark was never moved', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const t = parts(root, 'parts')
    fs.writeFileSync(t.mark, line(GONE))
    // between this call's look at the mark and its taking over, another call has taken the mark over (as this tool
    // does it: the old mark taken away, and its own line given the name as a second name)
    let before: ReturnType<typeof seen> | null = null
    const racing = (pid: number) => {
      if (pid === GONE && !before) {
        fs.writeFileSync(path.join(root, 'other'), line(LIVING))
        fs.unlinkSync(t.mark)
        fs.linkSync(path.join(root, 'other'), t.mark)
        fs.unlinkSync(path.join(root, 'other'))
        before = seen(t.mark)
        // (the system's clock for a file's changes is coarse: a touch after this pause shows in it)
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60)
      }
      return pid === LIVING
    }
    const e = await refused(sendIt(f, origin, t.clone, { alive: racing }).run)
    expect(e.code).toBe(P.CODE.BUSY)
    expect(e.code).toBe(39)
    expect(e.message).toContain(`another send is at work in the parts folder ${t.clone} (process ${LIVING} of this machine, since 2026-12-02T22:54:00.000Z)`)
    // the living call's mark: the same file with the same bytes under its one name, not moved away and put back
    expect(before).not.toBe(null)
    expect(seen(t.mark)).toEqual(before)
    expect(t.inside()).toEqual(['film-parts.at-work', 'film-parts.json'])
    expect(headOf(origin)).toBe(null)
  })

  it('inside a parts folder that carries the mark, what a hard end left is taken over, with the right that the same hard end left, and nothing of it stays', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    // 1. a call was ended hard while it took a mark over: the mark and the right to it stand, both of processes that are gone
    const t1 = parts(root, 'one')
    fs.writeFileSync(t1.mark, line(GONE))
    fs.writeFileSync(`${t1.mark}.taking`, line(GONE2))
    expect(await sendIt(f, origin, t1.clone, { alive }).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    expect(t1.inside()).toEqual(['film-parts.json'])
    // 2. the same one level deeper, and with what a hard end leaves between the two steps of a taking over
    const t2 = parts(root, 'two')
    fs.writeFileSync(t2.mark, line(GONE))
    fs.writeFileSync(`${t2.mark}.taking`, line(GONE2))
    fs.writeFileSync(`${t2.mark}.taking.taking`, line(GONE))
    fs.writeFileSync(`${t2.mark}.${GONE}-0123abcd.new`, line(GONE))
    // files of such a name that are not what this tool leaves stay: another process's line, a living one's, other
    // bytes, and an empty file, whatever number its name says (nobody can tell whose an empty file is)
    const stay = [
      `film-parts.at-work.${GONE}-89abcdef.new`,
      `film-parts.at-work.${LIVING}-89abcdef.new`,
      `film-parts.at-work.${GONE2}-00000000.new`,
      'film-parts.at-work.notes.new',
      `film-parts.at-work.${GONE2}-11111111.new`,
      `film-parts.at-work.${process.pid}-22222222.new`,
    ]
    fs.writeFileSync(path.join(t2.clone, stay[0]), line(GONE2))
    fs.writeFileSync(path.join(t2.clone, stay[1]), line(LIVING))
    fs.writeFileSync(path.join(t2.clone, stay[2]), 'a note\n')
    fs.writeFileSync(path.join(t2.clone, stay[3]), line(GONE))
    fs.writeFileSync(path.join(t2.clone, stay[4]), '')
    fs.writeFileSync(path.join(t2.clone, stay[5]), '')
    expect(await sendIt(f, origin, t2.clone, { alive }).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 0 } })
    expect(t2.inside()).toEqual(['film-parts.json', ...stay].sort())
    expect(stay.map((n) => fs.statSync(path.join(t2.clone, n)).size)).toEqual([line(GONE2).length, line(LIVING).length, 7, line(GONE).length, 0, 0])
    // 3. a right alone, beside a mark that is not there: it is of no use to anybody and goes with the call
    const t3 = parts(root, 'three')
    fs.writeFileSync(`${t3.mark}.taking`, line(GONE))
    expect(await sendIt(f, origin, t3.clone, { alive }).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 0 } })
    expect(t3.inside()).toEqual(['film-parts.json'])
    expect(eachPartOnce(origin)).toBe(8)
  })

  it("beside the target of a join what a hard end left changes no hands (from version 1.4.4 on): the mark, the right to it, the rights one on the other, a line under the mark's other name. Code 39, the very files as they were, the way on as one line, and another file for --out is joined from the first part", async () => {
    const { origin } = await theSending()
    const root = room()
    const o = { repo: origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', scratch: path.join(root, 'scratch'), alive }
    const stays = async (folder: string, lay: (mark: string) => void, at: (mark: string) => string, pid: number) => {
      const t = target(root, folder)
      lay(t.mark)
      const names = t.beside()
      const before = names.map((n) => seen(path.join(root, folder, n)))
      for (const round of [1, 2]) {
        const e = await refused(P.join({ ...o, out: t.out }))
        expect({ folder, round, code: e.code }).toEqual({ folder, round, code: 39 })
        expect(e.code).toBe(P.CODE.BUSY)
        expect(e.way).toBe('new-out')
        expect(cut(e).words).toBe(leftThere(at(t.mark), pid, 'join', ANOTHER_OUT))
        expect(cut(e).next).toBe(oneLine(['node', TOOL, 'join', '--repo', origin, '--branch', BRANCH, '--name', 'Exactly Three Parts.mp4', '--out', path.join(root, folder, 'with.2.mp4'), '--scratch', path.join(root, 'scratch')]))
        expect(e.message).not.toMatch(/remove|by hand/)
        expect(e.more).toMatchObject({ mark: at(t.mark), atWork: { machine: P.HOST, process: pid } })
        // nothing was laid, taken over, moved or taken away: the same names, each the very file with its bytes and its times
        expect(t.beside()).toEqual(names)
        expect(names.map((n) => seen(path.join(root, folder, n)))).toEqual(before)
      }
      // the way on that the line names, taken by the caller itself: another file for --out, joined from the first part
      expect(await P.join({ ...o, out: path.join(root, folder, 'with.2.mp4') })).toMatchObject({ ok: true, state: 'DONE', partsResumed: 0, partsFetched: 3 })
      expect(t.beside()).toEqual([...names, 'with.2.mp4'].sort())
      expect(names.map((n) => seen(path.join(root, folder, n)))).toEqual(before)
    }
    // 1. the mark alone, as a join leaves it that was ended hard in its work
    await stays('alone', (mark) => fs.writeFileSync(mark, line(GONE)), (mark) => mark, GONE)
    // 2. a call of a version before was ended hard while it took a mark over: the mark and the right to it
    await stays(
      'one',
      (mark) => {
        fs.writeFileSync(mark, line(GONE))
        fs.writeFileSync(`${mark}.taking`, line(GONE2))
      },
      (mark) => mark,
      GONE,
    )
    // 3. the same one level deeper, with a line under the mark's other name; and a right that a living call holds changes nothing either
    await stays(
      'two',
      (mark) => {
        fs.writeFileSync(mark, line(GONE))
        fs.writeFileSync(`${mark}.taking`, line(LIVING))
        fs.writeFileSync(`${mark}.taking.taking`, line(GONE))
        fs.writeFileSync(`${mark}.${GONE}-0123abcd.new`, line(GONE))
      },
      (mark) => mark,
      GONE,
    )
    // 4. a right alone, beside a mark that is not there: the call needs that right to make its mark, and ends at it
    await stays('three', (mark) => fs.writeFileSync(`${mark}.taking`, line(GONE2)), (mark) => `${mark}.taking`, GONE2)
    // 5. a line under the mark's other name alone stands in no call's way, and stays where it is
    const t5 = target(root, 'five')
    const other = `${t5.mark}.${GONE}-0123abcd.new`
    fs.writeFileSync(other, line(GONE))
    const asLaid = seen(other)
    expect(await P.join({ ...o, out: t5.out })).toMatchObject({ ok: true, state: 'DONE', partsResumed: 0, partsFetched: 3 })
    expect(t5.beside()).toEqual(['with.mp4', path.basename(other)])
    expect(seen(other)).toEqual(asLaid)
    // 6. and a mark that a living call took over in the moment in which this call looked at the one a hard end
    //    left (a call of a version before 1.4.4 does that) is not touched either: that call is at work, code 39
    const t6 = target(root, 'six')
    fs.writeFileSync(t6.mark, line(GONE))
    let before: ReturnType<typeof seen> | null = null
    const racing = (pid: number) => {
      if (pid === GONE && !before) {
        fs.writeFileSync(path.join(root, 'other'), line(LIVING))
        fs.renameSync(path.join(root, 'other'), t6.mark)
        before = seen(t6.mark)
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60)
      }
      return pid === LIVING
    }
    const e6 = await refused(P.join({ ...o, out: t6.out, alive: racing }))
    expect(e6.code).toBe(39)
    expect(e6.message).toContain(`another join is at work on ${t6.out} (process ${LIVING} of this machine, since 2026-12-02T22:54:00.000Z)`)
    expect(before).not.toBe(null)
    expect(seen(t6.mark)).toEqual(before)
    expect(t6.beside()).toEqual(['with.mp4.unfinished.lock'])
  })

  it("the right in another hand stops the taking over in a parts folder: a living call's, another machine's, a file that is no mark, three hard ends in a row; nothing is touched", async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const untouched = async (folder: string, lay: (mark: string) => void, check: (e: InstanceType<typeof P.PartsError>, mark: string, clone: string) => void) => {
      const t = parts(root, folder)
      fs.writeFileSync(t.mark, line(GONE))
      lay(t.mark)
      const names = t.inside()
      const before = names.map((n) => seen(path.join(t.clone, n)))
      const e = await refused(sendIt(f, origin, t.clone, { alive }).run)
      check(e, t.mark, t.clone)
      expect(t.inside()).toEqual(names)
      expect(names.map((n) => seen(path.join(t.clone, n)))).toEqual(before)
      expect(headOf(origin)).toBe(null)
    }
    // a living call holds the right: it is taking the mark over this moment
    await untouched(
      'living',
      (mark) => fs.writeFileSync(`${mark}.taking`, line(LIVING)),
      (e, mark) => {
        expect(e.code).toBe(39)
        expect(e.message).toContain(`another send takes over the mark of a call that was ended hard, this moment (process ${LIVING} of this machine, since 2026-12-02T22:54:00.000Z); two sends never work in one parts folder`)
        expect(e.message).toContain(`Its mark: ${mark}.taking`)
      },
    )
    // the right of another machine: nobody can see from here whether that call still runs
    await untouched(
      'far',
      (mark) => fs.writeFileSync(`${mark}.taking`, line(GONE, `x${P.HOST}`)),
      (e, mark) => {
        expect(e.code).toBe(39)
        expect(e.message).toContain(`the mark ${mark}.taking names a send on another machine (x${P.HOST}, process ${GONE}`)
      },
    )
    // what stands at the right's name and is no mark of this tool is another's: other bytes, a folder, a file with a second name
    const foreign = (e: InstanceType<typeof P.PartsError>, mark: string) => {
      expect(e.code).toBe(P.CODE.USAGE)
      expect(e.code).toBe(2)
      expect(e.message).toContain(`${mark}.taking is there and is no mark of this tool. It is not touched`)
    }
    await untouched('bytes', (mark) => fs.writeFileSync(`${mark}.taking`, 'a note of somebody\n'), foreign)
    await untouched('folder', (mark) => fs.mkdirSync(`${mark}.taking`), foreign)
    await untouched(
      'named-twice',
      (mark) => {
        fs.writeFileSync(`${mark}.taking`, line(GONE2))
        fs.linkSync(`${mark}.taking`, `${mark}.taking.too`)
      },
      foreign,
    )
    // three calls in a row were ended hard while they took over: the tool goes no deeper and says what stands
    await untouched(
      'deep',
      (mark) => {
        fs.writeFileSync(`${mark}.taking`, line(GONE2))
        fs.writeFileSync(`${mark}.taking.taking`, line(GONE))
        fs.writeFileSync(`${mark}.taking.taking.taking`, line(GONE2))
      },
      (e, mark) => {
        expect(e.code).toBe(39)
        expect(e.message).toContain(`the mark ${mark} was left by a call that was ended hard, and so were 3 calls in a row while they took it over: ${mark}.taking.taking.taking stands. Nothing is touched, and the same line would end here again. To go on, name a new folder with --clone (the sending goes on there from what the branch holds, and no part is sent twice)`)
        expect(e.message).not.toMatch(/remove|by hand/)
      },
    )
  })

  it("inside a parts folder that carries the mark an empty file at a mark's name, older than 10 s, is what a hard end left: the same line takes it over and goes on. So for the mark of a send at work, the right to it, the mark of the sweep in the tool's folder there, and the right to that", async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    const home = path.join(clone, P.SCRATCH_HOME)
    fs.mkdirSync(home, { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(clone, 'film-parts.json'), P.PARTS_FOLDER_MARK)
    // four empty files, a minute old, each at a name where the tool lays a mark in this folder
    const then = new Date(Date.now() - 60_000)
    const empty = [path.join(clone, 'film-parts.at-work'), path.join(clone, 'film-parts.at-work.taking'), path.join(home, 'sweep.lock'), path.join(home, 'sweep.lock.taking')]
    for (const p of empty) {
      fs.writeFileSync(p, '')
      fs.utimesSync(p, then, then)
    }
    // and what the call that was ended hard left in the tool's folder there: its git folder, with the record beside it
    const id = `${P.HOST}-${GONE}-0000000a`
    fs.mkdirSync(path.join(home, id, 'film-parts-read'), { recursive: true })
    fs.writeFileSync(path.join(home, id, 'film-parts-read', 'shallow.lock'), 'half done\n')
    fs.writeFileSync(path.join(home, `${id}.owner`), `${JSON.stringify({ tool: P.NAME, scratch: id, machine: P.HOST, process: GONE, since: '2026-12-02T22:54:00.000Z' })}\n`)
    // THE SAME LINE GOES ON: every part is sent, what the ended call left is taken away under the mark of the
    // sweep, and the marks went with the call that had taken them over
    expect(await sendIt(f, origin, clone, { alive }).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 }, leftoversRemoved: 1 })
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    // and once more by the command, as the PC calls it, with the four empty files alone: code 0, nothing is left
    // to send, and nothing stays
    fs.mkdirSync(home, { mode: 0o700 })
    for (const p of empty) {
      fs.writeFileSync(p, '')
      fs.utimesSync(p, then, then)
    }
    const again = cli(lineOf(f, origin, clone))
    expect(again.err).toBe('')
    expect(again.code).toBe(0)
    expect(again.last).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 0 }, leftoversRemoved: 0 })
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    expect(eachPartOnce(origin)).toBe(8)
  })

  it("everywhere else an empty file at a mark's name is nobody's that the tool can tell, however old it is: beside --out, at the right beside the mark, in the scratch place of join and sums, and in a folder without the mark it stays as it was (there, empty, its time unchanged), and the call ends with a code and with the way on that needs no hand", async () => {
    const { origin } = await theSending()
    const root = room()
    const hourAgo = new Date(Date.now() - 3_600_000)
    /** Somebody's empty file, an hour old, and what the system says of it then. */
    const lay = (p: string) => {
      fs.mkdirSync(path.dirname(p), { recursive: true, mode: 0o700 })
      fs.writeFileSync(p, '')
      fs.utimesSync(p, hourAgo, hourAgo)
      expect(seen(p).text).toBe('')
      return seen(p)
    }
    const nobodys = (p: string, wayOn: string) => `${p} is there and holds nothing. A hard end may have left it in the making of a mark, or it is another's: nobody can tell that from here, so it is not touched. To go on, ${wayOn}`
    const o = { repo: origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', scratch: path.join(root, 'scratch'), alive }

    // 1. BESIDE --out, at the name of the mark of a join at work
    const a = target(root, 'a')
    const asLaid = lay(a.mark)
    for (const round of [1, 2]) {
      const e = await refused(P.join({ ...o, out: a.out }))
      expect({ round, code: e.code }).toEqual({ round, code: 36 })
      expect(e.code).toBe(P.CODE.EXISTS)
      expect(e.way).toBe('new-out')
      expect(cut(e).words).toBe(nobodys(a.mark, 'name another file with --out (the join begins there with the first part)'))
      expect(cut(e).next).toBe(oneLine(['node', TOOL, 'join', '--repo', origin, '--branch', BRANCH, '--name', 'Exactly Three Parts.mp4', '--out', path.join(root, 'a', 'with.2.mp4'), '--scratch', path.join(root, 'scratch')]))
      expect(e.more).toEqual({ mark: a.mark, newOut: path.join(root, 'a', 'with.2.mp4') })
      // still there, still empty, its time unchanged: the very file, not touched in any way; and nothing was laid beside it
      expect(seen(a.mark)).toEqual(asLaid)
      expect(a.beside()).toEqual(['with.mp4.unfinished.lock'])
    }
    // the way on that the line names, taken by the caller itself: another file for --out, joined from the first part
    expect(await P.join({ ...o, out: path.join(root, 'a', 'with-2.mp4') })).toMatchObject({ ok: true, state: 'DONE', partsResumed: 0, partsFetched: 3 })
    expect(a.beside()).toEqual(['with-2.mp4', 'with.mp4.unfinished.lock'])
    expect(seen(a.mark)).toEqual(asLaid)

    // 2. AT THE NAME OF THE RIGHT BESIDE THE MARK (.taking), with no mark there and with the mark that a hard end left
    for (const [folder, mark] of [['b', null], ['c', line(GONE)]] as const) {
      const t = target(root, folder)
      if (mark) fs.writeFileSync(t.mark, mark)
      const right = `${t.mark}.taking`
      const rightAsLaid = lay(right)
      const names = t.beside()
      const before = names.map((n) => seen(path.join(root, folder, n)))
      const e = await refused(P.join({ ...o, out: t.out }))
      // (with no mark there the call needs the right, and ends at it: code 36. Beside a mark that a hard end left
      // it ends at that mark, which stays too from version 1.4.4 on: code 39)
      expect({ folder, code: e.code }).toEqual({ folder, code: mark ? 39 : 36 })
      expect(e.way).toBe('new-out')
      expect(cut(e).words).toBe(mark ? leftThere(t.mark, GONE, 'join', ANOTHER_OUT) : nobodys(right, ANOTHER_OUT))
      expect(seen(right)).toEqual(rightAsLaid)
      // no mark was laid, taken over or moved, and no empty file came to the mark's name
      expect(t.beside()).toEqual(names)
      expect(names.map((n) => seen(path.join(root, folder, n)))).toEqual(before)
    }

    // 3. IN THE SCRATCH PLACE OF JOIN AND SUMS, at the name of the mark of the sweep: the tool's folder there carries no mark of a parts folder
    const place = path.join(root, 'scratch-2')
    const home = path.join(place, P.SCRATCH_HOME)
    const sweep = path.join(home, 'sweep.lock')
    const sweepAsLaid = lay(sweep)
    // (what a call that was ended hard left there, with its record: it stays too, since nothing is taken away without that mark)
    const id = `${P.HOST}-${GONE}-0000000b`
    fs.mkdirSync(path.join(home, id, 'part-000001'), { recursive: true })
    fs.writeFileSync(path.join(home, `${id}.owner`), `${JSON.stringify({ tool: P.NAME, scratch: id, machine: P.HOST, process: GONE, since: '2026-12-02T22:54:00.000Z' })}\n`)
    const inHome = fs.readdirSync(home).sort()
    const d = target(root, 'd')
    const e3 = await refused(P.join({ ...o, out: d.out, scratch: place }))
    expect(e3.code).toBe(42)
    expect(e3.code).toBe(P.CODE.DISK)
    expect(e3.way).toBe('new-scratch')
    expect(cut(e3).words).toBe(nobodys(sweep, 'name another place with --scratch (nothing was fetched)'))
    // (the way on as one line: the same call with a place for --scratch that is not there)
    expect(cut(e3).next).toBe(oneLine(['node', TOOL, 'join', '--repo', origin, '--branch', BRANCH, '--name', 'Exactly Three Parts.mp4', '--out', d.out, '--scratch', path.join(place, 'film-parts-place-2')]))
    expect(e3.more).toEqual({ mark: sweep, newScratch: path.join(place, 'film-parts-place-2') })
    const e4 = await refused(P.sums({ repo: origin, branch: BRANCH, scratch: place, alive }))
    expect(e4.code).toBe(42)
    expect(e4.way).toBe('new-scratch')
    expect(cut(e4).words).toBe(cut(e3).words)
    expect(cut(e4).next).toBe(oneLine(['node', TOOL, 'sums', '--repo', origin, '--branch', BRANCH, '--scratch', path.join(place, 'film-parts-place-2')]))
    expect(e4.more.newScratch).toBe(path.join(place, 'film-parts-place-2'))
    expect(seen(sweep)).toEqual(sweepAsLaid)
    expect(fs.readdirSync(home).sort()).toEqual(inHome)
    expect(d.beside()).toEqual([])
    // the way on, taken by the caller itself: another place
    expect(await P.join({ ...o, out: d.out, scratch: e3.more.newScratch })).toMatchObject({ ok: true, state: 'DONE', partsFetched: 3 })
    expect(fs.readdirSync(place).sort()).toEqual([P.SCRATCH_HOME, 'film-parts-place-2'].sort())
    expect(seen(sweep)).toEqual(sweepAsLaid)

    // 4. IN A FOLDER THAT DOES NOT CARRY THE MARK, at the name of the mark of a send at work: that folder is no
    // parts folder of the tool's, and the call ends before it looks at any mark of a call
    const f = makeFilm(root, { 'One.mp4': randomBytes(2 * PART + 10) })
    const origin2 = makeOrigin(root, 'other.git')
    const folder = path.join(root, 'no parts folder')
    const atWork = path.join(folder, 'film-parts.at-work')
    const atWorkAsLaid = lay(atWork)
    const e5 = await refused(sendIt(f, origin2, folder, { alive }).run)
    expect(e5.code).toBe(2)
    expect(e5.message).toContain(`--clone ${folder} is no parts folder that this tool made (its mark film-parts.json is not there). It is not touched. Name a folder that is not there yet, or an empty one`)
    expect(seen(atWork)).toEqual(atWorkAsLaid)
    expect(fs.readdirSync(folder)).toEqual(['film-parts.at-work'])
    expect(headOf(origin2)).toBe(null)
    // the way on, taken by the caller itself: a folder that is not there yet
    expect(await sendIt(f, origin2, path.join(root, 'parts-2'), { alive }).run).toMatchObject({ ok: true, state: 'DONE', whole: true })
  })

  it("a join's mark that names a number that lives and no hour at which its process began cannot be told from a join at work: code 39, nothing touched, and the line names the way on that needs no hand, another file for --out", async () => {
    const { origin } = await theSending()
    const root = room()
    const t = target(root, 'a')
    fs.writeFileSync(t.mark, line(LIVING))
    const asLaid = seen(t.mark)
    const o = { repo: origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', scratch: path.join(root, 'scratch'), alive }
    for (const round of [1, 2]) {
      const e = await refused(P.join({ ...o, out: t.out }))
      expect({ round, code: e.code }).toEqual({ round, code: 39 })
      expect(e.code).toBe(P.CODE.BUSY)
      expect(e.way).toBe('new-out')
      expect(cut(e).words).toBe(
        `another join is at work on ${t.out} (process ${LIVING} of this machine, since 2026-12-02T22:54:00.000Z); two joins never write one file. Call the same line again when it has ended. What is not certain stays closed: the mark names no hour at which its process began (a version before 1.4.1 wrote it, or a call that could not read its own), so process ${LIVING} cannot be told from the call that wrote the mark. If that process is no join (the system can give the number of a call that was ended hard to another program), name another file with --out: the join begins there with the first part. Its mark: ${t.mark}`,
      )
      expect(e.message).not.toMatch(/by hand|remove/)
      expect(e.more).toEqual({ mark: t.mark, atWork: { machine: P.HOST, process: LIVING, since: '2026-12-02T22:54:00.000Z' }, certain: false, newOut: path.join(root, 'a', 'with.2.mp4') })
      expect(seen(t.mark)).toEqual(asLaid)
      expect(t.beside()).toEqual(['with.mp4.unfinished.lock'])
    }
    // the way on that the line names, taken by the caller itself: another file for --out, joined from the first part
    expect(await P.join({ ...o, out: path.join(root, 'a', 'with-2.mp4') })).toMatchObject({ ok: true, state: 'DONE', partsResumed: 0, partsFetched: 3 })
    expect(seen(t.mark)).toEqual(asLaid)
    expect(t.beside()).toEqual(['with-2.mp4', 'with.mp4.unfinished.lock'])
  })
})

describe("film-parts: the tool's marks are written through to the disk before the work they guard begins", () => {
  // processes of this machine by their numbers: one that is there, two that have ended
  const LIVING = 2147480001
  const GONE = 2147480002
  const GONE2 = 2147480003
  const alive = (pid: number) => pid === LIVING
  const line = (pid: number) => `${P.HOST} ${pid} 2026-12-02T22:54:00.000Z\n`
  /**
   * EVERY STEP ON THE DISK THAT MAKES A FILE NEW, WRITES ONE THROUGH OR GIVES ONE ITS NAME, in the order in which
   * the tool takes them, with the bytes that a file held when it was written through. The names are those inside
   * `dir`; the other name of a file (<name>.<process>-<8 hex>.new) reads "<name> (other name)". "named" is the
   * step that the system refuses where anything stands (a second name for the file); "renamed" is the step that
   * writes over what stands there, which no mark is given its name by.
   */
  const stepsIn = (dir: string) => {
    const real = { open: fs.openSync, close: fs.closeSync, fsync: fs.fsyncSync, rename: fs.renameSync, link: fs.linkSync }
    const steps: string[] = []
    const held = new Map<string, string>()
    const open = new Map<number, string>()
    const named = (p2: fs.PathLike) => {
      const r = path.relative(dir, String(p2)).split(path.sep).join('/')
      return r === '' ? '(the folder)' : r.replace(/\.[0-9]+-[0-9a-f]{8}\.new$/, ' (other name)')
    }
    vi.spyOn(fs, 'openSync').mockImplementation(((p2: fs.PathLike, ...more: unknown[]) => {
      const fd = (real.open as (...a: unknown[]) => number)(p2, ...more)
      open.set(fd, String(p2))
      if (more[0] === 'wx') steps.push(`made ${named(p2)}`)
      return fd
    }) as typeof fs.openSync)
    vi.spyOn(fs, 'closeSync').mockImplementation((fd) => {
      open.delete(fd)
      return real.close(fd)
    })
    vi.spyOn(fs, 'fsyncSync').mockImplementation((fd) => {
      real.fsync(fd)
      const at = open.get(fd) ?? '?'
      if (fs.statSync(at).isFile()) held.set(named(at), fs.readFileSync(at, 'utf8'))
      steps.push(`written through ${named(at)}`)
    })
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      real.rename(from, to)
      steps.push(`renamed ${named(from)} -> ${named(to)}`)
    })
    vi.spyOn(fs, 'linkSync').mockImplementation((from, to) => {
      real.link(from, to)
      steps.push(`named ${named(from)} -> ${named(to)}`)
    })
    return { steps, held }
  }
  /** Whether this system lets a program write a folder through (Linux and macOS do; what this machine answers is printed below). */
  const folders = P.folderThrough(os.tmpdir())
  const withFolder = (list: string[]) => (folders ? list : list.filter((x) => x !== 'written through (the folder)'))

  it('the mark of the parts folder and the mark of a send at work: each is written under another name, written through, and given its name by one step that the system refuses where anything stands, and the folder is written through where the system allows it; nothing is laid at a mark\'s name before that, no mark is renamed to its name, and all of it comes before the record of the git folder of the call is laid', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    const seen = stepsIn(clone)
    let result: any
    try {
      result = await sendIt(f, origin, clone).run
    } finally {
      vi.restoreAllMocks()
    }
    expect(result).toMatchObject({ ok: true, state: 'DONE', whole: true })
    const record = seen.steps.findIndex((x) => x.startsWith(`made ${P.SCRATCH_HOME}/`) && x.endsWith('.owner'))
    expect(record).toBeGreaterThan(0)
    expect(seen.steps.slice(0, record)).toEqual(
      withFolder([
        'made film-parts.json (other name)',
        'written through film-parts.json (other name)',
        'named film-parts.json (other name) -> film-parts.json',
        'written through (the folder)',
        // (the right to the mark; then the line, under its other name. Nothing is laid at the mark's name before the line is whole)
        'made film-parts.at-work.taking',
        'made film-parts.at-work (other name)',
        'written through film-parts.at-work (other name)',
        'named film-parts.at-work (other name) -> film-parts.at-work',
        'written through (the folder)',
        // (under the mark: the mark of the call that takes away what hard ends left, which lives for a moment)
        `made ${P.SCRATCH_HOME}/sweep.lock`,
      ]),
    )
    // what was written through is the whole mark: nothing is added to a file after that step
    expect(seen.held.get('film-parts.json (other name)')).toBe(P.PARTS_FOLDER_MARK)
    const own = P.beganOf(process.pid)
    expect(own).not.toBe(null)
    expect(seen.held.get('film-parts.at-work (other name)')).toMatch(new RegExp(`^${P.HOST} ${process.pid} [0-9TZ:.-]+~${own!.replace(/[.]/g, '[.]')}\\n$`))
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    // in the whole call no mark of the tool was renamed to its name: a renaming writes over what stands there
    expect(seen.steps.filter((x) => x.startsWith('renamed ') && /-> (film-parts\.json|film-parts\.at-work(\.taking)*|.*sweep\.lock(\.taking)*)$/.test(x))).toEqual([])
    expect(seen.steps.filter((x) => x.startsWith('named ') && / -> film-parts\.(json|at-work)$/.test(x))).toEqual(['named film-parts.json (other name) -> film-parts.json', 'named film-parts.at-work (other name) -> film-parts.at-work'])
    console.log(`MEASURED (${process.platform}) the steps of a send on the disk before the record of its git folder: ${seen.steps.slice(0, record).join('; ')}. A folder can ${folders ? '' : 'NOT '}be written through by node on this system`)
  })

  it('the mark of a join at work is written in the same way, before one byte of the film is written', async () => {
    const { origin, f } = await theSending()
    const root = room()
    const name = 'Exactly Three Parts.mp4'
    const out = path.join(root, 'three.mp4')
    const seen = stepsIn(root)
    let result: any
    try {
      result = await P.join({ repo: origin, branch: BRANCH, name, out, scratch: path.join(root, 'scratch') })
    } finally {
      vi.restoreAllMocks()
    }
    expect(result).toMatchObject({ ok: true, state: 'DONE' })
    expect(fs.readFileSync(out).equals(f.files.get(name)!)).toBe(true)
    const mark = seen.steps.indexOf('made three.mp4.unfinished.lock.taking')
    expect(mark).toBeGreaterThanOrEqual(0)
    expect(seen.steps.slice(mark, mark + (folders ? 5 : 4))).toEqual(
      withFolder([
        'made three.mp4.unfinished.lock.taking',
        'made three.mp4.unfinished.lock (other name)',
        'written through three.mp4.unfinished.lock (other name)',
        'named three.mp4.unfinished.lock (other name) -> three.mp4.unfinished.lock',
        'written through (the folder)',
      ]),
    )
    // no name of this join was given by a renaming, which writes over what stands there: not the mark's, not the film's
    expect(seen.steps.filter((x) => x.startsWith('renamed ') && x.includes('three.mp4'))).toEqual([])
    // nothing of the film is laid before that: the unfinished film and its record come after the mark
    expect(seen.steps.slice(0, mark).filter((x) => x.includes('three.mp4'))).toEqual([])
    expect(fs.readdirSync(root).filter((n) => n.startsWith('three.mp4')).sort()).toEqual(['three.mp4'])
  })

  it("a hard end between the two steps of the making of the parts folder's mark leaves the whole mark under its other name and nothing else: the same line goes on in that folder, and what was left is gone", async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const left = (pid: number, hex = '0123abcd') => `film-parts.json.${pid}-${hex}.new`
    // what two calls left that were ended hard there, and what an earlier process with this process's number left
    const clone = path.join(root, 'parts')
    fs.mkdirSync(clone)
    for (const n of [left(GONE), left(GONE2, '89abcdef'), left(process.pid, '00000000')]) fs.writeFileSync(path.join(clone, n), P.PARTS_FOLDER_MARK)
    expect(await sendIt(f, origin, clone, { alive }).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    expect(fs.readFileSync(path.join(clone, 'film-parts.json'), 'utf8')).toBe(P.PARTS_FOLDER_MARK)
    expect(eachPartOnce(origin)).toBe(8)
    // such a file of a process that lives may be one that a call writes this moment: the call goes on, and the file stays
    const living = path.join(root, 'parts-living')
    fs.mkdirSync(living)
    fs.writeFileSync(path.join(living, left(LIVING)), P.PARTS_FOLDER_MARK)
    expect(await sendIt(f, origin, living, { alive }).run).toMatchObject({ ok: true, state: 'DONE', sent: { parts: 0 } })
    expect(fs.readdirSync(living).sort()).toEqual([left(LIVING), 'film-parts.json'].sort())
    // what is not what this tool leaves is another's, and its folder is not touched: a longer file under such a
    // name, such a file with a second name, and such a file beside anything else
    const untouched = async (how: string, lay: (dir: string) => void) => {
      const dir = path.join(root, `not-${how}`)
      fs.mkdirSync(dir)
      lay(dir)
      const asItWas = picture(dir)
      const e = await refused(sendIt(f, origin, dir, { alive }).run)
      expect(e.code).toBe(P.CODE.USAGE)
      expect(e.message).toContain(`--clone ${dir} is no parts folder that this tool made (its mark film-parts.json is not there). It is not touched.`)
      expect(picture(dir)).toBe(asItWas)
    }
    await untouched('longer', (dir) => fs.writeFileSync(path.join(dir, left(GONE)), `${P.PARTS_FOLDER_MARK}more\n`))
    await untouched('named-twice', (dir) => {
      fs.writeFileSync(path.join(dir, left(GONE)), P.PARTS_FOLDER_MARK)
      fs.linkSync(path.join(dir, left(GONE)), path.join(root, 'a-second-name'))
    })
    await untouched('beside', (dir) => {
      fs.writeFileSync(path.join(dir, left(GONE)), P.PARTS_FOLDER_MARK)
      fs.writeFileSync(path.join(dir, 'notes.txt'), 'a note of somebody\n')
    })
  })

  it("a file under the mark's other name that does not hold the whole mark is nobody's that this tool can tell. In a folder without the mark it is not taken away and the folder is not taken: code 2, nothing touched, and the line names the file and the way on", async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const left = (pid: number, hex = '0123abcd') => `film-parts.json.${pid}-${hex}.new`
    // as long as the mark, and not the mark: one byte of it is another
    const asLong = `${P.PARTS_FOLDER_MARK.slice(0, -2)} \n`
    expect(Buffer.byteLength(asLong)).toBe(Buffer.byteLength(P.PARTS_FOLDER_MARK))
    expect(Buffer.byteLength(P.PARTS_FOLDER_MARK)).toBe(45)
    expect(asLong).not.toBe(P.PARTS_FOLDER_MARK)
    const cases: [string, [string, string | null][]][] = [
      // (the hard end came before the first byte, or in the middle of the mark: this tool cannot tell that from a file of somebody else)
      ['empty', [[left(GONE), '']]],
      ['half', [[left(GONE), P.PARTS_FOLDER_MARK.slice(0, 9)]]],
      ['as-long-as-the-mark', [[left(GONE), asLong]]],
      ['a-note', [[left(GONE), 'a note\n']]],
      ['this-process', [[left(process.pid), '']]],
      ['living', [[left(LIVING), '']]],
      // (the whole mark of one call beside such a file: the folder holds more than this tool's own)
      ['whole-and-empty', [[left(GONE), P.PARTS_FOLDER_MARK], [left(GONE2, '89abcdef'), '']]],
      // (a folder under such a name)
      ['a-folder', [[left(GONE), null]]],
    ]
    for (const [how, lay] of cases) {
      const clone = path.join(root, `parts-${how}`)
      fs.mkdirSync(clone)
      for (const [n, bytes] of lay) {
        if (bytes === null) fs.mkdirSync(path.join(clone, n))
        else fs.writeFileSync(path.join(clone, n), bytes)
      }
      const asItWas = picture(clone)
      const names = fs.readdirSync(clone).sort()
      const e = await refused(sendIt(f, origin, clone, { alive }).run)
      expect({ how, code: e.code }).toEqual({ how, code: 2 })
      expect(e.code).toBe(P.CODE.USAGE)
      expect(e.message).toContain(`--clone ${clone} is no parts folder that this tool made (its mark film-parts.json is not there). It is not touched. Name a folder that is not there yet, or an empty one.`)
      // the line names the file that is not the whole mark, and says that it stays
      const odd = lay.find(([, bytes]) => bytes !== P.PARTS_FOLDER_MARK)![0]
      expect(e.message).toContain(`What lies there (${odd}) is named as this tool names its mark while it writes it, and does not hold the whole mark`)
      expect(e.message).toContain("a hard end may have left it, a call may be writing it this moment, or it is another's. Nobody can tell that from here, so it stays as it is")
      // nothing was taken away, nothing was written, nothing was laid beside it
      expect({ how, names: fs.readdirSync(clone).sort() }).toEqual({ how, names })
      expect({ how, picture: picture(clone) }).toEqual({ how, picture: asItWas })
    }
    // nothing reached origin from any of them
    expect(headOf(origin)).toBe(null)
    console.log(`MEASURED (${process.platform}) ${cases.length} folders without the mark, each with a file under the mark's other name that is not the whole mark (${cases.map(([how]) => how).join(', ')}): code 2 each time, every file there byte for byte as it was, nothing laid, nothing sent`)
  })

  it("in a parts folder that carries the mark, a file under the mark's other name stays byte for byte unless it holds the whole mark and its process is gone; the sending goes on beside it", async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    fs.mkdirSync(clone)
    fs.writeFileSync(path.join(clone, 'film-parts.json'), P.PARTS_FOLDER_MARK)
    const asLong = `${P.PARTS_FOLDER_MARK.slice(0, -2)} \n`
    const stay: [string, string][] = [
      [`film-parts.json.${GONE}-00000001.new`, ''],
      [`film-parts.json.${GONE}-00000002.new`, P.PARTS_FOLDER_MARK.slice(0, 9)],
      [`film-parts.json.${GONE}-00000003.new`, asLong],
      [`film-parts.json.${GONE2}-00000004.new`, 'a note\n'],
      [`film-parts.json.${process.pid}-00000005.new`, ''],
      [`film-parts.json.${LIVING}-00000006.new`, ''],
      // (the whole mark of a process that lives: a call may be writing it this moment)
      [`film-parts.json.${LIVING}-00000007.new`, P.PARTS_FOLDER_MARK],
    ]
    for (const [n, bytes] of stay) fs.writeFileSync(path.join(clone, n), bytes)
    // the one thing there that is this tool's by what it holds, of a process that is gone
    const goes = `film-parts.json.${GONE}-00000008.new`
    fs.writeFileSync(path.join(clone, goes), P.PARTS_FOLDER_MARK)
    expect(await sendIt(f, origin, clone, { alive }).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    expect(fs.readdirSync(clone).sort()).toEqual(['film-parts.json', ...stay.map(([n]) => n)].sort())
    for (const [n, bytes] of stay) expect({ n, bytes: fs.readFileSync(path.join(clone, n), 'utf8') }).toEqual({ n, bytes })
    expect(eachPartOnce(origin)).toBe(8)
    // and the next call finds the same
    expect(await sendIt(f, origin, clone, { alive }).run).toMatchObject({ ok: true, state: 'DONE', sent: { parts: 0 } })
    expect(fs.readdirSync(clone).sort()).toEqual(['film-parts.json', ...stay.map(([n]) => n)].sort())
  })

  it("send is ended hard between the two steps of the making of the parts folder's mark, as a process that is ended there: the whole mark lies under its other name, and the same line again goes on to DONE in that folder", async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    const pidFile = path.join(root, 'driver.pid')
    const child = spawn(process.execPath, [stopsAtTheMark(root), LIB, pidFile, 'before-the-name', f.film, clone, origin, BRANCH], { stdio: 'ignore', windowsHide: true })
    const ended = new Promise((r) => child.once('exit', r))
    const pid = await until('the call between the two steps of the making of its mark', () => numberIn(pidFile))
    expect(pid).toBe(child.pid)
    // what stands there in that moment: the mark, whole and written through, under its other name, and nothing else
    const left = fs.readdirSync(clone)
    expect(left).toHaveLength(1)
    expect(left[0]).toMatch(new RegExp(`^film-parts\\.json\\.${pid}-[0-9a-f]{8}\\.new$`))
    expect(fs.readFileSync(path.join(clone, left[0]), 'utf8')).toBe(P.PARTS_FOLDER_MARK)
    // THE HARD END
    endTreeHard(pid)
    await ended
    expect(fs.readdirSync(clone)).toEqual(left)

    // THE SAME LINE AGAIN, as a command, with nothing done between
    const again = cli(lineOf(f, origin, clone))
    expect({ code: again.code, said: again.err }).toEqual({ code: 0, said: '' })
    expect(again.last).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    expect(fs.readFileSync(path.join(clone, 'film-parts.json'), 'utf8')).toBe(P.PARTS_FOLDER_MARK)
    expect(eachPartOnce(origin)).toBe(8)
    console.log(`MEASURED (${process.platform}) a send ended hard between the two steps of the making of the parts folder's mark: ${left[0].replace(String(pid), '<its number>')} stayed, with the whole mark. The same line again: code 0, DONE, 8 parts sent, and the folder holds its mark alone`)
  })

  it("send is ended hard between the making of the file under the mark's other name and its first byte: the empty file is nobody's that this tool can tell. The same line again ends with code 2, touches nothing and names the way on; the same line with a folder that is not there yet goes on to DONE", async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    const pidFile = path.join(root, 'driver.pid')
    const child = spawn(process.execPath, [stopsAtTheMark(root), LIB, pidFile, 'before-the-bytes', f.film, clone, origin, BRANCH], { stdio: 'ignore', windowsHide: true })
    const ended = new Promise((r) => child.once('exit', r))
    const pid = await until('the call between the making of that file and its first byte', () => numberIn(pidFile))
    expect(pid).toBe(child.pid)
    const left = fs.readdirSync(clone)
    expect(left).toHaveLength(1)
    expect(left[0]).toMatch(new RegExp(`^film-parts\\.json\\.${pid}-[0-9a-f]{8}\\.new$`))
    expect(fs.statSync(path.join(clone, left[0])).size).toBe(0)
    // THE HARD END
    endTreeHard(pid)
    await ended
    const asItWas = picture(clone)

    // THE SAME LINE AGAIN, as a command: what is not certain stays closed, and the line says the way on
    for (let call = 1; call <= 2; call++) {
      const again = cli(lineOf(f, origin, clone))
      expect({ call, code: again.code }).toEqual({ call, code: 2 })
      expect(again.last).toMatchObject({ ok: false, code: 2 })
      expect(again.last.error).toContain(`--clone ${clone} is no parts folder that this tool made (its mark film-parts.json is not there). It is not touched. Name a folder that is not there yet, or an empty one.`)
      expect(again.last.error).toContain(`What lies there (${left[0]}) is named as this tool names its mark while it writes it, and does not hold the whole mark`)
      expect(again.err).toContain('Name a folder that is not there yet, or an empty one')
      expect(fs.readdirSync(clone)).toEqual(left)
      expect(picture(clone)).toBe(asItWas)
    }
    expect(headOf(origin)).toBe(null)

    // THE WAY ON THAT THE LINE NAMES: the same line with a folder that is not there yet
    const next = path.join(root, 'parts-2')
    const on = cli(lineOf(f, origin, next))
    expect({ code: on.code, said: on.err }).toEqual({ code: 0, said: '' })
    expect(on.last).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    expect(fs.readdirSync(next)).toEqual(['film-parts.json'])
    expect(eachPartOnce(origin)).toBe(8)
    // and the folder of the hard end is as it was
    expect(fs.readdirSync(clone)).toEqual(left)
    expect(picture(clone)).toBe(asItWas)
    console.log(`MEASURED (${process.platform}) a send ended hard between the making of the file under the mark's other name and its first byte: an empty file stayed. The same line again, twice: code 2 each time, the file as it was, nothing sent. The same line with a folder that was not there yet: code 0, DONE, 8 parts sent`)
  })

  it('a hard end in the middle of the making of the mark of a send at work leaves an empty mark, the right to it and the line under its other name: the same line takes all of it over. An empty file under such a name is not taken away, whatever its number: nobody can tell whose it is', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    fs.mkdirSync(clone)
    fs.writeFileSync(path.join(clone, 'film-parts.json'), P.PARTS_FOLDER_MARK)
    const mark = path.join(clone, 'film-parts.at-work')
    // the empty mark, laid a minute ago; the right of the call that laid it; and its line under the other name
    fs.writeFileSync(mark, '')
    const then = new Date(Date.now() - 60_000)
    fs.utimesSync(mark, then, then)
    fs.writeFileSync(`${mark}.taking`, line(GONE))
    fs.writeFileSync(`${mark}.${GONE}-0123abcd.new`, line(GONE))
    // what is not this tool's whole line stays where it is: an empty file under such a name, of a number that is
    // gone (a hard end before the line was written leaves one, and so may anybody else), of this process's own
    // number, and of a number that lives; bytes that are no line; and a line of this machine with the number
    // that the name says, of a process that is gone, whose time is not a time as this tool writes it
    const stay: [string, string][] = [
      [`film-parts.at-work.${GONE2}-89abcdef.new`, ''],
      [`film-parts.at-work.${process.pid}-00000001.new`, ''],
      [`film-parts.at-work.${LIVING}-00000000.new`, ''],
      [`film-parts.at-work.${GONE2}-00000002.new`, 'a note\n'],
      [`film-parts.at-work.${GONE2}-00000003.new`, `${P.HOST} ${GONE2} yesterday\n`],
    ]
    for (const [n, bytes] of stay) fs.writeFileSync(path.join(clone, n), bytes)
    expect(await sendIt(f, origin, clone, { alive }).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    expect(fs.readdirSync(clone).sort()).toEqual(['film-parts.json', ...stay.map(([n]) => n)].sort())
    for (const [n, bytes] of stay) expect({ n, bytes: fs.readFileSync(path.join(clone, n), 'utf8') }).toEqual({ n, bytes })
    // and the next call finds the same, and goes on beside them
    expect(await sendIt(f, origin, clone, { alive }).run).toMatchObject({ ok: true, state: 'DONE', sent: { parts: 0 } })
    expect(fs.readdirSync(clone).sort()).toEqual(['film-parts.json', ...stay.map(([n]) => n)].sort())
  })

  it('two calls never make the mark of a send at work at one time: while one call holds the right to a mark that is not there yet, a second ends with code 39 and lays nothing', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    fs.mkdirSync(clone)
    fs.writeFileSync(path.join(clone, 'film-parts.json'), P.PARTS_FOLDER_MARK)
    const right = path.join(clone, 'film-parts.at-work.taking')
    // the first call, a living process, holds the right this moment: its mark is not at its name yet
    fs.writeFileSync(right, line(LIVING))
    const asItWas = picture(clone)
    const head = headOf(origin)
    const e = await refused(sendIt(f, origin, clone, { alive }).run)
    expect(e.code).toBe(P.CODE.BUSY)
    expect(e.code).toBe(39)
    expect(e.message).toContain(`another send is taking the parts folder ${clone} this moment (process ${LIVING} of this machine, since 2026-12-02T22:54:00.000Z); two sends never work in one parts folder. Call the same line again. Its mark: ${right}`)
    // nothing was laid: not the mark, not an empty file at its name, not a line under another name
    expect(picture(clone)).toBe(asItWas)
    expect(fs.readdirSync(clone).sort()).toEqual(['film-parts.at-work.taking', 'film-parts.json'])
    expect(headOf(origin)).toBe(head)
    // when that call has ended, the same line goes on
    fs.rmSync(right)
    expect(await sendIt(f, origin, clone, { alive }).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
  })

  it("when the writing of the line of a mark fails, nothing that this call laid stands at the mark's name: from version 1.4.4 on nothing is laid there before the line is whole. What another laid there meanwhile is not touched, and the same line goes on", async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const refusal = (code: string, syscall: string) => Object.assign(new Error(`${code}: the system refused, ${syscall}`), { code, syscall, errno: -1 })
    /** A parts folder with its mark, and a send in it whose line cannot be written through under its other name; `meanwhile` runs right before the system says so. */
    const failing = async (folder: string, meanwhile: (mark: string) => void) => {
      const clone = path.join(root, folder)
      fs.mkdirSync(clone)
      fs.writeFileSync(path.join(clone, 'film-parts.json'), P.PARTS_FOLDER_MARK)
      const real = { open: fs.openSync, close: fs.closeSync, fsync: fs.fsyncSync }
      const open = new Map<number, string>()
      vi.spyOn(fs, 'openSync').mockImplementation(((p2: fs.PathLike, ...more: unknown[]) => {
        const fd = (real.open as (...a: unknown[]) => number)(p2, ...more)
        open.set(fd, String(p2))
        return fd
      }) as typeof fs.openSync)
      vi.spyOn(fs, 'closeSync').mockImplementation((fd) => {
        open.delete(fd)
        return real.close(fd)
      })
      let failed = 0
      vi.spyOn(fs, 'fsyncSync').mockImplementation((fd) => {
        if (!/film-parts\.at-work\.[0-9]+-[0-9a-f]{8}\.new$/.test(open.get(fd) ?? '')) return real.fsync(fd)
        failed++
        meanwhile(path.join(clone, 'film-parts.at-work'))
        throw refusal('EIO', 'fsync')
      })
      let e
      try {
        e = await refused(sendIt(f, origin, clone).run)
      } finally {
        vi.restoreAllMocks()
      }
      expect(failed).toBe(1)
      expect(e.code).toBe(P.CODE.DISK)
      expect(e.code).toBe(42)
      expect(e.message).toMatch(/the system refused a step of the work \(EIO at fsync\)/)
      return clone
    }
    const head = headOf(origin)

    // 1. nobody touched the name meanwhile: nothing stands there while the line is written, and nothing of the
    //    call stays: not the line under its other name, not the right. The same line goes on at once
    let stood: boolean | null = null
    const one = await failing('one', (mark) => {
      stood = fs.existsSync(mark)
    })
    expect(stood).toBe(false)
    expect(fs.readdirSync(one)).toEqual(['film-parts.json'])
    expect(headOf(origin)).toBe(head)

    // 2. another's empty file came to the mark's name meanwhile: it stays, the very file, and empty
    let its: bigint | null = null
    const two = await failing('two', (mark) => {
      fs.writeFileSync(mark, '')
      its = fs.lstatSync(mark, { bigint: true }).ino
    })
    expect(its).not.toBe(null)
    expect(fs.readdirSync(two).sort()).toEqual(['film-parts.at-work', 'film-parts.json'])
    const stands = fs.lstatSync(path.join(two, 'film-parts.at-work'), { bigint: true })
    expect({ ino: stands.ino, size: stands.size, nlink: stands.nlink, file: stands.isFile() }).toEqual({ ino: its, size: 0n, nlink: 1n, file: true })

    // 3. bytes that another wrote to the mark's name meanwhile stay too
    const three = await failing('three', (mark) => fs.writeFileSync(mark, 'a note\n'))
    expect(fs.readdirSync(three).sort()).toEqual(['film-parts.at-work', 'film-parts.json'])
    expect(fs.readFileSync(path.join(three, 'film-parts.at-work'), 'utf8')).toBe('a note\n')
    expect(headOf(origin)).toBe(head)

    // and where nothing was in the way (1), the same line goes on to the end
    expect(await sendIt(f, origin, one).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    expect(fs.readdirSync(one)).toEqual(['film-parts.json'])
  })

  /** What stands at a name: its bytes, the file it is, its names, and when it was last written. */
  const asItIs = (p: string) => {
    const st = fs.lstatSync(p, { bigint: true })
    return { text: fs.readFileSync(p, 'utf8'), ino: st.ino, nlink: st.nlink, mtimeNs: st.mtimeNs }
  }
  /**
   * THE MOMENT RIGHT BEFORE A MARK IS GIVEN ITS NAME: `meanwhile` runs once, when the line under the other name of
   * the mark `base` is whole and the step that gives it the mark's name comes next. That is the last moment in
   * which another's file can come to that name before the tool's own step. (The step is a second name from
   * version 1.4.4 on; a renaming before, which is watched too, so that the same test shows what a version before did.)
   */
  const rightBeforeTheName = (base: string, meanwhile: () => void) => {
    const real = { link: fs.linkSync, rename: fs.renameSync }
    const other = new RegExp(`^${base.replace(/[.]/g, '[.]')}[.][0-9]+-[0-9a-f]{8}[.]new$`)
    let times = 0
    vi.spyOn(fs, 'linkSync').mockImplementation((from, to) => {
      if (other.test(path.basename(String(from))) && times++ === 0) meanwhile()
      return real.link(from, to)
    })
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      if (other.test(path.basename(String(from))) && times++ === 0) meanwhile()
      return real.rename(from, to)
    })
    return () => times
  }
  /** Another's file comes to a name by one step: written elsewhere, then given that name, over whatever stands there. */
  const comesTo = (root: string, to: string, bytes: string) => {
    const from = path.join(root, `another-${randomBytes(4).toString('hex')}`)
    fs.writeFileSync(from, bytes)
    fs.renameSync(from, to)
    return asItIs(to)
  }

  /**
   * WHAT THE THREE TESTS BELOW SHARE (Order 652, ruling 4: no publication of a mark may replace a file that stands
   * there): a room with an origin and a film, and a send or a join during which another's file comes to a mark's
   * name right before the tool gives its own file that name.
   */
  const whereAFileComes = () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const marked = (folder: string) => {
      const clone = path.join(root, folder)
      fs.mkdirSync(clone)
      fs.writeFileSync(path.join(clone, 'film-parts.json'), P.PARTS_FOLDER_MARK)
      return clone
    }
    /** A send in `clone` during which `bytes` come to the name `base` there right before the tool gives its own file that name. */
    const sendWhile = async (clone: string, base: string, bytes: string) => {
      let came: ReturnType<typeof asItIs> | null = null
      const times = rightBeforeTheName(base, () => {
        came = comesTo(root, path.join(clone, base), bytes)
      })
      let result: any = null
      let e: InstanceType<typeof P.PartsError> | null = null
      try {
        result = await sendIt(f, origin, clone, { alive }).run
      } catch (x) {
        if (!(x instanceof P.PartsError)) throw x
        e = x
      } finally {
        vi.restoreAllMocks()
      }
      expect(times()).toBeGreaterThanOrEqual(1)
      expect(came).not.toBe(null)
      // THE FILE THAT CAME IS THE FILE THAT STANDS THERE: the very file, with its bytes, its one name and its time
      expect(asItIs(path.join(clone, base))).toEqual(came)
      return { result, e, names: fs.readdirSync(clone).sort() }
    }
    const at = (clone: string) => path.join(clone, 'film-parts.at-work')
    const joinWhile = async (folder: string, bytes: string) => {
      fs.mkdirSync(path.join(root, folder))
      const out = path.join(root, folder, 'three.mp4')
      const mark = `${out}.unfinished.lock`
      let came: ReturnType<typeof asItIs> | null = null
      const times = rightBeforeTheName('three.mp4.unfinished.lock', () => {
        came = comesTo(root, mark, bytes)
      })
      let e
      try {
        e = await refused(P.join({ repo: origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', out, scratch: path.join(root, 'scratch'), alive }))
      } finally {
        vi.restoreAllMocks()
      }
      expect(times()).toBe(1)
      expect(came).not.toBe(null)
      expect(asItIs(mark)).toEqual(came)
      // nothing of the film was written, and nothing of the call stays beside the file that came
      expect(fs.readdirSync(path.join(root, folder))).toEqual(['three.mp4.unfinished.lock'])
      return { e, mark }
    }
    return { root, origin, f, marked, sendWhile, at, joinWhile }
  }

  it("no publication of a mark replaces a file that stands there, 1, THE MAKING OF A WORK MARK: another's file that comes to the name of the mark of a send at work, or of a join at work, in the moment before the mark is given that name stays the very file, byte for byte, and decides how the call ends", async () => {
    const { root, origin, f, marked, sendWhile, at, joinWhile } = whereAFileComes()
    // THE MARK OF A SEND AT WORK, IN ITS MAKING
    // 1. another's bytes: no mark of this tool. Code 2, and nothing of the call stays beside it
    const one = marked('one')
    const r1 = await sendWhile(one, 'film-parts.at-work', 'a note of somebody\n')
    expect(r1.e?.code).toBe(2)
    expect(r1.e?.message).toContain(`${at(one)} is there and is no mark of this tool. It is not touched`)
    expect(r1.names).toEqual(['film-parts.at-work', 'film-parts.json'])
    // 2. an empty file of this moment: a mark in the making, as a version before 1.4.4 lays one. Code 39
    const two = marked('two')
    const r2 = await sendWhile(two, 'film-parts.at-work', '')
    expect(r2.e?.code).toBe(39)
    expect(r2.e?.message).toContain(`another send is taking the parts folder ${two} this moment`)
    expect(r2.names).toEqual(['film-parts.at-work', 'film-parts.json'])
    // 3. the mark of a send that lives (a call of a version before 1.4.1 takes the mark without the right): code 39
    const three = marked('three')
    const r3 = await sendWhile(three, 'film-parts.at-work', line(LIVING))
    expect(r3.e?.code).toBe(39)
    expect(r3.e?.message).toContain(`another send is at work in the parts folder ${three} (process ${LIVING} of this machine, since 2026-12-02T22:54:00.000Z)`)
    expect(r3.names).toEqual(['film-parts.at-work', 'film-parts.json'])

    // THE MARK OF A JOIN AT WORK, IN ITS MAKING (a join reads the sending before it takes its mark: so one is sent first)
    expect(await sendIt(f, origin, path.join(root, 'sender')).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    // 7. another's bytes: code 36
    const r7 = await joinWhile('seven', 'a note of somebody\n')
    expect(r7.e.code).toBe(36)
    expect(r7.e.message).toContain(`${r7.mark} is there and is no mark of this tool. It is not touched`)
    // 8. an empty file of this moment: code 39
    const r8 = await joinWhile('eight', '')
    expect(r8.e.code).toBe(39)
    console.log(`MEASURED (${process.platform}) the making of a work mark: another's file came to the mark's name right before the tool gave its own file that name, 5 times (a send at work: other bytes, an empty file, a living send's line; a join at work: other bytes, an empty file). The file that came stood there after the call each time, the very file with its bytes and its time. Codes: 2, 39, 39, 36, 39`)
  })

  it("no publication of a mark replaces a file that stands there, 2, THE TAKING OVER OF A WORK MARK: what a hard end left stood at the mark of a send at work, and another's file that comes to that name in the moment before this call gives its own line that name stays the very file, byte for byte, and decides how the call ends", async () => {
    const { marked, sendWhile, at } = whereAFileComes()
    // THE SAME MARK, IN ITS TAKING OVER: what a hard end left stood there, and this call was about to put its own line in its place
    const four = marked('four')
    fs.writeFileSync(at(four), line(GONE))
    const r4 = await sendWhile(four, 'film-parts.at-work', 'a note of somebody\n')
    expect(r4.e?.code).toBe(2)
    expect(r4.e?.message).toContain(`${at(four)} is there and is no mark of this tool. It is not touched`)
    expect(r4.names).toEqual(['film-parts.at-work', 'film-parts.json'])
    // the same with an empty file, and with the line of a send that lives (calls of versions before lay such files there)
    const four2 = marked('four-2')
    fs.writeFileSync(at(four2), line(GONE))
    const r4b = await sendWhile(four2, 'film-parts.at-work', '')
    expect(r4b.e?.code).toBe(39)
    expect(r4b.e?.message).toContain(`another send is taking the parts folder ${four2} this moment`)
    expect(r4b.names).toEqual(['film-parts.at-work', 'film-parts.json'])
    const four3 = marked('four-3')
    fs.writeFileSync(at(four3), line(GONE))
    const r4c = await sendWhile(four3, 'film-parts.at-work', line(LIVING))
    expect(r4c.e?.code).toBe(39)
    expect(r4c.e?.message).toContain(`another send is at work in the parts folder ${four3} (process ${LIVING} of this machine, since 2026-12-02T22:54:00.000Z)`)
    expect(r4c.names).toEqual(['film-parts.at-work', 'film-parts.json'])
    console.log(`MEASURED (${process.platform}) the taking over of a work mark: what a hard end left stood at the mark of a send at work, and another's file came to that name right before the tool gave its own line that name, 3 times (other bytes, an empty file, a living send's line). The file that came stood there after the call each time, the very file with its bytes and its time. Codes: 2, 39, 39`)
  })

  it("no publication of a mark replaces a file that stands there, 3, THE MARK OF THE PARTS FOLDER: another's file that comes to the name of that mark in a folder that this call was about to mark stays the very file, byte for byte; the folder is not taken unless what came is the whole mark", async () => {
    const { root, origin, sendWhile } = whereAFileComes()
    // THE MARK OF THE PARTS FOLDER
    // 5. another's bytes came to its name in a folder that this call was about to mark: the folder is not taken. Code 2
    const five = path.join(root, 'five')
    const r5 = await sendWhile(five, 'film-parts.json', 'a note of somebody\n')
    expect(r5.e?.code).toBe(2)
    expect(r5.e?.message).toContain(`--clone ${five} is no parts folder that this tool made: something came to the name of its mark (film-parts.json) while this call made it, and it is not the mark. It is not touched. Name a folder that is not there yet, or an empty one`)
    expect(r5.names).toEqual(['film-parts.json'])
    // 6. the whole mark came there (another call of the same moment writes the same bytes): this call goes on under it
    const six = path.join(root, 'six')
    const r6 = await sendWhile(six, 'film-parts.json', P.PARTS_FOLDER_MARK)
    expect(r6.e).toBe(null)
    expect(r6.result).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    expect(r6.names).toEqual(['film-parts.json'])
    // nothing reached origin from the calls that ended, and the one that went on sent each part once
    expect(eachPartOnce(origin)).toBe(8)
    console.log(`MEASURED (${process.platform}) the mark of the parts folder: another's file came to its name right before the tool gave its own file that name, 2 times (other bytes, the whole mark). The file that came stood there after the call each time, the very file with its bytes and its time. Codes: 2, 0 (DONE)`)
  })

  it("a line that has the mark's name as its second name and still has its first is what a hard end leaves between those two steps: this tool's own, by the two names of the one file and by what it holds. In a parts folder that carries the mark it is taken over when its process is gone and waited for when it lives; a second name of any other kind is another's file, as before", async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const marked = (folder: string) => {
      const clone = path.join(root, folder)
      fs.mkdirSync(clone)
      fs.writeFileSync(path.join(clone, 'film-parts.json'), P.PARTS_FOLDER_MARK)
      return clone
    }
    /** One file under two names: `first`, and `second` beside it. */
    const twice = (first: string, second: string, bytes: string) => {
      fs.writeFileSync(first, bytes)
      fs.linkSync(first, second)
      expect(fs.lstatSync(second, { bigint: true }).nlink).toBe(2n)
    }
    // 1. THE MARK OF A SEND AT WORK, of a process that is gone: the same line takes it over, and nothing of it stays
    const one = marked('one')
    twice(path.join(one, `film-parts.at-work.${GONE}-0123abcd.new`), path.join(one, 'film-parts.at-work'), line(GONE))
    expect(await sendIt(f, origin, one, { alive }).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    expect(fs.readdirSync(one)).toEqual(['film-parts.json'])
    // 2. of a process that lives: that call is between its two steps this moment. Code 39, and both names stay as they are
    const two = marked('two')
    twice(path.join(two, `film-parts.at-work.${LIVING}-0123abcd.new`), path.join(two, 'film-parts.at-work'), line(LIVING))
    const before2 = fs.readdirSync(two).sort().map((n) => asItIs(path.join(two, n)))
    const e2 = await refused(sendIt(f, origin, two, { alive }).run)
    expect(e2.code).toBe(39)
    expect(e2.message).toContain(`another send is at work in the parts folder ${two} (process ${LIVING} of this machine, since 2026-12-02T22:54:00.000Z)`)
    expect(fs.readdirSync(two).sort()).toEqual(['film-parts.at-work', `film-parts.at-work.${LIVING}-0123abcd.new`, 'film-parts.json'])
    expect(fs.readdirSync(two).sort().map((n) => asItIs(path.join(two, n)))).toEqual(before2)
    // (and when that call takes the first name away in the moment between this call's look at the mark and its
    // look for the pair, the mark is looked at again: it is the mark of a call at work, code 39, and never
    // taken for another's file)
    const twoB = marked('two-b')
    const firstName = path.join(twoB, `film-parts.at-work.${LIVING}-0123abcd.new`)
    twice(firstName, path.join(twoB, 'film-parts.at-work'), line(LIVING))
    const realLstat = fs.lstatSync
    let looks = 0
    vi.spyOn(fs, 'lstatSync').mockImplementation(((p2: fs.PathLike, ...more: unknown[]) => {
      const st = (realLstat as (...a: unknown[]) => unknown)(p2, ...more)
      // (the call looks at the mark twice to see whether one is there at all, before and after it reads it; its
      // third look is the first of the reading that decides: see takeMark)
      if (String(p2) === path.join(twoB, 'film-parts.at-work') && ++looks === 3) fs.unlinkSync(firstName)
      return st
    }) as typeof fs.lstatSync)
    let e2b
    try {
      e2b = await refused(sendIt(f, origin, twoB, { alive }).run)
    } finally {
      vi.restoreAllMocks()
    }
    expect(e2b.code).toBe(39)
    expect(looks).toBeGreaterThanOrEqual(4)
    expect(e2b.message).toContain(`another send is at work in the parts folder ${twoB} (process ${LIVING} of this machine, since 2026-12-02T22:54:00.000Z)`)
    expect(fs.readdirSync(twoB).sort()).toEqual(['film-parts.at-work', 'film-parts.json'])
    expect(fs.readFileSync(path.join(twoB, 'film-parts.at-work'), 'utf8')).toBe(line(LIVING))
    // 3. a mark with a second name that is no such name beside it: another's file, never read through or taken away. Code 2
    for (const [folder, second] of [['three', path.join(root, 'elsewhere')], ['four', path.join(root, 'four', 'film-parts.at-work.too')], ['five', path.join(root, 'five', `film-parts.at-work.taking.${GONE}-0123abcd.new`)]] as const) {
      const clone = marked(folder)
      twice(path.join(clone, 'film-parts.at-work'), second, line(GONE))
      const names = fs.readdirSync(clone).sort()
      const before = names.map((n) => asItIs(path.join(clone, n)))
      const e = await refused(sendIt(f, origin, clone, { alive }).run)
      expect({ folder, code: e.code }).toEqual({ folder, code: 2 })
      expect(e.message).toContain(`${path.join(clone, 'film-parts.at-work')} is there and is no mark of this tool. It is not touched`)
      expect(fs.readdirSync(clone).sort()).toEqual(names)
      expect(names.map((n) => asItIs(path.join(clone, n)))).toEqual(before)
      fs.rmSync(second)
    }
    // 4. THE MARK OF THE PARTS FOLDER under both names, of a process that is gone: the folder is this tool's, the
    //    call goes on in it, and the first name is taken away. The mark is the very file that it was
    const six = path.join(root, 'six')
    fs.mkdirSync(six)
    twice(path.join(six, `film-parts.json.${GONE}-0123abcd.new`), path.join(six, 'film-parts.json'), P.PARTS_FOLDER_MARK)
    const mark6 = fs.lstatSync(path.join(six, 'film-parts.json'), { bigint: true }).ino
    expect(await sendIt(f, origin, six, { alive }).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 0 } })
    expect(fs.readdirSync(six)).toEqual(['film-parts.json'])
    const st6 = fs.lstatSync(path.join(six, 'film-parts.json'), { bigint: true })
    expect({ ino: st6.ino, nlink: st6.nlink }).toEqual({ ino: mark6, nlink: 1n })
    // 5. the same of a process that lives (it is between its two steps this moment): the call goes on, and both names stay
    const seven = path.join(root, 'seven')
    fs.mkdirSync(seven)
    twice(path.join(seven, `film-parts.json.${LIVING}-0123abcd.new`), path.join(seven, 'film-parts.json'), P.PARTS_FOLDER_MARK)
    expect(await sendIt(f, origin, seven, { alive }).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 0 } })
    expect(fs.readdirSync(seven).sort()).toEqual(['film-parts.json', `film-parts.json.${LIVING}-0123abcd.new`])
    expect(fs.lstatSync(path.join(seven, 'film-parts.json'), { bigint: true }).nlink).toBe(2n)
    // 6. BESIDE THE TARGET OF A JOIN such a pair of a process that is gone stays as every mark there that a hard end left: code 39
    fs.mkdirSync(path.join(root, 'eight'))
    const out = path.join(root, 'eight', 'three.mp4')
    twice(`${out}.unfinished.lock.${GONE}-0123abcd.new`, `${out}.unfinished.lock`, line(GONE))
    const before8 = fs.readdirSync(path.join(root, 'eight')).sort().map((n) => asItIs(path.join(root, 'eight', n)))
    const e8 = await refused(P.join({ repo: origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', out, scratch: path.join(root, 'scratch'), alive }))
    expect(e8.code).toBe(39)
    expect(e8.way).toBe('new-out')
    expect(e8.message).toContain(`${out}.unfinished.lock is what a join of this machine left that was ended hard (process ${GONE}, since 2026-12-02T22:54:00.000Z)`)
    expect(fs.readdirSync(path.join(root, 'eight')).sort()).toEqual(['three.mp4.unfinished.lock', `three.mp4.unfinished.lock.${GONE}-0123abcd.new`])
    expect(fs.readdirSync(path.join(root, 'eight')).sort().map((n) => asItIs(path.join(root, 'eight', n)))).toEqual(before8)
    expect(eachPartOnce(origin)).toBe(8)
  })

  it('where the system gives a file no second name, no mark gets its name in any other way: nothing is written over, the call ends with code 42 and says what disk that is and the way on, a disk that gives second names (NTFS on Windows), and nothing of the call stays, not even a folder that it made. A full disk at that step has the code of too little room', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    /** The system refuses to give the name `base` as a second name, with `code`; every other second name is given. */
    const refusing = (base: string, code: string) => {
      const real = fs.linkSync
      let times = 0
      vi.spyOn(fs, 'linkSync').mockImplementation((from, to) => {
        if (path.basename(String(to)) !== base) return real(from, to)
        times++
        throw Object.assign(new Error(`${code}: the system refused, link`), { code, syscall: 'link', errno: -1 })
      })
      return () => times
    }
    const sendRefused = async (clone: string, base: string, code: string) => {
      const times = refusing(base, code)
      try {
        return { e: await refused(sendIt(f, origin, clone).run), times: times() }
      } finally {
        vi.restoreAllMocks()
      }
    }
    // 1. THE MARK OF THE PARTS FOLDER, on a disk that knows no second names (the system says so at once)
    const one = path.join(root, 'one')
    const r1 = await sendRefused(one, 'film-parts.json', 'ENOTSUP')
    expect(r1.times).toBe(1)
    expect(r1.e.code).toBe(P.CODE.DISK)
    expect(r1.e.code).toBe(42)
    // THE WAY MATCHES THE REMEDY (Order 657, ruling 10): the disk must be changed first, and no call does that
    // by itself. So the way is stop, where version 1.4.4 said new-clone
    expect(r1.e.way).toBe('stop')
    // THE WORDS NAME THE CAUSE AND WHAT MUST BE CHANGED (Order 652, ruling 6 b)
    expect(r1.e.message).toBe(`${path.join(one, 'film-parts.json')} could not be given its name: the system says ENOTSUP at link, and said so 1 time. The mark gets its name by a second name for its written file, never by writing over what stands there, and a disk that gives a file no second name (exFAT and FAT32 give none) can hold no parts folder. Nothing was sent, and nothing of this call stays there. The disk must be changed first, which no call does by itself: name a folder with --clone on a disk that gives second names, NTFS on Windows`)
    // THE REFUSAL COMES BEFORE ANYTHING IS SENT OR LAID (ruling 6 a): nothing reached origin, and the folder that
    // this call made is gone again with the file that it wrote there to ask for the second name
    expect(fs.existsSync(one)).toBe(false)
    expect(headOf(origin)).toBe(null)
    // (folders that the call made on its way go too, the deepest first; one that was there before stays, and it stays empty)
    const deep = path.join(root, 'made', 'by', 'the call')
    fs.mkdirSync(path.join(root, 'made'))
    const r1b = await sendRefused(deep, 'film-parts.json', 'ENOTSUP')
    expect({ code: r1b.e.code, way: r1b.e.way }).toEqual({ code: 42, way: 'stop' })
    expect(fs.readdirSync(path.join(root, 'made'))).toEqual([])
    const there = path.join(root, 'there before')
    fs.mkdirSync(there)
    const r1c = await sendRefused(there, 'film-parts.json', 'ENOTSUP')
    expect({ code: r1c.e.code, way: r1c.e.way }).toEqual({ code: 42, way: 'stop' })
    expect(fs.readdirSync(there)).toEqual([])
    // (Windows may still show, for a moment, a file that was taken away a moment ago: a folder that is not empty
    // yet is tried again after a short wait, and goes then)
    const slow = path.join(root, 'slow')
    const rmdir = fs.rmdirSync
    let asked = 0
    vi.spyOn(fs, 'rmdirSync').mockImplementation(((dir: fs.PathLike) => {
      if (String(dir) === slow && asked++ === 0) throw Object.assign(new Error('ENOTEMPTY: directory not empty, rmdir'), { code: 'ENOTEMPTY', syscall: 'rmdir', errno: -1 })
      return rmdir(dir)
    }) as typeof fs.rmdirSync)
    const r1d = await sendRefused(slow, 'film-parts.json', 'ENOTSUP')
    expect({ code: r1d.e.code, way: r1d.e.way, asked, there: fs.existsSync(slow) }).toEqual({ code: 42, way: 'stop', asked: 2, there: false })
    // 2. THE MARK OF A SEND AT WORK, refused as Windows refuses for a moment and here for good: it is tried again
    //    after short waits, and then the call ends in the same way. The right was given back
    const two = path.join(root, 'two')
    fs.mkdirSync(two)
    fs.writeFileSync(path.join(two, 'film-parts.json'), P.PARTS_FOLDER_MARK)
    const r2 = await sendRefused(two, 'film-parts.at-work', 'EPERM')
    expect(r2.times).toBe(P.PATIENCE_MS.length + 1)
    expect(r2.e.code).toBe(42)
    expect(r2.e.way).toBe('stop')
    expect(r2.e.message).toBe(`${path.join(two, 'film-parts.at-work')} could not be given its name: the system says EPERM at link, and said so ${P.PATIENCE_MS.length + 1} times. A mark gets its name by a second name for its written line, never by writing over what stands there, and a disk that gives a file no second name (exFAT and FAT32 give none) can hold no mark. Nothing of this call stays there. The disk must be changed first, which no call does by itself: name a new folder with --clone (the sending goes on there from what the branch holds, and no part is sent twice), on a disk that gives second names, NTFS on Windows`)
    expect(r2.e.more).toEqual({ mark: path.join(two, 'film-parts.at-work') })
    expect(fs.readdirSync(two)).toEqual(['film-parts.json'])
    // 3. a full disk at that step: the code of too little room, and nothing stays
    const r3 = await sendRefused(two, 'film-parts.at-work', 'ENOSPC')
    expect(r3.times).toBe(1)
    expect(r3.e.code).toBe(P.CODE.ROOM)
    expect(r3.e.code).toBe(13)
    expect(r3.e.message).toContain('the disk is full (ENOSPC at link')
    expect(fs.readdirSync(two)).toEqual(['film-parts.json'])
    const three = path.join(root, 'three')
    const r4 = await sendRefused(three, 'film-parts.json', 'ENOSPC')
    expect(r4.e.code).toBe(13)
    expect(fs.existsSync(three)).toBe(false)
    expect(headOf(origin)).toBe(null)
    // and with second names given again, the same lines go on in the same folders
    expect(await sendIt(f, origin, one).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    expect(await sendIt(f, origin, two).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 0 } })
    expect(fs.readdirSync(one)).toEqual(['film-parts.json'])
    expect(fs.readdirSync(two)).toEqual(['film-parts.json'])
    // 4. THE MARK OF A JOIN: the same, and nothing of the film was written
    fs.mkdirSync(path.join(root, 'four'))
    const out = path.join(root, 'four', 'three.mp4')
    const times = refusing('three.mp4.unfinished.lock', 'ENOTSUP')
    let e4
    try {
      e4 = await refused(P.join({ repo: origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', out, scratch: path.join(root, 'scratch') }))
    } finally {
      vi.restoreAllMocks()
    }
    expect(times()).toBe(1)
    expect(e4.code).toBe(42)
    // (Order 657, ruling 11: version 1.4.4 gave a line here with another file on the same disk, which would have
    // ended in the same way. No place on a disk without second names is offered: the way is stop, the words name
    // what must be changed, and no line and no typed value stand)
    expect(e4.way).toBe('stop')
    expect(e4.message).toBe(`${out}.unfinished.lock could not be given its name: the system says ENOTSUP at link, and said so 1 time. A mark gets its name by a second name for its written line, never by writing over what stands there, and a disk that gives a file no second name (exFAT and FAT32 give none) can hold no mark. Nothing of this call stays there. The disk must be changed first, which no call does by itself: name another file with --out (the join begins there with the first part), on a disk that gives second names, NTFS on Windows`)
    expect(cut(e4)).toEqual({ words: e4.message, next: null, shell: null, field: null })
    expect(e4.more).toEqual({ mark: `${out}.unfinished.lock` })
    expect(fs.readdirSync(path.join(root, 'four'))).toEqual([])
    expect(await P.join({ repo: origin, branch: BRANCH, name: 'Exactly Three Parts.mp4', out, scratch: path.join(root, 'scratch') })).toMatchObject({ ok: true, state: 'DONE', partsFetched: 3 })
    expect(fs.readdirSync(path.join(root, 'four'))).toEqual(['three.mp4'])
  })

  it("where the system does not let the first name of a mark's line go, the mark stands under both names while the call works, and both go when the mark is given back; a first name that the system still holds then stays with this call's whole line, stops nothing, and the next call takes it away as this tool's own", async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'one')
    const mark = path.join(clone, 'film-parts.at-work')
    const isFirst = (p2: unknown) => /film-parts\.at-work\.[0-9]{1,15}-[0-9a-f]{8}\.new$/.test(String(p2))
    const firstNames = () => fs.readdirSync(clone).filter(isFirst)
    /**
     * The system refuses to take the first name of the mark of a send at work away, with `code`, as long as `still`
     * says so. What stood at the mark's name each time it was asked is kept.
     */
    const holding = (code: string, still: (asked: number) => boolean) => {
      const real = fs.unlinkSync
      const asked: { names: bigint | null }[] = []
      vi.spyOn(fs, 'unlinkSync').mockImplementation((p2) => {
        if (!isFirst(p2)) return real(p2)
        asked.push({ names: fs.lstatSync(mark, { bigint: true, throwIfNoEntry: false })?.nlink ?? null })
        if (still(asked.length)) throw Object.assign(new Error(`${code}: the system refused, unlink '${String(p2)}'`), { code, syscall: 'unlink', errno: -1, path: String(p2) })
        return real(p2)
      })
      return asked
    }
    // 1. HELD FOR A MOMENT, as Windows holds a file that a scanner reads: tried again after short waits, and the
    //    fourth try takes the first name away. The call goes on as ever, and the folder holds its mark alone
    const a1 = holding('EBUSY', (n) => n <= 3)
    try {
      expect(await sendIt(f, origin, clone).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    } finally {
      vi.restoreAllMocks()
    }
    expect(a1).toEqual([{ names: 2n }, { names: 2n }, { names: 2n }, { names: 2n }])
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    // 2. REFUSED when the line has got the mark's name (no refusal of a moment: it is not tried again), and let go
    //    when the mark is given back. While the call worked the mark stood under both names, one file; the call
    //    is whole all the same, and nothing of it stays
    const a2 = holding('EIO', (n) => n <= 1)
    try {
      expect(await sendIt(f, origin, clone).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 0 } })
    } finally {
      vi.restoreAllMocks()
    }
    expect(a2).toEqual([{ names: 2n }, { names: 2n }])
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    // 3. HELD UNTIL THE CALL HAS ENDED: the mark is given back, and the first name stays with this call's whole
    //    line, one file with one name. It is no mark, and it stops nothing
    const a3 = holding('EIO', () => true)
    try {
      expect(await sendIt(f, origin, clone).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 0 } })
    } finally {
      vi.restoreAllMocks()
    }
    expect(a3).toEqual([{ names: 2n }, { names: 2n }])
    const stayed = firstNames()
    expect(stayed).toHaveLength(1)
    expect(stayed[0]).toMatch(new RegExp(`^film-parts\\.at-work\\.${process.pid}-[0-9a-f]{8}\\.new$`))
    expect(fs.readdirSync(clone).sort()).toEqual([stayed[0], 'film-parts.json'])
    expect(fs.lstatSync(path.join(clone, stayed[0]), { bigint: true }).nlink).toBe(1n)
    expect(fs.readFileSync(path.join(clone, stayed[0]), 'utf8')).toMatch(new RegExp(`^${P.HOST} ${process.pid} \\S+\\n$`))
    //    the next call of the same line is whole, and takes that name away: this tool's own line, by what it
    //    holds, of a call that has ended
    expect(await sendIt(f, origin, clone).run).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 0 } })
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    expect(eachPartOnce(origin)).toBe(8)
  })

  it("send is ended hard between the two steps that give a mark its name, as a process that is ended there: the mark and its first name are one file. So for the mark of the parts folder and for the mark of a send at work; the same line again goes on to DONE each time, and the folder holds its mark alone", async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const said: string[] = []
    for (const [folder, base, sent] of [['parts', 'film-parts.json', 8], ['parts-2', 'film-parts.at-work', 0]] as const) {
      const clone = path.join(root, folder)
      const pidFile = path.join(root, `driver-${folder}.pid`)
      const child = spawn(process.execPath, [stopsAtTheMark(root), LIB, pidFile, 'between-the-names', f.film, clone, origin, BRANCH, base], { stdio: 'ignore', windowsHide: true })
      const ended = new Promise((r) => child.once('exit', r))
      const pid = await until(`the call between the two names of ${base}`, () => numberIn(pidFile))
      expect(pid).toBe(child.pid)
      // what stands there in that moment: the mark under its name and under its first name, one file with two names
      const left = fs.readdirSync(clone).sort()
      const first = left.find((n) => new RegExp(`^${base.replace(/[.]/g, '\\.')}\\.${pid}-[0-9a-f]{8}\\.new$`).test(n))
      expect(first).toBeDefined()
      expect(left).toEqual((base === 'film-parts.json' ? [base, first!] : ['film-parts.at-work', first!, 'film-parts.at-work.taking', 'film-parts.json']).sort())
      const [a, b] = [fs.lstatSync(path.join(clone, base), { bigint: true }), fs.lstatSync(path.join(clone, first!), { bigint: true })]
      expect({ same: a.ino === b.ino && a.dev === b.dev, names: a.nlink }).toEqual({ same: true, names: 2n })
      // THE HARD END
      endTreeHard(pid)
      await ended
      expect(fs.readdirSync(clone).sort()).toEqual(left)

      // THE SAME LINE AGAIN, as a command, with nothing done between
      const again = cli(lineOf(f, origin, clone))
      expect({ base, code: again.code, said: again.err }).toEqual({ base, code: 0, said: '' })
      expect(again.last).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: sent } })
      expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
      expect(fs.readFileSync(path.join(clone, 'film-parts.json'), 'utf8')).toBe(P.PARTS_FOLDER_MARK)
      expect(fs.lstatSync(path.join(clone, 'film-parts.json'), { bigint: true }).nlink).toBe(1n)
      said.push(`${base}: ${left.length} names stood there, the mark and its first name one file; the same line again: code 0, DONE, ${sent} parts sent, the folder holds its mark alone`)
    }
    expect(eachPartOnce(origin)).toBe(8)
    console.log(`MEASURED (${process.platform}) a send ended hard between the two steps that give a mark its name. ${said.join('. ')}`)
  })

  it('a folder is written through in the way the system allows: opened for reading, and where the system refuses that, opened for reading and writing; where it refuses both, the answer is no, nothing is thrown and nothing is left open', () => {
    const dir = room()
    fs.writeFileSync(path.join(dir, 'stand-in'), '')
    const real = { open: fs.openSync, close: fs.closeSync, fsync: fs.fsyncSync }
    const no = (step: string) => Object.assign(new Error(`EPERM: operation not permitted, ${step}`), { code: 'EPERM', syscall: step })
    /** A system that answers as it is told to: which ways of opening a folder it allows, and for which of them the writing through. */
    const system = (opens: string[], throughs: string[]) => {
      const tried: string[] = []
      const ways = new Map<number, string>()
      vi.spyOn(fs, 'openSync').mockImplementation(((_p: fs.PathLike, way: string) => {
        tried.push(`open ${way}`)
        if (!opens.includes(way)) throw no('open')
        // (the handle is a real one, of a file of the test: the folder itself is asked nothing here)
        const fd = real.open(path.join(dir, 'stand-in'), 'r')
        ways.set(fd, way)
        return fd
      }) as typeof fs.openSync)
      vi.spyOn(fs, 'fsyncSync').mockImplementation((fd) => {
        const way = ways.get(fd) ?? '?'
        tried.push(`through ${way}`)
        if (!throughs.includes(way)) throw no('fsync')
      })
      vi.spyOn(fs, 'closeSync').mockImplementation((fd) => {
        ways.delete(fd)
        return real.close(fd)
      })
      try {
        return { answer: P.folderThrough(dir), tried, leftOpen: ways.size }
      } finally {
        vi.restoreAllMocks()
      }
    }
    // as Linux and macOS answer: the first way
    expect(system(['r', 'r+'], ['r', 'r+'])).toEqual({ answer: true, tried: ['open r', 'through r'], leftOpen: 0 })
    // a system that opens a folder for reading and refuses to write that through: the second way
    expect(system(['r', 'r+'], ['r+'])).toEqual({ answer: true, tried: ['open r', 'through r', 'open r+', 'through r+'], leftOpen: 0 })
    // a system that does not open a folder for reading at all
    expect(system(['r+'], ['r+'])).toEqual({ answer: true, tried: ['open r', 'open r+', 'through r+'], leftOpen: 0 })
    // a system that refuses both: the answer is no, nothing is thrown, and no handle is left open
    expect(system(['r', 'r+'], [])).toEqual({ answer: false, tried: ['open r', 'through r', 'open r+', 'through r+'], leftOpen: 0 })
    expect(system([], [])).toEqual({ answer: false, tried: ['open r', 'open r+'], leftOpen: 0 })
    // AND THIS MACHINE, AS IT IS: what it answers to each way, and what the tool's function makes of it
    const asked = (way: string) => {
      let fd: number | undefined
      try {
        fd = fs.openSync(dir, way)
      } catch (e: any) {
        return `the opening is refused (${e?.code})`
      }
      try {
        fs.fsyncSync(fd)
        return 'written through'
      } catch (e: any) {
        return `opened, and the writing through is refused (${e?.code})`
      } finally {
        fs.closeSync(fd)
      }
    }
    const [reading, writing] = [asked('r'), asked('r+')]
    const here = P.folderThrough(dir)
    expect(here).toBe(reading === 'written through' || writing === 'written through')
    expect(fs.readdirSync(dir)).toEqual(['stand-in'])
    console.log(`MEASURED (${process.platform}) a folder written through by node on this system. Opened for reading: ${reading}. Opened for reading and writing: ${writing}. The tool's function answers ${here}: the folder of a mark is ${here ? 'written through here' : 'NOT written through here, and the call goes on without that step'}`)
  })
})

/** The line of a send as a command, as Claude Code calls it on the PC, with the sizes of these tests. */
const lineOf = (f: Film, origin: string, clone: string) => ['send', '--film', f.film, '--clone', clone, '--repo', origin, '--branch', BRANCH, '--part-bytes', String(PART), '--push-bytes', String(2 * PART), '--gap', '0', '--minutes', '0']
/** The tool as a command that runs on beside the test. */
function startCli(args: string[], o: { cwd?: string; env?: Record<string, string> } = {}) {
  const child = spawn(process.execPath, [TOOL, ...args], { cwd: o.cwd, env: { ...process.env, ...o.env }, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
  let out = ''
  let err = ''
  child.stdout.on('data', (c) => (out += c))
  child.stderr.on('data', (c) => (err += c))
  const ended = new Promise<number | string | null>((r) => child.once('exit', (code, signal) => r(code ?? signal)))
  return { pid: child.pid!, ended, out: () => out, err: () => err }
}
/**
 * A SEND THAT STOPS IN THE MIDDLE OF THE MAKING OF A MARK: a program of its own that uses the tool's library as
 * it is, except that at the step that is named it writes down its number and never comes back. There the test
 * ends it, as a power cut would. 'before-the-bytes': the file under the mark's other name is made and holds
 * nothing yet. 'before-the-name': that file holds the whole mark, written through, and has not been given the
 * mark's name yet. 'between-the-names': the mark's name was given to it, as its second name, and its first name
 * has not been taken away yet: one file under both. The mark is the parts folder's, or the one whose name the
 * last word gives (film-parts.at-work: the mark of a send at work).
 */
function stopsAtTheMark(root: string) {
  const driver = path.join(root, 'stops-at-the-mark.mjs')
  fs.writeFileSync(
    driver,
    [
      `import fs from 'node:fs'`,
      `import path from 'node:path'`,
      `import { pathToFileURL } from 'node:url'`,
      WHOLE,
      `const [lib, pidFile, where, film, clone, origin, branch, mark = 'film-parts.json'] = process.argv.slice(2)`,
      `const P = await import(pathToFileURL(lib).href)`,
      `const other = new RegExp('^' + mark.replace(/[.]/g, '[.]') + '[.][0-9]+-[0-9a-f]{8}[.]new$')`,
      `const real = { open: fs.openSync, write: fs.writeFileSync, rename: fs.renameSync, link: fs.linkSync, unlink: fs.unlinkSync }`,
      `const stop = () => {`,
      `  whole(pidFile, String(process.pid))`,
      `  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0)`,
      `}`,
      `let made = -1`,
      `fs.openSync = (p, ...more) => {`,
      `  const fd = real.open(p, ...more)`,
      `  if (more[0] === 'wx' && other.test(path.basename(String(p)))) made = fd`,
      `  return fd`,
      `}`,
      `fs.writeFileSync = (to, ...more) => {`,
      `  if (where === 'before-the-bytes' && to === made) stop()`,
      `  return real.write(to, ...more)`,
      `}`,
      `// (the step that gives the name: a second name from version 1.4.4 on, a renaming before)`,
      `fs.renameSync = (from, to) => {`,
      `  if (where === 'before-the-name' && other.test(path.basename(String(from)))) stop()`,
      `  return real.rename(from, to)`,
      `}`,
      `let given = false`,
      `fs.linkSync = (from, to) => {`,
      `  const its = other.test(path.basename(String(from)))`,
      `  if (where === 'before-the-name' && its) stop()`,
      `  const r = real.link(from, to)`,
      `  if (its) given = true`,
      `  return r`,
      `}`,
      `fs.unlinkSync = (p) => {`,
      `  if (where === 'between-the-names' && given && other.test(path.basename(String(p)))) stop()`,
      `  return real.unlink(p)`,
      `}`,
      `await P.send({ film, clone, repo: origin, branch, partBytes: ${PART}, pushBytes: ${2 * PART}, gap: 0, minutes: 0 })`,
    ].join('\n'),
  )
  return driver
}
/**
 * THE END FROM OUTSIDE THAT NOTHING CAN ANSWER, as a power cut gives it or an end of the whole tree: the program
 * and all that it started, at once, with no word to any of them. The program itself goes first, so that no line
 * of its own ending can run; then every program that had it as a forebear when the list was read. On Windows the
 * system's own taskkill ends the tree as a whole. `also` names programs that the test itself knows by number (the
 * one that holds git): they end in the same way, whether the system still counts them to that tree or not.
 */
function endTreeHard(pid: number, ...also: number[]) {
  if (process.platform === 'win32') {
    spawnSync(path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/T', '/F', '/PID', String(pid)], { windowsHide: true })
    for (const p of also) endNow(p)
    return
  }
  const rows = spawnSync('ps', ['-A', '-o', 'pid=', '-o', 'ppid='], { encoding: 'utf8' })
    .stdout.split('\n')
    .map((l) => l.trim().split(/\s+/).map(Number))
    .filter((r) => r.length === 2 && r.every((n) => Number.isSafeInteger(n) && n > 0))
  const family = [pid]
  for (let i = 0; i < family.length; i++) for (const [p, parent] of rows) if (parent === family[i] && !family.includes(p)) family.push(p)
  for (const p of [...family, ...also]) endNow(p)
}
/** Waits for what `check` gives, and says what did not come. */
async function until<T>(what: string, check: () => T | null | undefined | false | '', ms = 120_000): Promise<T> {
  for (const end = Date.now() + ms; ; ) {
    const v = check()
    if (v) return v
    if (Date.now() > end) throw new Error(`${what} did not come within ${ms} ms`)
    await new Promise((r) => setTimeout(r, 20))
  }
}
/** Every file under a folder, by its path from there (with /) and its bytes. */
function filesIn(dir: string): { name: string; bytes: number }[] {
  const out: { name: string; bytes: number }[] = []
  const walk = (d: string, rel: string) => {
    let names: fs.Dirent[] = []
    try {
      names = fs.readdirSync(d, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of names) {
      if (e.isDirectory()) walk(path.join(d, e.name), `${rel}${e.name}/`)
      else {
        try {
          out.push({ name: `${rel}${e.name}`, bytes: fs.statSync(path.join(d, e.name)).size })
        } catch {
          // a file that went away between the two looks
        }
      }
    }
  }
  walk(dir, '')
  return out.sort((a, b) => (a.name < b.name ? -1 : 1))
}
/** git's own locks under a folder: every file whose name ends with .lock. */
const locksIn = (dir: string) => filesIn(dir).map((x) => x.name).filter((n) => n.endsWith('.lock'))
/** What the tool's own folder in a parts folder holds: the git folders of calls, and their records. */
const callsIn = (clone: string) => {
  try {
    return fs.readdirSync(path.join(clone, P.SCRATCH_HOME)).sort()
  } catch {
    return []
  }
}
/**
 * A FAR END THAT STOPS IN THE MIDDLE OF HANDING OUT A BRANCH. git lets the one who serves a repository name a
 * program that packs what is handed out (uploadpack.packObjectsHook, which git takes from the user's own settings
 * alone). The program made here runs git's own packer, hands on the first half of what that gave, writes down its
 * number and waits. So the git that fetches stands in the middle of its pack for as long as a test wants: with
 * its lock on its list of shallow commits held, and its half pack on disk. While the file `hold` is not there the
 * program hands on everything. A command gets these settings by its environment (`env`).
 */
function farEndHeld(root: string) {
  const dir = path.join(root, 'far-end')
  fs.mkdirSync(dir, { recursive: true })
  const pidFile = path.join(dir, 'packer.pid')
  const hold = path.join(dir, 'hold')
  const script = path.join(dir, 'half.mjs')
  fs.writeFileSync(
    script,
    [
      `import fs from 'node:fs'`,
      `import { spawn } from 'node:child_process'`,
      WHOLE,
      `const [pidFile, hold, ...packer] = process.argv.slice(2)`,
      `const child = spawn(packer[0], packer.slice(1), { stdio: ['inherit', 'pipe', 'inherit'], windowsHide: true })`,
      `const got = []`,
      `child.stdout.on('data', (c) => got.push(c))`,
      `child.on('close', (code) => {`,
      `  const all = Buffer.concat(got)`,
      `  if (!fs.existsSync(hold)) return process.stdout.write(all, () => process.exit(code ?? 1))`,
      `  process.stdout.write(all.subarray(0, Math.floor(all.length / 2)), () => {`,
      `    whole(pidFile, String(process.pid))`,
      `    setInterval(() => {}, 1000)`,
      `  })`,
      `})`,
    ].join('\n'),
  )
  const quoted = (p: string) => `\\"${p.replace(/\\/g, '/')}\\"`
  const settings = path.join(dir, 'gitconfig')
  fs.writeFileSync(settings, `[uploadpack]\n\tpackObjectsHook = "${quoted(process.execPath)} ${quoted(script)} ${quoted(pidFile)} ${quoted(hold)}"\n`)
  return { env: { GIT_CONFIG_GLOBAL: settings }, pidFile, hold }
}
/**
 * A CALL IN WHICH GIT STOPS IN THE MIDDLE OF WRITING A NAME. The tool tells git to look for hooks in an empty
 * folder of its own, by its whole path, so nothing of the machine can hold git there. The call is therefore a
 * program of its own here that uses the tool's library with git as it is, except for one thing: where the tool
 * names its empty folder of hooks, this program names another, by its whole path too. In that folder lies the
 * one hook that git runs while it holds its lock on a name it writes (reference-transaction, at "prepared"). For
 * the name `ref`, and while the file `hold` is there, the hook writes down its number and waits: git stands
 * there with its own lock on disk. Nothing of the tool is changed for this, and the lock is git's own.
 */
function namesHeld(root: string, ref: string) {
  const dir = path.join(root, 'held')
  const hooks = path.join(dir, 'hooks')
  fs.mkdirSync(hooks, { recursive: true })
  const pidFile = path.join(dir, 'hook.pid')
  const hold = path.join(dir, 'hold')
  const script = path.join(dir, 'held.mjs')
  fs.writeFileSync(
    script,
    [
      `import fs from 'node:fs'`,
      WHOLE,
      `const [pidFile, hold, ref, state] = process.argv.slice(2)`,
      `let text = ''`,
      `process.stdin.on('data', (c) => (text += c))`,
      `process.stdin.on('end', () => {`,
      `  if (state !== 'prepared' || !fs.existsSync(hold) || !text.split('\\n').some((l) => l.split(' ')[2] === ref)) process.exit(0)`,
      `  whole(pidFile, String(process.pid))`,
      `  setInterval(() => {}, 1000)`,
      `})`,
    ].join('\n'),
  )
  const slash = (p: string) => p.replace(/\\/g, '/')
  fs.writeFileSync(path.join(hooks, 'reference-transaction'), `#!/bin/sh\nexec "${slash(process.execPath)}" "${slash(script)}" "${slash(pidFile)}" "${slash(hold)}" "${ref}" "$@"\n`, { mode: 0o755 })
  const driver = path.join(dir, 'driver.mjs')
  fs.writeFileSync(
    driver,
    [
      `import { pathToFileURL } from 'node:url'`,
      `const [lib, hooks, film, clone, origin, branch] = process.argv.slice(2)`,
      `const P = await import(pathToFileURL(lib).href)`,
      `const git = (args, o) => P.runGit(args, o?.hooks ? { ...o, hooks } : o)`,
      `await P.send({ film, clone, repo: origin, branch, partBytes: ${PART}, pushBytes: ${2 * PART}, gap: 0, minutes: 0, git })`,
    ].join('\n'),
  )
  /** The call, as a program that runs on beside the test. */
  const start = (f: Film, origin: string, clone: string) => {
    const child = spawn(process.execPath, [driver, LIB, hooks, f.film, clone, origin, BRANCH], { stdio: 'ignore', windowsHide: true })
    return { pid: child.pid!, ended: new Promise<void>((r) => child.once('exit', () => r())) }
  }
  return { start, pidFile, hold }
}
/** Every part on the branch came to origin in one commit alone. */
function eachPartOnce(origin: string) {
  const commits = commitsOf(origin)
  const born = new Map<string, number>()
  commits.forEach((c, i) => {
    const before = i ? treeAt(origin, commits[i - 1]) : new Map<string, string>()
    for (const p of treeAt(origin, c).keys()) if (p.endsWith('.part') && !before.has(p)) born.set(p, (born.get(p) ?? 0) + 1)
  })
  return [...born.values()].every((n) => n === 1) ? born.size : -1
}
/**
 * The same line again after a hard end, as a command, until what the dead call left is gone from the parts folder
 * (four calls at most). Every one of these calls must end DONE with code 0. Where a program that was just ended
 * still holds a file (Windows), the first of them cannot take the folder away yet, and the next one does.
 */
function sameLineAgain(line: string[], clone: string, cwd?: string) {
  const first = cli(line, cwd)
  let calls = 1
  let removed = first.last?.leftoversRemoved ?? 0
  let all = first.code === 0 && first.last?.state === 'DONE'
  const said = [...first.lines]
  while (all && fs.readdirSync(clone).length > 1 && calls < 4) {
    const next = cli(line, cwd)
    calls += 1
    removed += next.last?.leftoversRemoved ?? 0
    all = next.code === 0 && next.last?.state === 'DONE'
    said.push(...next.lines)
  }
  return { first, calls, removed, all, said }
}

/** Every step for which git documents a hook (githooks, git 2.54): a hook of every name is laid, so that none is missed. */
const HOOK_EVENTS = ['applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit', 'pre-rebase', 'post-checkout', 'post-merge', 'pre-push', 'pre-receive', 'update', 'proc-receive', 'post-receive', 'post-update', 'reference-transaction', 'push-to-checkout', 'pre-auto-gc', 'post-rewrite', 'sendemail-validate', 'fsmonitor-watchman', 'p4-changelist', 'p4-prepare-changelist', 'p4-post-changelist', 'p4-pre-submit', 'post-index-change']
/**
 * A WHOLE SENDING BESIDE HOOKS THAT WRITE A MARK WHEN THEY RUN: send, then sums, then join of every film, in one
 * program that uses the tool's library with git as it is. A hook of every name lies in each place where git
 * would look for it if the tool said nothing:
 * - `git-folder`: in the hooks folder of every git folder the tool makes, laid there the moment git has made it;
 * - `named`: in a folder that a setting names (core.hooksPath), where `named` is asked for;
 * - `defined`: a setting defines the hook by itself (hook.<name>.command, git from 2.54 on), where asked for;
 * - `called-from`: in a folder .film-parts-no-hooks where the program is called from, which a version before
 *   1.4.1 named to git without a path.
 * The settings are a file of the test's own, handed to the program by its environment alone (GIT_CONFIG_GLOBAL);
 * no setting of the user or of the machine is read or changed. A hook writes down the git folder it ran for,
 * under marks/near, or under marks/far when it ran at the far end. The far end is a folder of this machine here
 * and stands for GitHub: what runs there is the far end's own matter, no word of the tool reaches it, and its
 * marks show that these very hooks can run during this very sending.
 */
function hookedSending(root: string, how: { named?: boolean; defined?: boolean } = {}) {
  const dir = path.join(root, 'hooked')
  const from = path.join(dir, 'called-from')
  const marks = path.join(dir, 'marks')
  for (const side of ['near', 'far']) fs.mkdirSync(path.join(marks, side), { recursive: true })
  const slash = (p: string) => p.replace(/\\/g, '/')
  const says = (event: string, where: string) => `case "$(pwd)" in */origin.git) side=far;; *) side=near;; esac; echo "$GIT_DIR" >> "${slash(marks)}/$side/${event}.${where}"`
  const lay = (folder: string, where: string) => {
    fs.mkdirSync(folder, { recursive: true })
    for (const e of HOOK_EVENTS) fs.writeFileSync(path.join(folder, e), `#!/bin/sh\n${says(e, where)}\nexit 0\n`, { mode: 0o755 })
    return folder
  }
  const origin = makeOrigin(root)
  const f = makeFilm(root, THREE())
  const template = lay(path.join(dir, 'for-a-git-folder'), 'git-folder')
  lay(path.join(origin, 'hooks'), 'git-folder')
  lay(path.join(from, '.film-parts-no-hooks'), 'called-from')
  const named = lay(path.join(dir, 'named-by-a-setting'), 'named')
  const quoted = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  const settingsOf = (h: { named?: boolean; defined?: boolean }, name: string) => {
    const file = path.join(dir, name)
    fs.writeFileSync(file, `${h.named ? `[core]\n\thooksPath = ${quoted(slash(named))}\n` : ''}${h.defined ? HOOK_EVENTS.map((e) => `[hook "mark-${e}"]\n\tevent = ${e}\n\tcommand = ${quoted(says(e, 'defined'))}\n`).join('') : ''}`)
    return { GIT_CONFIG_GLOBAL: file, GIT_CONFIG_NOSYSTEM: '1' }
  }
  const driver = path.join(dir, 'driver.mjs')
  fs.writeFileSync(
    driver,
    [
      `import fs from 'node:fs'`,
      `import path from 'node:path'`,
      `import { pathToFileURL } from 'node:url'`,
      `const [lib, template, film, clone, origin, branch, out, scratch] = process.argv.slice(2)`,
      `const P = await import(pathToFileURL(lib).href)`,
      `let folders = 0`,
      `const git = async (args, o) => {`,
      `  const r = await P.runGit(args, o)`,
      `  let i = 0`,
      `  while (args[i] === '-c' || args[i] === '-C') i += 2`,
      `  if (args[i] === 'init' && r.code === 0) {`,
      `    fs.cpSync(template, path.join(args.at(-1), 'hooks'), { recursive: true })`,
      `    folders++`,
      `  }`,
      `  return r`,
      `}`,
      `const sent = await P.send({ film, clone, repo: origin, branch, partBytes: ${PART}, pushBytes: ${2 * PART}, gap: 0, minutes: 0, git })`,
      `const sums = await P.sums({ repo: origin, branch, manifestSha256: sent.manifestSha256, scratch, git })`,
      `const joined = []`,
      `for (const f of sums.files) joined.push((await P.join({ repo: origin, branch, name: f.name, out: path.join(out, f.name), manifestSha256: sent.manifestSha256, scratch, git })).state)`,
      `process.stdout.write(JSON.stringify({ folders, sent: sent.state, sums: sums.state, joined }))`,
    ].join('\n'),
  )
  const marksOf = (side: 'near' | 'far') => fs.readdirSync(path.join(marks, side)).sort()
  const r = spawnSync(process.execPath, [driver, LIB, template, f.film, path.join(root, 'parts'), origin, BRANCH, path.join(root, 'joined'), path.join(root, 'scratch')], { cwd: from, env: { ...process.env, ...settingsOf(how, 'of-the-sending.gitconfig') }, encoding: 'utf8', windowsHide: true })
  let answer: any = null
  try {
    answer = JSON.parse(r.stdout)
  } catch {
    answer = null
  }
  const after = { code: r.status, said: r.stderr, answer, near: marksOf('near'), far: marksOf('far') }
  /**
   * THE SAME HOOKS BESIDE GIT AS IT IS, WITHOUT THE TOOL, after the sending: a name is written in a git folder of
   * the test's own, once for each way a hook was laid. Answers the marks that hooks wrote on this side then.
   */
  const withoutTheTool = () => {
    const ctl = path.join(dir, 'without-the-tool.git')
    const git = (args: string[], h: { named?: boolean; defined?: boolean }, input?: string) => {
      const c = spawnSync('git', args, { cwd: from, env: { ...process.env, ...settingsOf(h, 'without-the-tool.gitconfig') }, input, encoding: 'utf8', windowsHide: true })
      if (c.status !== 0) throw new Error(`git ${args.join(' ')}: ${c.stderr}`)
      return c.stdout.trim()
    }
    git(['init', '--quiet', '--bare', '--template=', ctl], {})
    const blob = git(['--git-dir', ctl, 'hash-object', '-w', '--stdin'], {}, 'a name is written\n')
    const ran = (h: { named?: boolean; defined?: boolean }, more: string[] = []) => {
      const before = new Set(marksOf('near'))
      git([...more, '--git-dir', ctl, 'update-ref', `refs/names/n${before.size}`, blob], h)
      return marksOf('near').filter((n) => !before.has(n))
    }
    const empty = ran({})
    fs.cpSync(template, path.join(ctl, 'hooks'), { recursive: true })
    return { empty, gitFolder: ran({}), named: ran({ named: true }), defined: ran({ defined: true }), calledFrom: ran({}, ['-c', 'core.hooksPath=.film-parts-no-hooks']) }
  }
  return { ...after, withoutTheTool }
}

describe('film-parts: no hook of the machine runs in a git folder of this tool', () => {
  it('a whole sending (send, sums, join) beside hooks of every name that write a mark when they run: in the hooks folder of each git folder the tool makes, in a folder that a setting of the test names, and in a folder .film-parts-no-hooks where the tool is called from; no mark is written on the side of the tool', () => {
    for (const how of [{}, { named: true }]) {
      const s = hookedSending(room(), how)
      expect({ code: s.code, said: s.said }).toEqual({ code: 0, said: '' })
      expect(s.answer).toMatchObject({ sent: 'DONE', sums: 'DONE', joined: ['DONE', 'DONE', 'DONE'] })
      // the hooks lay in every git folder the tool made: the one of send, and those of sums and of each join
      expect(s.answer.folders).toBeGreaterThanOrEqual(3)
      // NO MARK FILE EXISTS on the side of the tool after the whole sending
      expect(s.near).toEqual([])
      // and these very hooks can run here, and did during this sending: at the far end, which is not the tool's
      expect(s.far).toContain(`pre-receive.${how.named ? 'named' : 'git-folder'}`)
      // the same hooks beside git as it is, without the tool: each way of laying one is live on this machine
      const live = s.withoutTheTool()
      expect(live.empty).toEqual([])
      expect(live.gitFolder).toEqual(['reference-transaction.git-folder'])
      expect(live.named).toEqual(['reference-transaction.named'])
      expect(live.calledFrom).toEqual(['reference-transaction.called-from'])
      console.log(`MEASURED (${process.platform}, ${spawnSync('git', ['--version'], { encoding: 'utf8' }).stdout.trim()}) a whole sending beside hooks of ${HOOK_EVENTS.length} names ${how.named ? 'in a folder that a setting of the test names' : 'in the hooks folder of each of the ' + s.answer.folders + ' git folders the tool made'}, and in .film-parts-no-hooks where it was called from: no mark on the side of the tool; at the far end, which is not the tool's, ${s.far.length} marks (${s.far.map((n) => n.split('.')[0]).join(', ')}). Without the tool the same hooks ran: ${[...live.gitFolder, ...live.named, ...live.calledFrom].join(', ')}`)
    }
  }, 180_000)

  it('a hook that a setting defines by itself (git from 2.54 on) does not run either: a whole sending beside such hooks for every step, and no mark is written on the side of the tool', () => {
    const s = hookedSending(room(), { defined: true })
    expect({ code: s.code, said: s.said }).toEqual({ code: 0, said: '' })
    expect(s.answer).toMatchObject({ sent: 'DONE', sums: 'DONE', joined: ['DONE', 'DONE', 'DONE'] })
    // NO MARK FILE EXISTS on the side of the tool after the whole sending
    expect(s.near).toEqual([])
    // whether this git knows such hooks at all: beside git as it is, without the tool, the same settings start one or do not
    const live = s.withoutTheTool()
    const knows = live.defined.includes('reference-transaction.defined')
    expect(live.defined).toEqual(knows ? ['reference-transaction.defined'] : [])
    // where it knows them, they ran during this very sending at the far end, which is not the tool's
    if (knows) expect(s.far).toContain('pre-receive.defined')
    else expect(s.far.filter((n) => n.endsWith('.defined'))).toEqual([])
    console.log(
      `MEASURED (${process.platform}, ${spawnSync('git', ['--version'], { encoding: 'utf8' }).stdout.trim()}) a whole sending beside hooks that settings of the test define for ${HOOK_EVENTS.length} steps: no mark on the side of the tool. ${
        knows
          ? `This git starts such hooks: without the tool one ran (${live.defined.join(', ')}), and during the sending ${s.far.filter((n) => n.endsWith('.defined')).length} ran at the far end, which is not the tool's (${s.far.filter((n) => n.endsWith('.defined')).map((n) => n.split('.')[0]).join(', ')})`
          : 'This git knows no such hooks (it is older than 2.54): without the tool none ran either, so on this machine the test says nothing about them'
      }`,
    )
  }, 180_000)
})

describe('film-parts: a send that was ended hard, with none of its own ending run, and the same line again', () => {
  it("send is ended hard in the middle of its shallow fetch, with all that it had started: git's lock and its half pack stay in the git folder of that call alone, and the same line again goes on to DONE with no act by hand", async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    const line = lineOf(f, origin, clone)
    // a sending under way: a call before sent two of its eight parts and broke. It worked in a parts folder of its
    // own, so that the folder of this line has to fetch the head of the branch under every version of the tool
    // (one before 1.4.0 kept what it had fetched in the parts folder, and fetched only what it did not know)
    const w = watched((word_, _args, n) => {
      if (word_ === 'push' && n === 3) throw new Error('the machine went down')
      return undefined
    })
    await expect(sendIt(f, origin, path.join(root, 'parts-of-the-call-before'), { git: w.git }).run).rejects.toThrow('the machine went down')
    const before = headOf(origin)!
    expect([...treeAt(origin, before).keys()].filter((p) => p.endsWith('.part')).length).toBe(2)
    expect(fs.existsSync(clone)).toBe(false)
    const beside = () =>
      fs
        .readdirSync(root)
        .filter((n) => n !== 'parts')
        .sort()
        .join(' ')
    // (the machine's own place for scratch is shared with every other call of the tool on this machine: what is
    // looked for there is a folder or a record that carries the number of this call)
    const elsewhere = (pid: number) => {
      try {
        return fs.readdirSync(path.join(os.tmpdir(), P.SCRATCH_HOME)).filter((n) => n.startsWith(`${P.HOST}-${pid}-`))
      } catch {
        return []
      }
    }
    const far = farEndHeld(root)
    fs.writeFileSync(far.hold, '')
    const besideBefore = beside()

    // THE CALL: the same line as a command. It must fetch the head of the branch (a git folder of its own knows
    // nothing yet), and the far end stops in the middle of handing it out
    const call = startCli(line, { env: far.env })
    const packer = await until('the far end in the middle of its pack', () => numberIn(far.pidFile))
    const lock = await until("git's lock on its list of shallow commits", () => locksIn(clone).find((n) => n.endsWith('/shallow.lock')), 30_000)
    const dead = path.dirname(path.join(clone, lock))
    const halfPack = () => filesIn(path.join(dead, 'objects', 'pack')).filter((x) => x.name.startsWith('tmp_pack_'))
    await until("git's half pack", () => halfPack().length > 0, 30_000)

    // THE HARD END, in the middle of that fetch
    endTreeHard(call.pid, packer)
    const code = await call.ended
    expect(await goneWithin(packer, 30_000)).toBe(true)
    expect(call.out()).not.toContain('"state"')
    // what lies on disk now (read here, looked at below: first comes what the same line does)
    const after = { top: fs.readdirSync(clone).sort(), calls: callsIn(clone), locks: locksIn(clone), files: filesIn(dead), half: halfPack(), bytes: P.dirBytes(clone), beside: beside(), elsewhere: elsewhere(call.pid) }

    // THE SAME LINE AGAIN, with nothing done between
    fs.rmSync(far.hold)
    const again = sameLineAgain(line, clone)
    expect({ code: again.first.code, said: again.first.err }).toEqual({ code: 0, said: '' })
    expect(again.first.last).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 6 } })
    expect(again.all).toBe(true)
    expect(eachPartOnce(origin)).toBe(8)
    expect(g(origin, ['merge-base', '--is-ancestor', before, headOf(origin)!])).toBe('')
    expect(await P.sums({ repo: origin, branch: BRANCH })).toMatchObject({ ok: true, state: 'DONE', parts: 8 })

    // WHAT THE HARD END LEFT: in the parts folder the mark of a send at work and the tool's own folder, in that the
    // git folder of the call and its record, and in that git folder git's lock and its half pack. Nothing else
    // came to the parts folder, to the room around it, or to the machine's own place for scratch
    expect(after.top).toEqual(['film-parts.at-work', 'film-parts.json', P.SCRATCH_HOME].sort())
    const id = path.basename(dead)
    expect(id).toMatch(new RegExp(`^${P.HOST}-${call.pid}-[0-9a-f]{8}$`))
    expect(after.calls).toEqual([id, `${id}.owner`])
    expect(after.locks).toContain(`${P.SCRATCH_HOME}/${id}/shallow.lock`)
    expect(after.half.length).toBe(1)
    expect(after.beside).toBe(besideBefore)
    expect(after.elsewhere).toEqual([])
    // AND AFTER THE SAME LINE: the folder of the dead call is gone, by its record, and the call said so; the parts
    // folder holds its mark alone
    expect(again.removed).toBe(1)
    expect(again.said).toContain(`1 git folder that an earlier call left in ${clone} was taken away`)
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    if (process.platform !== 'win32') expect(again.calls).toBe(1)
    expect(beside()).toBe(besideBefore)
    console.log(
      `MEASURED (${process.platform}) a send ended hard in the middle of its shallow fetch (ended with ${code}): its git folder held ${after.files.length} files, ${after.files.reduce((a, x) => a + x.bytes, 0)} bytes, with git's ${after.locks.map((n) => path.basename(n)).join(', ')} and a half pack of ${after.half[0].bytes} bytes; the parts folder held ${after.bytes} bytes in all (${after.top.join(', ')}). The same line again: code 0, DONE, 6 parts sent; the folder of the dead call was taken away by call ${again.calls} after the hard end`,
    )
  }, 180_000)

  it("send is ended hard while git writes a name (the fetch's own, and the branch's after a push), with git's lock on that name on disk: the same line again goes on to DONE", async () => {
    for (const [ref, parts] of [
      [`refs/heads/${BRANCH}`, 8],
      ['refs/film-parts/origin', 6],
    ] as const) {
      const root = room()
      const origin = makeOrigin(root)
      const f = makeFilm(root, THREE())
      const clone = path.join(root, 'parts')
      const line = lineOf(f, origin, clone)
      if (ref === 'refs/film-parts/origin') {
        // (a head stands on origin only when a call before sent something: then this call fetches it. That call
        // worked in a parts folder of its own, so that every version of the tool has to fetch here: see above)
        const w = watched((word_, _args, n) => {
          if (word_ === 'push' && n === 3) throw new Error('the machine went down')
          return undefined
        })
        await expect(sendIt(f, origin, path.join(root, 'parts-of-the-call-before'), { git: w.git }).run).rejects.toThrow('the machine went down')
      }
      const held = namesHeld(root, ref)
      fs.writeFileSync(held.hold, '')
      const call = held.start(f, origin, clone)
      const hook = await until(`git in the middle of writing ${ref}`, () => numberIn(held.pidFile))
      const locks = locksIn(clone)
      const calls = callsIn(clone)
      // THE HARD END, while git holds its lock on that name
      endTreeHard(call.pid, hook)
      await call.ended
      expect(await goneWithin(hook, 30_000)).toBe(true)
      const left = locksIn(clone)
      const pushed = [...treeAt(origin, headOf(origin)!).keys()].filter((p) => p.endsWith('.part')).length

      // THE SAME LINE AGAIN, as a command, with nothing done between
      fs.rmSync(held.hold)
      const again = sameLineAgain(line, clone)
      expect({ code: again.first.code, said: again.first.err }).toEqual({ code: 0, said: '' })
      expect(again.first.last).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts } })
      expect(again.all).toBe(true)
      expect(eachPartOnce(origin)).toBe(8)

      // git's own lock on the name stood on disk, in the git folder of that call, and was still there after the end
      const id = calls.find((n) => !n.endsWith('.owner'))!
      expect(id).toMatch(new RegExp(`^${P.HOST}-${call.pid}-[0-9a-f]{8}$`))
      expect(locks).toContain(`${P.SCRATCH_HOME}/${id}/${ref}.lock`)
      expect(left).toContain(`${P.SCRATCH_HOME}/${id}/${ref}.lock`)
      expect(again.removed).toBe(1)
      expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
      console.log(`MEASURED (${process.platform}) a send ended hard while git wrote ${ref}: git's ${left.map((n) => n.split('/').slice(2).join('/')).join(', ')} stayed in the git folder of that call; origin held ${pushed} of 8 parts. The same line again: code 0, DONE, ${parts} parts sent; the folder of the dead call was taken away by call ${again.calls} after the hard end`)
    }
  }, 180_000)

  it("send is ended hard while git's settings in its git folder are written, with git's lock on them on disk: the same line again goes on to DONE", async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    // git holds its lock on its settings for less than a moment, too short to end a call in it. So the call is a
    // program of its own here that uses the tool's library with git as it is, except for the one step that names
    // origin in the settings: there git's lock is laid as git lays it, and the step never comes back
    const driver = path.join(root, 'driver.mjs')
    const pidFile = path.join(root, 'driver.pid')
    fs.writeFileSync(
      driver,
      [
        `import fs from 'node:fs'`,
        `import path from 'node:path'`,
        `import { pathToFileURL } from 'node:url'`,
        WHOLE,
        `const [lib, pidFile, film, clone, origin, branch] = process.argv.slice(2)`,
        `const P = await import(pathToFileURL(lib).href)`,
        `const git = (args, o) => {`,
        `  if (!(args[0] === 'config' && args[1] === 'remote.origin.url' && o?.gitDir)) return P.runGit(args, o)`,
        `  fs.writeFileSync(path.join(o.gitDir, 'config.lock'), fs.readFileSync(path.join(o.gitDir, 'config')))`,
        `  whole(pidFile, String(process.pid))`,
        `  setInterval(() => {}, 1000)`,
        `  return new Promise(() => {})`,
        `}`,
        `await P.send({ film, clone, repo: origin, branch, partBytes: ${PART}, pushBytes: ${2 * PART}, gap: 0, minutes: 0, git })`,
      ].join('\n'),
    )
    const child = spawn(process.execPath, [driver, LIB, pidFile, f.film, clone, origin, BRANCH], { stdio: 'ignore', windowsHide: true })
    const ended = new Promise((r) => child.once('exit', r))
    const pid = await until('the call in the middle of writing the settings', () => numberIn(pidFile))
    expect(pid).toBe(child.pid)
    const locks = locksIn(clone)
    const calls = callsIn(clone)
    // THE HARD END
    endTreeHard(pid)
    await ended

    // THE SAME LINE AGAIN, as a command, with nothing done between
    const again = sameLineAgain(lineOf(f, origin, clone), clone)
    expect({ code: again.first.code, said: again.first.err }).toEqual({ code: 0, said: '' })
    expect(again.first.last).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 8 } })
    expect(again.all).toBe(true)

    const id = calls.find((n) => !n.endsWith('.owner'))!
    expect(id).toMatch(new RegExp(`^${P.HOST}-${pid}-[0-9a-f]{8}$`))
    expect(locks).toEqual([`${P.SCRATCH_HOME}/${id}/config.lock`])
    expect(again.removed).toBe(1)
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    console.log(`MEASURED (${process.platform}) a send ended hard while the settings of its git folder were written: git's config.lock (laid by the test as git lays it) stayed in the git folder of that call. The same line again: code 0, DONE, 8 parts sent; the folder of the dead call was taken away by call ${again.calls} after the hard end`)
  })

  it('what calls that were ended hard left in a parts folder is taken away at the start of the next call, each folder by its record; the folder of a call that lives stays', async () => {
    const { origin, f } = await ownOrigin()
    const root = room()
    const clone = path.join(root, 'parts')
    expect(await sendIt(f, origin, clone).run).toMatchObject({ ok: true, state: 'DONE' })
    const home = path.join(clone, P.SCRATCH_HOME)
    fs.mkdirSync(home, { mode: 0o700 })
    const record = (id: string, pid: number) => `${JSON.stringify({ tool: 'film-parts', scratch: id, machine: P.HOST, process: pid, since: '2026-01-01T00:00:00.000Z' })}\n`
    /** The git folder of a call as a hard end leaves it: git's locks, a half pack, and the parts of a push that was cut. */
    const leftBy = (pid: number, hex: string, bytes: number) => {
      const id = `${P.HOST}-${pid}-${hex}`
      fs.mkdirSync(path.join(home, id, 'objects', 'pack'), { recursive: true })
      fs.mkdirSync(path.join(home, id, 'objects', 'ab'), { recursive: true })
      for (const lock of ['shallow.lock', 'config.lock']) fs.writeFileSync(path.join(home, id, lock), '')
      fs.writeFileSync(path.join(home, id, 'objects', 'pack', 'tmp_pack_Ab12Cd'), randomBytes(700))
      fs.writeFileSync(path.join(home, id, 'objects', 'ab', 'cdef'), randomBytes(bytes), { mode: 0o444 })
      fs.writeFileSync(path.join(home, `${id}.owner`), record(id, pid))
      return id
    }
    const [GONE, GONE2, LIVES] = [2147483646, 2147483645, 4242]
    const one = leftBy(GONE, '0123abcd', 2 * PART)
    const two = leftBy(GONE2, '89abcdef', PART)
    const theirs = leftBy(LIVES, '00ff00ff', PART)
    expect(P.dirBytes(clone)).toBeGreaterThan(4 * PART)
    const s = sendIt(f, origin, clone, { alive: (pid: number) => pid === LIVES })
    expect(await s.run).toMatchObject({ ok: true, state: 'DONE', leftoversRemoved: 2 })
    expect(s.lines).toContain(`2 git folders that earlier calls left in ${clone} were taken away`)
    // what stays: the mark of the parts folder, and the folder of the call that lives with its record
    expect(fs.readdirSync(clone).sort()).toEqual(['film-parts.json', P.SCRATCH_HOME].sort())
    expect(callsIn(clone)).toEqual([theirs, `${theirs}.owner`])
    expect(fs.existsSync(path.join(home, one))).toBe(false)
    expect(fs.existsSync(path.join(home, two))).toBe(false)
    // when that call is gone too, the next call takes its folder away, and the parts folder holds its mark alone
    const s2 = sendIt(f, origin, clone, { alive: () => false })
    expect(await s2.run).toMatchObject({ ok: true, state: 'DONE', leftoversRemoved: 1 })
    expect(s2.lines).toContain(`1 git folder that an earlier call left in ${clone} was taken away`)
    expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    expect(P.dirBytes(clone)).toBe(Buffer.byteLength(P.PARTS_FOLDER_MARK))
  })

  it('the case that is left: the mark of a call that was ended hard names no hour at which its process began (a version before 1.4.1 wrote it), and a number that another program has now. Code 39, nothing touched, and the same line with a new --clone goes on to DONE by itself and sends no part twice', async () => {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    // a sending under way: a call before sent two of its eight parts and broke
    const w = watched((word_, _args, n) => {
      if (word_ === 'push' && n === 3) throw new Error('the machine went down')
      return undefined
    })
    await expect(sendIt(f, origin, clone, { git: w.git }).run).rejects.toThrow('the machine went down')
    // a program that is no send, with a number of its own, and the mark and the git folder of a call that was ended
    // hard, as they stand when the system has given the number of that call to this program
    const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', windowsHide: true })
    const otherEnded = new Promise((r) => other.once('exit', r))
    try {
      const pid = other.pid!
      const since = '2026-01-01T00:00:00.000Z'
      const mark = path.join(clone, 'film-parts.at-work')
      fs.writeFileSync(mark, `${P.HOST} ${pid} ${since}\n`)
      const id = `${P.HOST}-${pid}-0123abcd`
      const home = path.join(clone, P.SCRATCH_HOME)
      fs.mkdirSync(path.join(home, id, 'objects', 'ab'), { recursive: true, mode: 0o700 })
      fs.writeFileSync(path.join(home, id, 'shallow.lock'), '')
      fs.writeFileSync(path.join(home, id, 'objects', 'ab', 'cdef'), randomBytes(2 * PART))
      fs.writeFileSync(path.join(home, `${id}.owner`), `${JSON.stringify({ tool: 'film-parts', scratch: id, machine: P.HOST, process: pid, since })}\n`)
      const asItWas = picture(clone)
      const head = headOf(origin)

      // the same line: the tool cannot tell that program from a send, and says what goes on from here
      const same = cli(lineOf(f, origin, clone))
      expect(same.code).toBe(39)
      expect(same.err).toContain(`another send is at work in the parts folder ${clone} (process ${pid} of this machine, since ${since}); two sends never work in one parts folder. Call the same line again when it has ended.`)
      expect(same.err).toContain(`What is not certain stays closed: the mark names no hour at which its process began (a version before 1.4.1 wrote it, or a call that could not read its own), so process ${pid} cannot be told from the call that wrote the mark.`)
      expect(same.err).toContain('If that process is no send (the system can give the number of a call that was ended hard to another program), name a new folder with --clone: the sending goes on there from what the branch holds, and no part is sent twice.')
      expect(same.err).toContain(`Its mark: ${mark}`)
      expect(picture(clone)).toBe(asItWas)
      expect(headOf(origin)).toBe(head)

      // the same line with a new --clone: DONE, with the six parts that were left, each once
      const clone2 = path.join(root, 'parts-2')
      const there = cli(lineOf(f, origin, clone2))
      expect(there.err).toBe('')
      expect(there.code).toBe(0)
      expect(there.last).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 6 }, leftoversRemoved: 0 })
      expect(eachPartOnce(origin)).toBe(8)
      expect(fs.readdirSync(clone2)).toEqual(['film-parts.json'])
      // the first parts folder is as it was; what stands there is one dead call's folder, and no more
      expect(picture(clone)).toBe(asItWas)

      // and when that program has ended, a call in the first parts folder takes away what the dead call left there
      endNow(pid)
      await otherEnded
      const later = cli(lineOf(f, origin, clone))
      expect(later.code).toBe(0)
      expect(later.last).toMatchObject({ ok: true, state: 'DONE', sent: { pushes: 0 }, leftoversRemoved: 1 })
      expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    } finally {
      endNow(other.pid!)
    }
  })

  /**
   * WHAT A CALL THAT WAS ENDED HARD LEAVES IN A PARTS FOLDER, laid by hand as it stands there: a sending under way
   * (two of its eight parts on origin), the mark of the dead call and its git folder with its record. The mark and
   * the record name the number of a program that lives beside the test and is no send, and the hour that the test
   * gives them. Answers what the test needs to look at it, and the call that ends the program.
   */
  async function deadCallWithALivingNumber(hourOf: (trueHour: string) => string) {
    const root = room()
    const origin = makeOrigin(root)
    const f = makeFilm(root, THREE())
    const clone = path.join(root, 'parts')
    const w = watched((word_, _args, n) => {
      if (word_ === 'push' && n === 3) throw new Error('the machine went down')
      return undefined
    })
    await expect(sendIt(f, origin, clone, { git: w.git }).run).rejects.toThrow('the machine went down')
    const other = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', windowsHide: true })
    const pid = other.pid!
    // the hour at which that program began, as the tool's own function reads it on this machine
    const trueHour = await until('the hour at which the other program began', () => P.beganOf(pid), 60_000)
    const hour = hourOf(trueHour)
    const since = '2026-01-01T00:00:00.000Z'
    const mark = path.join(clone, 'film-parts.at-work')
    fs.writeFileSync(mark, `${P.HOST} ${pid} ${since}~${hour}\n`)
    const id = `${P.HOST}-${pid}-0123abcd`
    const home = path.join(clone, P.SCRATCH_HOME)
    fs.mkdirSync(path.join(home, id, 'objects', 'ab'), { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(home, id, 'shallow.lock'), '')
    fs.writeFileSync(path.join(home, id, 'objects', 'ab', 'cdef'), randomBytes(2 * PART))
    fs.writeFileSync(path.join(home, `${id}.owner`), `${JSON.stringify({ tool: 'film-parts', scratch: id, machine: P.HOST, process: pid, since, began: hour })}\n`)
    return { origin, f, clone, pid, since, mark, hour, trueHour, end: () => endNow(pid) }
  }
  /** Another hour than the one a process began at, of the same shape: its first digit is another. */
  const anotherHour = (h: string) => h.replace(/[0-9]/, (d) => (d === '1' ? '2' : '1'))

  it('the mark of a call that was ended hard names a number that another program has now, and the hour at which the dead call began: the program that lives began at another hour, so the same line goes on to DONE and takes away what the dead call left', async () => {
    const t = await deadCallWithALivingNumber(anotherHour)
    try {
      expect(t.hour).not.toBe(t.trueHour)
      expect(P.alive(t.pid)).toBe(true)
      const same = cli(lineOf(t.f, t.origin, t.clone))
      expect({ code: same.code, said: same.err }).toEqual({ code: 0, said: '' })
      expect(same.last).toMatchObject({ ok: true, state: 'DONE', whole: true, sent: { parts: 6 }, leftoversRemoved: 1 })
      expect(eachPartOnce(t.origin)).toBe(8)
      expect(fs.readdirSync(t.clone)).toEqual(['film-parts.json'])
      // the program that has the number now was never touched
      expect(P.alive(t.pid)).toBe(true)
      console.log(`MEASURED (${process.platform}) a mark that names the living process ${t.pid} and the hour ${t.hour}, while that process began at ${t.trueHour}: the same line again: code 0, DONE, 6 parts sent, the folder of the dead call taken away`)
    } finally {
      t.end()
    }
  })

  it('a mark that names the number of a process that lives and the very hour at which it began is the mark of a call at work: code 39, nothing touched, and the line says so without naming another folder', async () => {
    const t = await deadCallWithALivingNumber((h) => h)
    try {
      const asItWas = picture(t.clone)
      const head = headOf(t.origin)
      const same = cli(lineOf(t.f, t.origin, t.clone))
      expect(same.code).toBe(39)
      expect(same.err).toContain(`another send is at work in the parts folder ${t.clone} (process ${t.pid} of this machine, since ${t.since}); two sends never work in one parts folder. Call the same line again when it has ended. It is the very process that wrote the mark: it began at the hour the mark names (${t.trueHour}). Its mark: ${t.mark}`)
      expect(same.err).not.toContain('--clone')
      expect(picture(t.clone)).toBe(asItWas)
      expect(headOf(t.origin)).toBe(head)
      // two readings of that hour, one after the other, give the same value: the mark was held by them
      expect(P.beganOf(t.pid)).toBe(t.trueHour)
      console.log(`MEASURED (${process.platform}) a mark that names the living process ${t.pid} and the hour at which it began (${t.trueHour}): code 39, nothing touched`)
    } finally {
      t.end()
    }
  })

  it('a mark whose hour cannot be compared stays closed: the hour of the process that lives cannot be read. Code 39, nothing touched, and the line says why and names the way on with another --clone', async () => {
    const t = await deadCallWithALivingNumber(anotherHour)
    try {
      const asItWas = picture(t.clone)
      const head = headOf(t.origin)
      // the same call as in the test before the last, which went on; here no hour can be read on the machine
      const e = await refused(sendIt(t.f, t.origin, t.clone, { began: () => null }).run)
      expect(e.code).toBe(P.CODE.BUSY)
      expect(e.code).toBe(39)
      expect(e.message).toContain(`another send is at work in the parts folder ${t.clone} (process ${t.pid} of this machine, since ${t.since}); two sends never work in one parts folder. Call the same line again when it has ended.`)
      expect(e.message).toContain(`What is not certain stays closed: the hour at which process ${t.pid} began could not be read on this machine, so it cannot be told from the call that wrote the mark.`)
      expect(e.message).toContain('If that process is no send (the system can give the number of a call that was ended hard to another program), name a new folder with --clone: the sending goes on there from what the branch holds, and no part is sent twice.')
      expect(e.message).toContain(`Its mark: ${t.mark}`)
      expect(picture(t.clone)).toBe(asItWas)
      expect(headOf(t.origin)).toBe(head)
    } finally {
      t.end()
    }
  })
})

describe("film-parts: git's own lock in the git folder of a call", () => {
  it("a fetch of the head that was ended leaves nothing of git's in the parts folder, whether its end was seen or not: its lock goes with the git folder of that call, and the same line again goes on", async () => {
    const { origin, f } = await ownOrigin()
    const head = headOf(origin)
    const root = room()
    for (const [name, how, code] of [
      ['parts', { stalled: true, endSeen: true }, P.CODE.FETCH],
      ['parts-2', { over: true, endSeen: true }, P.CODE.FOREIGN],
      ['parts-3', { stalled: true, endSeen: false }, P.CODE.FETCH],
    ] as const) {
      const clone = path.join(root, name)
      let lock = ''
      // git as it is, but its fetch ends as one does that is ended in the way that cannot be refused: the lock
      // that a fetch with --depth holds while its pack arrives stays in the git folder
      const w = watched((word_, _args, _n, o) => {
        if (word_ !== 'fetch') return undefined
        lock = path.join(o.gitDir, 'shallow.lock')
        fs.writeFileSync(lock, '')
        return Promise.resolve({ code: -1, stdout: Buffer.alloc(0), stderr: '', stalled: false, timeUp: false, atWord: false, over: false, missing: false, ...how })
      })
      const e = await refused(sendIt(f, origin, clone, { git: w.git }).run)
      expect(e.code).toBe(code)
      expect(w.of('fetch').length).toBe(1)
      expect(path.dirname(path.dirname(lock))).toBe(path.join(clone, P.SCRATCH_HOME))
      expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
      // the same line again, with git as it is: nothing stands in the way of its fetch
      const m = measured()
      const r: any = await sendIt(f, origin, clone, { git: m.git }).run
      expect(r.state).toBe('DONE')
      expect(m.fetches.length).toBe(1)
    }
    expect(headOf(origin)).toBe(head)
  })

  it("git's lock that stands in the git folder of a call before its fetch is named and not judged: code 39, no fetch is started there, and the same line again works in a git folder of its own", async () => {
    const { origin, f } = await ownOrigin()
    const head = headOf(origin)
    const root = room()
    const clone = path.join(root, 'parts')
    // another program lays git's lock into the git folder of the call, after the call made it and before its fetch
    let lock = ''
    const w = watched((word_, args, _n, o) => {
      if (word_ === 'cat-file' && args.includes('-e') && !lock && o?.gitDir) {
        lock = path.join(o.gitDir, 'shallow.lock')
        fs.writeFileSync(lock, 'what another program wrote there\n')
      }
      return undefined
    })
    const e = await refused(sendIt(f, origin, clone, { git: w.git }).run)
    expect(e.code).toBe(P.CODE.BUSY)
    expect(e.code).toBe(39)
    expect(path.dirname(path.dirname(lock))).toBe(path.join(clone, P.SCRATCH_HOME))
    expect(e.message).toContain(`git's own lock ${lock} stands in the git folder of this call before its fetch: another program laid it there, or a git still fetches there; from here nobody can see which. Nothing was fetched. Call the same line again: it works in a git folder of its own, and this one goes with its call`)
    expect(e.more.lock).toBe(lock)
    expect(w.of('fetch')).toEqual([])
    expect(w.of('push')).toEqual([])
    expect(headOf(origin)).toBe(head)
    // the same line again, twice, with git as it is and nothing done between: each works in a new folder
    for (let i = 0; i < 2; i++) {
      const m = measured()
      const r: any = await sendIt(f, origin, clone, { git: m.git }).run
      expect(r).toMatchObject({ ok: true, state: 'DONE' })
      expect(m.fetches.length).toBe(1)
      expect(fs.readdirSync(clone)).toEqual(['film-parts.json'])
    }
  })
})

describe('film-parts: the way on of version 1.4.5 (Orders 656 and 657)', () => {
  const GONE = 2147480002
  const goneLine = `${P.HOST} ${GONE} 2026-12-02T22:54:00.000Z\n`
  const NAME = 'Exactly Three Parts.mp4'
  /** The command with settings of its own in its environment. */
  const cliWith = (args: string[], env: Record<string, string>) => {
    const r = spawnSync(process.execPath, [TOOL, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: { ...process.env, ...env }, windowsHide: true })
    const lines = r.stdout.split('\n').filter(Boolean)
    let last: any = null
    try {
      last = JSON.parse(lines.at(-1) ?? '')
    } catch {
      last = null
    }
    return { code: r.status, out: r.stdout, err: r.stderr, lines, last }
  }
  /** A file that node loads before the tool, by its whole path, as a setting of node in the environment. */
  const loadedFirst = (file: string) => ({ NODE_OPTIONS: `--require ${JSON.stringify(file)}` })
  /** Whether a program with this number is there. */
  const lives = (pid: number) => {
    try {
      process.kill(pid, 0)
      return true
    } catch (e: any) {
      return e?.code === 'EPERM'
    }
  }

  it('a call without a word is a refusal: the page, one line on the error output, code 2 and the last line of JSON with the way on at stop. Help and the version, asked for by name, are answers and carry no JSON, and the help says so in one line', () => {
    const help = cli(['help'])
    const none = cli([])
    const error = 'film-parts was called without a word, and nothing was done; its words are send, join, sums, plan and help'
    expect(none.code).toBe(2)
    expect(none.last).toEqual({ tool: 'film-parts', version: P.VERSION, word: null, ok: false, code: 2, error, way: 'stop' })
    expect(none.err).toBe(`film-parts: ${error}\n`)
    // (the page stands before the last line, as it did before)
    expect(none.out).toBe(`${help.out}${JSON.stringify(none.last)}\n`)
    console.log(`MEASURED (${process.platform}) the last line of JSON of a call without a word, code ${none.code}: ${none.lines.at(-1)}`)
    // HELP AND THE VERSION THAT ARE ASKED FOR BY NAME ARE ANSWERS: code 0 and no line of JSON, as before
    for (const asked of [['help'], ['--help'], ['-h']]) {
      const r = cli(asked)
      expect({ asked, code: r.code, last: r.last, err: r.err, same: r.out === help.out }).toEqual({ asked, code: 0, last: null, err: '', same: true })
    }
    expect(help.lines.every((l) => !l.startsWith('{'))).toBe(true)
    const version = cli(['--version'])
    expect({ code: version.code, out: version.out, err: version.err }).toEqual({ code: 0, out: `${P.VERSION}\n`, err: '' })
    // and the help says both in one line each
    expect(help.out).toContain('\nhelp and --version, asked for by name, are answers and carry no JSON: they print their page and no line of JSON.\n')
    expect(help.out).toContain('\nA call without a word is a refusal: the page, then code 2 and the last line of JSON with way stop.\n')
  })

  it('where --out names a folder, the other file of the way on lies inside that folder and never beside it: the typed value, the line, and the film that the line joins', async () => {
    const { origin, f } = await theSending()
    const root = room()
    const dir = path.join(root, 'the films')
    fs.mkdirSync(dir)
    // (what a hard end left beside the film inside the folder: the mark of a join that is gone)
    const mark = path.join(dir, `${NAME}.unfinished.lock`)
    fs.writeFileSync(mark, goneLine)
    const inside = path.join(dir, 'Exactly Three Parts.2.mp4')
    for (const out of [dir, `${dir}${path.sep}`]) {
      const e = await refused(P.join({ repo: origin, branch: BRANCH, name: NAME, out, scratch: path.join(root, 'scratch') }))
      expect({ out, code: e.code, way: e.way, newOut: e.more.newOut }).toEqual({ out, code: 39, way: 'new-out', newOut: inside })
      expect(cut(e).next).toBe(oneLine(['node', TOOL, 'join', '--repo', origin, '--branch', BRANCH, '--name', NAME, '--out', inside, '--scratch', path.join(root, 'scratch')]))
    }
    const told = cli(['join', '--repo', origin, '--branch', BRANCH, '--name', NAME, '--out', dir, '--scratch', path.join(root, 'scratch')])
    expect({ code: told.code, way: told.last.way, newOut: told.last.newOut }).toEqual({ code: 39, way: 'new-out', newOut: inside })
    const line = cut({ message: told.last.error })
    expect(line.shell).toBe(SHELL_HERE)
    // THE LINE IS RUN AS IT STANDS: the film lies inside the folder that the caller chose, and nothing beside it
    for (const r of runLine(line.next!, line.shell!, () => fs.rmSync(inside, { force: true }))) {
      expect({ shell: r.shell, code: r.code, err: r.code === 0 ? '' : r.err }).toEqual({ shell: r.shell, code: 0, err: '' })
      expect(r.last).toMatchObject({ ok: true, state: 'DONE', partsFetched: 3, way: 'done' })
    }
    expect(fs.readFileSync(inside).equals(f.files.get(NAME)!)).toBe(true)
    expect(fs.readdirSync(dir).sort()).toEqual(['Exactly Three Parts.2.mp4', 'Exactly Three Parts.mp4.unfinished.lock'])
    expect(fs.readdirSync(root).filter((n) => n !== 'the films' && n !== 'scratch')).toEqual([])
    expect(fs.readFileSync(mark, 'utf8')).toBe(goneLine)
    console.log(`MEASURED (${process.platform}) --out named a folder: the line of the way on, run as it stands in ${line.shell}, joined the film inside that folder: ${line.next}`)
  }, 240_000)

  it('a call that a signal ends while a join holds its mark says in its last line what it leaves and what the next call needs: the mark stays, the way on is new-out with its typed value, the same line ends with code 39 as that line said, and the line of the exit joins the film. A call that holds no such mark says again', async () => {
    const { origin, f } = await theSending()
    const root = room()
    // (the film of four parts)
    const FOUR = 'Snow Globe - With Prompt - 3840x2160.mp4'
    const out = path.join(root, 'with.mp4')
    const mark = `${out}.unfinished.lock`
    const other = path.join(root, 'with.2.mp4')
    const args = ['join', '--repo', origin, '--branch', BRANCH, '--name', FOUR, '--out', out, '--scratch', path.join(root, 'scratch')]
    // the far end stops in the middle of handing out a part, from the moment at which the join has its mark: the
    // join stands there with its mark held
    const far = farEndHeld(root)
    // ON WINDOWS NO PROGRAM CAN SEND ANOTHER A SIGNAL THAT IT CAN TAKE (a key press at its own window alone does
    // that), so there the tool's own ending for Ctrl+C is set off from inside: a file that node loads first lets
    // the tool hear SIGINT when the test lays a file. That is a stand-in for the key press, and no key was pressed.
    // Everywhere else the signal is real: SIGTERM, sent to the tool by its number.
    const win = process.platform === 'win32'
    const now = path.join(root, 'now')
    const hook = path.join(root, 'hears.cjs')
    fs.writeFileSync(hook, ["const fs = require('node:fs')", "const path = require('node:path')", `if (path.basename(process.argv[1] ?? '') === 'film-parts.mjs') setInterval(() => fs.existsSync(${JSON.stringify(now)}) && process.emit('SIGINT'), 20).unref()`].join('\n'))
    const child = startCli(args, { env: { ...far.env, ...(win ? loadedFirst(hook) : {}) } })
    for (const end = Date.now() + 120_000; !fs.existsSync(mark); ) {
      if (Date.now() > end) throw new Error('the mark of the join did not come within 120000 ms')
      await new Promise((r) => setImmediate(r))
    }
    fs.writeFileSync(far.hold, '')
    const packer = await until('the far end to stand in the middle of a part', () => numberIn(far.pidFile))
    expect(fs.existsSync(mark)).toBe(true)
    const held = fs.readFileSync(mark, 'utf8')
    expect(held).toContain(` ${child.pid} `)
    if (win) fs.writeFileSync(now, '')
    else process.kill(child.pid, 'SIGTERM')
    const code = await child.ended
    const signal = win ? 'SIGINT' : 'SIGTERM'
    expect(code).toBe(win ? 130 : 143)
    const last = JSON.parse(child.out().split('\n').filter(Boolean).at(-1) ?? 'null')
    // WHAT IT LEAVES, IN ITS LAST LINE: the mark and what it wrote, the way on as one word, the new value in its field
    expect(last).toEqual({ tool: 'film-parts', version: P.VERSION, word: 'join', mark, unfinished: `${out}.unfinished`, newOut: other, ok: false, code: win ? 130 : 143, error: last.error, way: 'new-out' })
    const line = cut({ message: last.error })
    expect(line.words).toBe(`the call was ended from outside (${signal}) before its work was whole. It leaves its mark ${mark} and what it wrote under ${out}.unfinished: nothing of that is touched now, and no later call takes the mark over or takes it away. Nothing that origin holds is lost. The same line would end with code 39: the way on is another file for --out, which is joined from the first part`)
    expect({ next: line.next, shell: line.shell, field: line.field }).toEqual({ next: oneLine(['node', TOOL, 'join', '--repo', origin, '--branch', BRANCH, '--name', FOUR, '--out', other, '--scratch', path.join(root, 'scratch')]), shell: SHELL_HERE, field: 'newOut' })
    console.log(`${win ? 'STAND-IN (win32; the ending of the tool for Ctrl+C was set off from inside, no key was pressed)' : `MEASURED (${process.platform}; a real SIGTERM)`} the last line of JSON of a join that a signal ended while it held its mark, code ${code}: ${child.out().split('\n').filter(Boolean).at(-1)}`)
    // NO MARK WAS TOUCHED (Order 656, ruling 4): it stands as the call held it, and nothing of the try stays beside it
    expect(fs.readFileSync(mark, 'utf8')).toBe(held)
    const beside = fs.readdirSync(root).filter((n) => n.startsWith('with.'))
    expect(beside.includes('with.mp4.unfinished.lock')).toBe(true)
    expect(beside.filter((n) => !['with.mp4.unfinished', 'with.mp4.unfinished.json', 'with.mp4.unfinished.lock'].includes(n))).toEqual([])
    // what the call had started went with it
    fs.rmSync(far.hold)
    await until('the far end to be gone', () => !lives(packer), 30_000)
    // THE WORD OF THE EXIT IS TRUE: the same line ends with code 39 and names the same way on
    const same = cli(args)
    expect({ code: same.code, way: same.last.way, newOut: same.last.newOut, mark: same.last.mark }).toEqual({ code: 39, way: 'new-out', newOut: other, mark })
    expect(fs.readFileSync(mark, 'utf8')).toBe(held)
    // AND THE LINE OF THE EXIT, RUN AS IT STANDS, JOINS THE FILM from the first part
    for (const r of runLine(line.next!, line.shell!, () => fs.rmSync(other, { force: true }))) {
      expect({ shell: r.shell, code: r.code, err: r.code === 0 ? '' : r.err }).toEqual({ shell: r.shell, code: 0, err: '' })
      expect(r.last).toMatchObject({ ok: true, state: 'DONE', partsResumed: 0, partsFetched: 4, way: 'done' })
    }
    expect(fs.readFileSync(other).equals(f.files.get(FOUR)!)).toBe(true)
    expect(fs.readFileSync(mark, 'utf8')).toBe(held)
    // A CALL THAT HOLDS NO MARK OF A JOIN leaves nothing that bars the same line: again, and no typed value
    expect(P.leftBySignal('SIGINT')).toEqual({ error: 'the call was ended from outside (SIGINT) before its work was whole. It leaves nothing that bars the same line. Nothing that origin holds is lost; call the same line again', way: 'again', more: {} })
  }, 240_000)

  it('the way matches the remedy (Order 657, ruling 10): a refusal of the system is called again only where it passes by itself; where a path, a right or a disk must be changed first the way on is stop and the words name what must change. An error of the tool itself stops too', () => {
    const says = (code: string, syscall = 'open', p?: string) => P.asRefusal(Object.assign(new Error(`${code}: the system refused`), { code, syscall, errno: -1, ...(p ? { path: p } : {}) }))
    // WHAT PASSES BY ITSELF: the system was short of something for the moment, or another program held the file
    for (const code of ['EBUSY', 'EAGAIN', 'EINTR', 'EMFILE', 'ENFILE']) {
      const r = says(code)
      expect({ code, is: r.code, way: r.way }).toEqual({ code, is: 42, way: 'again' })
      expect(r.message).toBe(`the system refused a step of the work for the moment (${code} at open): it was short of something, or another program held the file. Nothing that was proven is lost. Nothing has to be changed: call the same line again`)
    }
    // WHAT DOES NOT: the words name what must be changed first, and no word of them says to call the line as it stands
    const must: Record<string, string> = {
      EACCES: 'the right of this user to read and write there',
      EPERM: 'the right of this user to read and write there',
      EROFS: 'the disk, which takes no writing,',
      EIO: 'the disk, which could not be read or written,',
      ENOENT: 'the path, of which a part is not there,',
      ENOTDIR: 'the path, of which a part is a file and no folder,',
      EISDIR: 'the path, at which a folder stands where a file is wanted,',
      ENAMETOOLONG: 'the path, which is too long for this disk,',
      EXDEV: 'what the system names there (the path, the right to write there, or the disk)',
    }
    for (const [code, what] of Object.entries(must)) {
      const r = says(code, 'mkdir', '/a/path')
      expect({ code, is: r.code, way: r.way }).toEqual({ code, is: 42, way: 'stop' })
      expect(r.message).toBe(`the system refused a step of the work (${code} at mkdir /a/path). Nothing that was proven is lost. This does not pass by itself, and the same line as it stands would end here again: ${what} must be changed first. After that the same line goes on from where it stands`)
    }
    // (a full disk has the code of too little room: room must be made first, so it stops)
    expect({ code: says('ENOSPC').code, way: says('ENOSPC').way }).toEqual({ code: 13, way: 'stop' })
    // THE TABLE: again stands at four codes alone, each of which the same line can pass by itself
    expect(Object.entries(P.CODE).filter(([, c]) => P.WAY_OF_CODE[c] === 'again').map(([n]) => n).sort()).toEqual(['FETCH', 'PUSH', 'RUNNING', 'TIME'])
    expect([P.WAY_OF_CODE[P.CODE.ERROR], P.WAY_OF_CODE[P.CODE.DISK]]).toEqual(['stop', 'stop'])
    // and the list in the help says the same of again and of stop
    expect(P.WAY_SAYS.again).toContain('with nothing changed')
    expect(P.WAY_SAYS.stop).toContain('must be changed first')
  })

  it('an output folder that cannot be used ends the join with code 42 and the way on at stop (Order 657, ruling 13, the first case): the words name what must be changed, the same line as it stands ends in the same way, and it goes on when the path is changed', async () => {
    const { origin, f } = await theSending()
    const root = room()
    // a file stands where the folder of the film is wanted
    const inTheWay = path.join(root, 'films')
    fs.writeFileSync(inTheWay, 'a file and no folder')
    const out = path.join(inTheWay, 'three.mp4')
    const args = ['join', '--repo', origin, '--branch', BRANCH, '--name', NAME, '--out', out, '--scratch', path.join(root, 'scratch')]
    const lines = []
    for (const round of [1, 2]) {
      const r = cli(args)
      expect({ round, code: r.code, said: r.last?.code, way: r.last?.way, newOut: r.last?.newOut, newScratch: r.last?.newScratch }).toEqual({ round, code: 42, said: 42, way: 'stop', newOut: undefined, newScratch: undefined })
      expect(r.last.error).toMatch(/must be changed first/)
      expect(r.last.error).not.toMatch(/Nothing has to be changed|As one line for/)
      expect(r.err).toBe(`film-parts: ${r.last.error}\n`)
      lines.push(r.lines.at(-1))
    }
    expect(fs.readFileSync(inTheWay, 'utf8')).toBe('a file and no folder')
    console.log(`MEASURED (${process.platform}) the last line of JSON of a join whose output folder cannot be used (a file stands at its name), the same twice: ${lines[0]}`)
    // WHERE THIS USER MAY NOT WRITE THERE (not on Windows, where a folder knows no such switch, and not for root)
    if (process.platform !== 'win32' && process.getuid?.() !== 0) {
      const closed = path.join(root, 'closed')
      fs.mkdirSync(closed)
      fs.chmodSync(closed, 0o555)
      try {
        const r = cli(['join', '--repo', origin, '--branch', BRANCH, '--name', NAME, '--out', path.join(closed, 'three.mp4'), '--scratch', path.join(root, 'scratch')])
        expect({ code: r.code, way: r.last?.way, newOut: r.last?.newOut }).toEqual({ code: 42, way: 'stop', newOut: undefined })
        expect(r.last.error).toMatch(/must be changed first/)
        console.log(`MEASURED (${process.platform}) the last line of JSON of a join whose output folder this user may not write: ${r.lines.at(-1)}`)
      } finally {
        fs.chmodSync(closed, 0o755)
      }
    }
    // CHANGED BY A PERSON, the same line goes on
    fs.rmSync(inTheWay)
    const r3 = cli(args)
    expect({ code: r3.code, way: r3.last?.way }).toEqual({ code: 0, way: 'done' })
    expect(fs.readFileSync(out).equals(f.files.get(NAME)!)).toBe(true)
  }, 240_000)

  it('STAND-IN for a disk that gives a file no second name (Order 657, rulings 11 and 13, the second case): no other file for --out and no other place for --scratch is offered there. The try fails, the way on is stop, the words name what must be changed, no typed value and no line stand, no mark is touched and nothing of the try stays', async () => {
    const { origin } = await theSending()
    const root = room()
    // THE STAND-IN: every second name is refused, as the system refuses it on such a disk. In this process by a
    // spy on the call of the system, and for the command by a file that node loads before the tool.
    const hook = path.join(root, 'no-second-name.cjs')
    fs.writeFileSync(hook, ["const fs = require('node:fs')", 'fs.linkSync = () => {', "  throw Object.assign(new Error('EPERM: operation not permitted, link'), { code: 'EPERM', syscall: 'link', errno: -1 })", '}'].join('\n'))
    const refusedThere = async (call: () => Promise<unknown>) => {
      let asked = 0
      vi.spyOn(fs, 'linkSync').mockImplementation(() => {
        asked++
        throw Object.assign(new Error('EPERM: operation not permitted, link'), { code: 'EPERM', syscall: 'link', errno: -1 })
      })
      try {
        return { e: await refused(call()), asked: () => asked }
      } finally {
        vi.restoreAllMocks()
      }
    }
    const noOther = (what: string, where: string, how: string) =>
      `. No other ${what} is offered in ${where}, where the call chose: it gives a file no second name there (the system says EPERM at link; exFAT and FAT32 give none). Nothing more is called by itself. This must be changed first: name ${how} in a folder that this user may write, on a disk that gives a file a second name (NTFS on Windows). Then call the line again`

    // 1. ANOTHER FILE FOR --out: the mark that a hard end left beside the target, code 39
    const dir = path.join(root, 'd')
    fs.mkdirSync(dir)
    const out = path.join(dir, 'three.mp4')
    const mark = `${out}.unfinished.lock`
    fs.writeFileSync(mark, goneLine)
    const laid = fs.statSync(mark, { bigint: true })
    const o = { repo: origin, branch: BRANCH, name: NAME, out, scratch: path.join(root, 'scratch') }
    const one = await refusedThere(() => P.join(o))
    expect({ code: one.e.code, way: one.e.way, newOut: one.e.more.newOut, next: cut(one.e).next, field: cut(one.e).field }).toEqual({ code: 39, way: 'stop', newOut: undefined, next: null, field: null })
    expect(one.e.message.endsWith(noOther('file for --out', dir, 'an --out'))).toBe(true)
    expect(one.e.message).toContain(`${mark} is what a join of this machine left that was ended hard (process ${GONE}, since 2026-12-02T22:54:00.000Z).`)
    expect(one.asked()).toBeGreaterThan(0)
    // (without the stand-in the same call offers the file: the try is what decides)
    const offered = await refused(P.join(o))
    expect({ way: offered.way, newOut: offered.more.newOut }).toEqual({ way: 'new-out', newOut: path.join(dir, 'three.2.mp4') })
    // the command says the same in its last line
    const args = ['join', '--repo', origin, '--branch', BRANCH, '--name', NAME, '--out', out, '--scratch', path.join(root, 'scratch')]
    const told = cliWith(args, loadedFirst(hook))
    expect({ code: told.code, said: told.last?.code, way: told.last?.way, newOut: told.last?.newOut, newScratch: told.last?.newScratch }).toEqual({ code: 39, said: 39, way: 'stop', newOut: undefined, newScratch: undefined })
    expect(told.last.error).toBe(one.e.message)
    console.log(`STAND-IN (${process.platform}; every second name refused with EPERM by a file that node loads before the tool) the last line of JSON of a join whose way on would be another file for --out, on a disk that gives no second name: ${told.lines.at(-1)}`)
    // NO MARK WAS TOUCHED, and nothing of the try stays
    const after = fs.statSync(mark, { bigint: true })
    expect([after.ino, after.mtimeNs, after.nlink, fs.readFileSync(mark, 'utf8')]).toEqual([laid.ino, laid.mtimeNs, 1n, goneLine])
    expect(fs.readdirSync(dir)).toEqual(['three.mp4.unfinished.lock'])

    // 2. ANOTHER PLACE FOR --scratch: the mark of the sweep that a hard end left in the tool's folder there, code 39
    const scratch = path.join(root, 'scratch-b')
    const home = path.join(scratch, P.SCRATCH_HOME)
    fs.mkdirSync(home, { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(home, 'sweep.lock'), goneLine)
    const two = await refusedThere(() => P.sums({ repo: origin, branch: BRANCH, scratch }))
    expect({ code: two.e.code, way: two.e.way, newScratch: two.e.more.newScratch, next: cut(two.e).next }).toEqual({ code: 39, way: 'stop', newScratch: undefined, next: null })
    expect(two.e.message.endsWith(noOther('place for --scratch', scratch, 'a --scratch'))).toBe(true)
    expect(fs.readdirSync(scratch)).toEqual([P.SCRATCH_HOME])
    expect(fs.readFileSync(path.join(home, 'sweep.lock'), 'utf8')).toBe(goneLine)
    const told2 = cliWith(['sums', '--repo', origin, '--branch', BRANCH, '--scratch', scratch], loadedFirst(hook))
    expect({ code: told2.code, way: told2.last?.way, newScratch: told2.last?.newScratch }).toEqual({ code: 39, way: 'stop', newScratch: undefined })
    expect(fs.readdirSync(scratch)).toEqual([P.SCRATCH_HOME])
  }, 240_000)

  it.runIf(!!process.env.FILM_PARTS_NO_LINK_DIR)('MEASURED on a real disk that gives a file no second name (the folder that FILM_PARTS_NO_LINK_DIR names): no other file for --out and no other place for --scratch is offered there, and the way on is stop; a join and a parts folder there end with code 42 and stop before anything is fetched or sent', async () => {
    const disk = process.env.FILM_PARTS_NO_LINK_DIR!
    const there = fs.mkdtempSync(path.join(disk, 'film-parts-'))
    const root = room()
    try {
      // THE DISK IS WHAT IT IS SAID TO BE: the system gives a file no second name there
      fs.writeFileSync(path.join(there, 'a'), 'a')
      let said: string | null = null
      try {
        fs.linkSync(path.join(there, 'a'), path.join(there, 'b'))
      } catch (e: any) {
        said = `${e?.code} at ${e?.syscall}`
      }
      fs.rmSync(path.join(there, 'a'))
      expect(said).not.toBe(null)
      const { origin, f } = await theSending()
      // 1. THE WAY ON WOULD BE ANOTHER FILE FOR --out (the mark that a hard end left beside the target): none is offered
      const dir = path.join(there, 'd')
      fs.mkdirSync(dir)
      const out = path.join(dir, 'three.mp4')
      fs.writeFileSync(`${out}.unfinished.lock`, goneLine)
      const r1 = cli(['join', '--repo', origin, '--branch', BRANCH, '--name', NAME, '--out', out, '--scratch', path.join(root, 'scratch')])
      expect({ code: r1.code, said: r1.last?.code, way: r1.last?.way, newOut: r1.last?.newOut }).toEqual({ code: 39, said: 39, way: 'stop', newOut: undefined })
      expect(r1.last.error).toMatch(/No other file for --out is offered in .*, where the call chose: it gives a file no second name there \(the system says [A-Z]+ at link; exFAT and FAT32 give none\)\. Nothing more is called by itself\. This must be changed first: name an --out in a folder that this user may write, on a disk that gives a file a second name \(NTFS on Windows\)\. Then call the line again$/)
      expect(fs.readdirSync(dir)).toEqual(['three.mp4.unfinished.lock'])
      expect(fs.readFileSync(`${out}.unfinished.lock`, 'utf8')).toBe(goneLine)
      console.log(`MEASURED (${process.platform}) on a real disk that gives a file no second name (${said}), the last line of JSON of a join whose way on would be another file for --out: ${r1.lines.at(-1)}`)
      // 2. A JOIN THERE WITH NOTHING BESIDE ITS TARGET: its mark cannot be given its name. Code 42, stop, nothing stays
      const dir2 = path.join(there, 'e')
      fs.mkdirSync(dir2)
      const r2 = cli(['join', '--repo', origin, '--branch', BRANCH, '--name', NAME, '--out', path.join(dir2, 'three.mp4'), '--scratch', path.join(root, 'scratch')])
      expect({ code: r2.code, way: r2.last?.way, newOut: r2.last?.newOut }).toEqual({ code: 42, way: 'stop', newOut: undefined })
      expect(r2.last.error).toMatch(/could not be given its name: the system says [A-Z]+ at link/)
      expect(fs.readdirSync(dir2)).toEqual([])
      console.log(`MEASURED (${process.platform}) on that disk, the last line of JSON of a join with nothing beside its target: ${r2.lines.at(-1)}`)
      // 3. A PARTS FOLDER THERE: code 42 and stop before anything is sent (Order 652, ruling 6)
      const origin2 = makeOrigin(root, 'other.git')
      const film = makeFilm(root, { 'One.mp4': randomBytes(PART + 10) }, 'film-b')
      const parts = path.join(there, 'parts')
      const r3 = cli(lineOf(film, origin2, parts))
      expect({ code: r3.code, way: r3.last?.way }).toEqual({ code: 42, way: 'stop' })
      expect(r3.last.error).toMatch(/could not be given its name: the system says [A-Z]+ at link/)
      expect(headOf(origin2)).toBe(null)
      expect(fs.existsSync(parts)).toBe(false)
      console.log(`MEASURED (${process.platform}) on that disk, the last line of JSON of a send whose parts folder lies there: ${r3.lines.at(-1)}`)
      // 4. THE WAY ON WOULD BE ANOTHER PLACE FOR --scratch (the mark of the sweep that a hard end left in the tool's
      //    folder in a scratch place there): none is offered, and the mark stays as it was
      const scratch = path.join(there, 'scratch')
      const home = path.join(scratch, P.SCRATCH_HOME)
      fs.mkdirSync(home, { recursive: true, mode: 0o700 })
      fs.writeFileSync(path.join(home, 'sweep.lock'), goneLine)
      const r4 = cli(['sums', '--repo', origin, '--branch', BRANCH, '--scratch', scratch])
      expect({ code: r4.code, said: r4.last?.code, way: r4.last?.way, newScratch: r4.last?.newScratch }).toEqual({ code: 39, said: 39, way: 'stop', newScratch: undefined })
      expect(r4.last.error).toMatch(/No other place for --scratch is offered in .*, where the call chose: it gives a file no second name there \(the system says [A-Z]+ at link; exFAT and FAT32 give none\)\. Nothing more is called by itself\. This must be changed first: name a --scratch in a folder that this user may write, on a disk that gives a file a second name \(NTFS on Windows\)\. Then call the line again$/)
      expect(fs.readdirSync(scratch)).toEqual([P.SCRATCH_HOME])
      expect(fs.readFileSync(path.join(home, 'sweep.lock'), 'utf8')).toBe(goneLine)
      console.log(`MEASURED (${process.platform}) on that disk, the last line of JSON of sums whose way on would be another place for --scratch: ${r4.lines.at(-1)}`)
      // 5. WHAT A CLEAN SCRATCH PLACE THERE DOES is said and not judged: a call that needs no second name there
      //    may pass. Whatever its end, no place on that disk is offered
      const r5 = cli(['sums', '--repo', origin, '--branch', BRANCH, '--scratch', path.join(there, 'clean')])
      expect(P.WAY_LIST.includes(r5.last?.way)).toBe(true)
      expect({ way: r5.last?.way === 'new-scratch', newScratch: r5.last?.newScratch }).toEqual({ way: false, newScratch: undefined })
      console.log(`MEASURED (${process.platform}) on that disk, sums in a scratch place that holds nothing yet ended with code ${r5.code} and the way ${r5.last?.way}${r5.code === 0 ? '' : `: ${r5.lines.at(-1)}`}`)
      expect(f.files.size).toBe(3)
    } finally {
      fs.rmSync(there, { recursive: true, force: true })
    }
  }, 240_000)

  it('a value of the line of the way on stands so that the shell hands it on as it is: PowerShell takes every value between single quotes, sh a plain value as it is and every other between single quotes, bash a value with a sign that cannot be seen; what has no line is named. The values are handed through the shell of this system and come back as they were', () => {
    // AS DATA, on every system
    expect(['plain', 'C:\\Films\\with.mp4', "it's", 'a b', '$HOME', '%PATH%', 'a&b', '-x', '’', '1e3'].map((v) => P.SHELL.PowerShell(v))).toEqual(["'plain'", "'C:\\Films\\with.mp4'", "'it''s'", "'a b'", "'$HOME'", "'%PATH%'", "'a&b'", "'-x'", "'’’'", "'1e3'"])
    expect(['', 'a"b', 'a\tb', 'a\nb', 'C:\\My Films\\', 'a\u0085b\\', 'half \ud83c', '\udf28 half'].map((v) => P.SHELL.PowerShell(v))).toEqual([null, null, null, null, null, null, null, null])
    // EVERY NAME THAT WINDOWS CAN GIVE A FILE HAS A LINE (from version 1.4.6 on), but one with half of a two-part
    // sign alone (the last two above): a sign of it that cannot be seen stands as [char] with its number, and the
    // value as the sum of its pieces between round brackets
    expect(['C:\\films\\a\x7fb.mp4', '\u200bat the start', 'at the end\u2028', 'two\x7f\x80together', "it's\u00ad", '\ufeff', 'whole \ud83c\udf28 sign'].map((v) => P.SHELL.PowerShell(v))).toEqual([
      "('C:\\films\\a' + [char]0x007F + 'b.mp4')",
      "('' + [char]0x200B + 'at the start')",
      "('at the end' + [char]0x2028)",
      "('two' + [char]0x007F + [char]0x0080 + 'together')",
      "('it''s' + [char]0x00AD)",
      "('' + [char]0xFEFF)",
      "'whole \ud83c\udf28 sign'",
    ])
    expect(P.SHELL.PowerShell('C:\\Films\\')).toBe("'C:\\Films\\'")
    expect(['plain', '/a/b-c_d.mp4', 'https://github.com/a/b.git', "it's", 'a b', '$HOME', '-x', '', 'a!b', '~'].map((v) => P.SHELL.sh(v))).toEqual(['plain', '/a/b-c_d.mp4', 'https://github.com/a/b.git', "'it'\\''s'", "'a b'", "'$HOME'", "'-x'", "''", "'a!b'", "'~'"])
    expect([P.SHELL.sh('a\tb'), P.SHELL.bash('a\tb'), P.SHELL.bash("a\n'b\\"), P.SHELL.bash('a\x00b'), P.SHELL.bash('plain')]).toEqual([null, "$'a\\x09b'", "$'a\\x0a\\'b\\\\'", null, 'plain'])
    // THROUGH THE SHELL OF THIS SYSTEM: a program that prints what it was handed, in ASCII alone
    const root = room()
    const prints = path.join(root, "prints what it's handed.mjs")
    fs.writeFileSync(prints, "console.log(JSON.stringify(process.argv.slice(2)).replace(/[\\u0080-\\uffff]/g, (c) => '\\\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')))\n")
    const values = ['plain', 'a b', 'a  b', "it's", "''", "a''b", '$HOME', '${HOME}', '$(echo no)', '`echo no`', '$env:TEMP', '$_', '$$', '@args', '@(1,2)', '%PATH%', '%USERPROFILE%', 'a&b', 'a|b', 'a;b', 'a<b>c', 'a^b', '(x)', '[x]', '{a,b}', '*', '?', '~', '#x', 'a!b', '!x', '-x', '--y', 'a=b', 'a,b', 'é', '雪の玉 4k', '’', '‘a’', '“a”', '–x', '1e3', '0x10', '1kb', '.5', 'C:\\dir\\file.mp4', 'C:\\dir\\', '\\\\server\\share', 'a\\b c', 'https://github.com/a/b.git', 'film/4k-parts', "Snow Globe - With Prompt - 3840x2160 (it's).mp4"]
    // (signs that a name on Windows can hold and that cannot be seen: through PowerShell each goes by its number)
    const unseen = ['a\x7fb', '\u200bat the start', 'at the end\u2028', 'two\x7f\x80together', "it's\u00ad", 'a\u0085b c', 'C:\\dir\\a\ufeffb\x7f.mp4', 'nbsp\u00a0x', 'whole \ud83c\udf28 sign']
    const shells: [string, string[]][] = process.platform === 'win32' ? [['PowerShell', [...values, ...unseen]]] : [['sh', values], ['bash', [...values, 'a\tb', 'a\nb', "a\r'\\b", 'a\x7fb']]]
    for (const [shell, handed] of shells) {
      const words = handed.map((v) => P.SHELL[shell](v))
      expect(words.includes(null)).toBe(false)
      const line = `node ${P.SHELL[shell](prints)} ${words.join(' ')}`
      const ran = runLine(line, shell)
      expect(ran.length).toBeGreaterThan(0)
      for (const r of ran) {
        expect({ shell: r.shell, code: r.code, err: r.code === 0 ? '' : r.err }).toEqual({ shell: r.shell, code: 0, err: '' })
        expect({ shell: r.shell, back: r.last }).toEqual({ shell: r.shell, back: handed })
      }
      console.log(`MEASURED (${process.platform}) ${handed.length} values, each as it stands in a line for ${shell}, came back as they were through ${ran.map((r) => r.shell).join(' and through ')}`)
    }
  }, 240_000)

  it('a value of a call that reads as an address with a name inside it is never shown, whatever switch it stands behind: the call ends with code 2 before anything else, and neither the words nor any field of the last line of JSON holds the name or the word of access. So also where such an address stands in the place of the word', async () => {
    const root = room()
    const hidden = 'Wd9-not-to-be-seen'
    const who = 'someone-not-to-be-seen'
    const value = `https://${who}:${hidden}@films.invalid/films/three.mp4`
    // (an origin that is never reached)
    const origin = path.join(root, 'origin.git')
    const calls: [string, string[]][] = [
      ['--out', ['join', '--repo', origin, '--branch', BRANCH, '--name', NAME, '--out', value]],
      ['--scratch', ['join', '--repo', origin, '--branch', BRANCH, '--name', NAME, '--out', path.join(root, 'three.mp4'), '--scratch', value]],
      ['--name', ['join', '--repo', origin, '--branch', BRANCH, '--name', value, '--out', path.join(root, 'three.mp4')]],
      ['--branch', ['sums', '--repo', origin, '--branch', value]],
      ['--scratch', ['sums', '--repo', origin, '--branch', BRANCH, '--scratch', value]],
      ['--manifest-sha256', ['sums', '--repo', origin, '--branch', BRANCH, '--manifest-sha256', value]],
      ['--clone', ['send', '--film', path.join(root, 'film'), '--clone', value, '--branch', BRANCH]],
      ['--film', ['send', '--film', value, '--clone', path.join(root, 'parts'), '--branch', BRANCH]],
      ['--names', ['send', '--film', path.join(root, 'film'), '--clone', path.join(root, 'parts'), '--branch', BRANCH, '--names', `One.mp4,${value}`]],
    ]
    for (const [key, args] of calls) {
      const r = cli(args, root)
      expect({ key, code: r.code, said: r.last?.code, way: r.last?.way, error: r.last?.error }).toEqual({ key, code: 2, said: 2, way: 'stop', error: `${key} reads as an address with a name inside it, where a path or a name is wanted. The value is not shown, and nothing was done: name one that holds no such address` })
      expect(Object.keys(r.last)).toEqual(['tool', 'version', 'word', 'ok', 'code', 'error', 'way'])
      for (const secret of [hidden, who]) expect({ key, shown: `${r.out}${r.err}`.includes(secret) }).toEqual({ key, shown: false })
    }
    // nothing was made: no scratch place, no parts folder, no folder by the name of the address
    expect(fs.readdirSync(root)).toEqual([])
    // SUCH AN ADDRESS IN THE PLACE OF THE WORD, or of a switch: not shown at all (from version 1.4.6 on)
    for (const args of [[value], ['join', value], ['join', `--${value}`, 'x']]) {
      const r = cli(args, root)
      expect({ args: args.length, code: r.code, said: r.last?.code, way: r.last?.way }).toEqual({ args: args.length, code: 2, said: 2, way: 'stop' })
      for (const secret of [hidden, who]) expect({ args: args.length, shown: `${r.out}${r.err}`.includes(secret) }).toEqual({ args: args.length, shown: false })
    }
    expect(cli([value], root).last.word).toBe(null)
    expect(`${cli([value], root).out}${cli([value], root).err}`).not.toContain('films.invalid')
    // the help says it in one sentence
    expect(cli(['help']).out.replace(/\s+/g, ' ')).toContain('No word of access comes that far: an address with one in --repo, and any other value that reads as an address with a name inside it, ends the call with code 2 before anything else, unshown.')
    // THE LIBRARY SAYS THE SAME to a program that calls it, for each of its three words
    for (const call of [() => P.join({ repo: origin, branch: BRANCH, name: NAME, out: value }), () => P.sums({ repo: origin, branch: BRANCH, scratch: value }), () => P.send({ film: path.join(root, 'film'), clone: value, repo: origin, branch: BRANCH })]) {
      const e = await refused(call())
      expect({ code: e.code, way: e.way, shown: `${e.message}${JSON.stringify(e.more ?? {})}`.includes(hidden) }).toEqual({ code: 2, way: 'stop', shown: false })
    }
    // (a folder of this machine whose path reads so is no other case)
    if (process.platform !== 'win32') {
      const folder = path.join(root, 'https:', `${who}:${hidden}@films.invalid`, 'films.git')
      fs.mkdirSync(folder, { recursive: true })
      const r = cli(['sums', '--repo', `https://${who}:${hidden}@films.invalid/films.git`, '--branch', BRANCH], root)
      expect({ code: r.code, way: r.last?.way, error: r.last?.error, shown: `${r.out}${r.err}`.includes(hidden) }).toEqual({ code: 2, way: 'stop', error: '--repo reads as an address with a name inside it, where a folder of this machine is wanted. The value is not shown, and nothing was done: name one that holds no such address', shown: false })
    }
    expect(fs.readdirSync(root).filter((n) => n !== 'https:')).toEqual([])
  })

  // ---- version 1.4.6: the four findings of the eighth look on 5686e8c, one test for each ----

  /** A folder that the try of a new place makes for itself, by its name (from version 1.4.6 on). */
  const TRY_HOME = /^film-parts-try-[0-9]+-[0-9a-f]{8}$/
  /** A path of the try of a new place: its own folder or what lies in it; or a file of the try of version 1.4.5. */
  const ofATry = (p: unknown) => typeof p === 'string' && (TRY_HOME.test(path.basename(p)) || TRY_HOME.test(path.basename(path.dirname(p))) || /\.try(-2)?$/.test(p))

  it('the try of a new place works in a folder that this call made and takes away only what this call made (the eighth look, on Order 656 ruling 4 and Order 657 rulings 11 and 12): a try that passes leaves nothing and never stands at the name it offers, a file of another that comes to a name of the try stays as it is, and a try whose remains cannot be taken away offers no place and names what stays. No mark is touched', async () => {
    const { origin } = await theSending()
    const root = room()
    const dir = path.join(root, 'd')
    fs.mkdirSync(dir)
    const out = path.join(dir, 'three.mp4')
    const mark = `${out}.unfinished.lock`
    fs.writeFileSync(mark, goneLine)
    const laid = fs.statSync(mark, { bigint: true })
    const o = { repo: origin, branch: BRANCH, name: NAME, out, scratch: path.join(root, 'scratch') }
    const untouched = () => {
      const now = fs.statSync(mark, { bigint: true })
      expect([now.ino, now.mtimeNs, now.nlink, fs.readFileSync(mark, 'utf8')]).toEqual([laid.ino, laid.mtimeNs, 1n, goneLine])
    }
    const realMkdir = fs.mkdirSync
    const realLink = fs.linkSync
    const realOpen = fs.openSync
    const realUnlink = fs.unlinkSync
    /** Every folder that is made and every second name that is given while a call runs. */
    const watch = () => {
      const seen = { folders: [] as string[], links: [] as string[][] }
      vi.spyOn(fs, 'mkdirSync').mockImplementation(((p: any, ...rest: any[]) => {
        seen.folders.push(String(p))
        return (realMkdir as any)(p, ...rest)
      }) as any)
      vi.spyOn(fs, 'linkSync').mockImplementation(((a: any, b: any) => {
        seen.links.push([String(a), String(b)])
        return realLink(a, b)
      }) as any)
      return seen
    }

    // 1. THE TRY PASSES. It worked in one folder of its own, which the call made inside the folder of the film, and
    //    gave its second name there: nothing of it stood at the name that is offered or beside the film
    const seen = watch()
    let passed
    try {
      passed = await refused(P.join(o))
    } finally {
      vi.restoreAllMocks()
    }
    expect({ code: passed.code, way: passed.way, newOut: passed.more.newOut }).toEqual({ code: 39, way: 'new-out', newOut: path.join(dir, 'three.2.mp4') })
    const homes = seen.folders.filter((p) => ofATry(p))
    expect(homes.length).toBe(1)
    expect({ in: path.dirname(homes[0]), name: new RegExp(`^film-parts-try-${process.pid}-[0-9a-f]{8}$`).test(path.basename(homes[0])) }).toEqual({ in: dir, name: true })
    // (a step that the system refuses for a moment is tried again: the same pair may stand there more than once)
    const pairs = (links: string[][]) => [...new Set(links.filter(([a, b]) => ofATry(a) || ofATry(b)).map((l) => l.join(' -> ')))]
    expect(pairs(seen.links)).toEqual([`${path.join(homes[0], 'a')} -> ${path.join(homes[0], 'b')}`])
    expect(seen.links.some(([a, b]) => a.startsWith(passed.more.newOut) || b.startsWith(passed.more.newOut))).toBe(false)
    expect(fs.readdirSync(dir)).toEqual(['three.mp4.unfinished.lock'])
    untouched()

    // 2. A FILE OF ANOTHER COMES TO A NAME OF THE TRY in the moment before the try makes its own file there.
    //    (STAND-IN for that moment: the test lays the file at the first step of the try that makes one.) The try made
    //    nothing at that name, so it takes nothing away there: the file stays, with its bytes, and no place is offered
    const foreign = 'this file is not the tool\'s: it must stay as it is\n'
    let planted: string | null = null
    vi.spyOn(fs, 'openSync').mockImplementation(((p: any, flags: any, ...rest: any[]) => {
      if (planted === null && flags === 'wx' && ofATry(p)) {
        planted = String(p)
        const fd = (realOpen as any)(p, 'wx')
        fs.writeSync(fd, foreign)
        fs.closeSync(fd)
      }
      return (realOpen as any)(p, flags, ...rest)
    }) as any)
    let barred
    try {
      barred = await refused(P.join(o))
    } finally {
      vi.restoreAllMocks()
    }
    expect(planted).not.toBe(null)
    expect(fs.existsSync(planted!) && fs.readFileSync(planted!, 'utf8')).toBe(foreign)
    expect({ code: barred.code, way: barred.way, newOut: barred.more.newOut, next: cut(barred).next, field: cut(barred).field }).toEqual({ code: 39, way: 'stop', newOut: undefined, next: null, field: null })
    const home = path.dirname(planted!)
    expect(barred.message.endsWith(`. No other file for --out is offered in ${dir}, where the call chose: the system says EEXIST at open there. What stands at the names that the call made for its try stays as it is: ${home}. The tool has no film and no mark there. Nothing more is called by itself. This must be changed first: name an --out in a folder that this user may write, on a disk that gives a file a second name (NTFS on Windows). Then call the line again`)).toBe(true)
    expect(fs.readdirSync(home)).toEqual(['a'])
    untouched()
    fs.rmSync(home, { recursive: true })

    // 2b. A FILE OF ANOTHER STANDS AT A NAME OF THE TRY WHEN THE TRY COMES TO TAKE ITS OWN AWAY. (STAND-IN for that
    //     moment: right after the try gave its file the second name, the test takes that name away and lays an empty
    //     file there.) An empty file is what a file of the try can be, but this one is not the file that this call
    //     made: the disk has other numbers for it. It stays, the try's own file goes, and no place is offered
    let swapped: string | null = null
    vi.spyOn(fs, 'linkSync').mockImplementation(((a: any, b: any) => {
      realLink(a, b)
      if (swapped === null && ofATry(b)) {
        swapped = String(b)
        realUnlink(b)
        fs.writeFileSync(b, '')
      }
    }) as any)
    let changed
    try {
      changed = await refused(P.join(o))
    } finally {
      vi.restoreAllMocks()
    }
    expect(swapped).not.toBe(null)
    const home2 = path.dirname(swapped!)
    expect(fs.readdirSync(home2)).toEqual(['b'])
    expect(fs.readFileSync(swapped!, 'utf8')).toBe('')
    expect({ code: changed.code, way: changed.way, newOut: changed.more.newOut, next: cut(changed).next, field: cut(changed).field }).toEqual({ code: 39, way: 'stop', newOut: undefined, next: null, field: null })
    expect(changed.message.endsWith(`. No other file for --out is offered in ${dir}, where the call chose: what the try made there could not be taken away again (what stands at ${swapped} is no longer what the try made), and a join must take away what it makes. What stands at the names that the call made for its try stays as it is: ${swapped}, ${home2}. The tool has no film and no mark there. Nothing more is called by itself. This must be changed first: name an --out in a folder that this user may write, on a disk that gives a file a second name (NTFS on Windows). Then call the line again`)).toBe(true)
    untouched()
    fs.rmSync(home2, { recursive: true })

    // 2c. A DISK THAT NUMBERS A FILE ANEW WHEN ITS FIRST BYTES LIE IN IT. (STAND-IN: the first look through the
    //     handle of the try's file is answered with another number for the file than the disk has for it later.)
    //     The try asks once more through the same handle when the bytes lie on the disk, and knows its file by
    //     those numbers: it takes away all that it made, and the place passes
    const realFstat = fs.fstatSync
    let tryFd: number | null = null
    let looks = 0
    vi.spyOn(fs, 'openSync').mockImplementation(((p: any, flags: any, ...rest: any[]) => {
      const fd = (realOpen as any)(p, flags, ...rest)
      if (flags === 'wx' && ofATry(p)) tryFd = fd
      return fd
    }) as any)
    vi.spyOn(fs, 'fstatSync').mockImplementation(((fd: any, ...rest: any[]) => {
      const st = (realFstat as any)(fd, ...rest)
      if (fd !== tryFd || looks++ > 0) return st
      return Object.assign(Object.create(Object.getPrototypeOf(st)), st, { ino: st.ino + 1n })
    }) as any)
    let renumbered
    try {
      renumbered = P.tryPlace(dir)
    } finally {
      vi.restoreAllMocks()
    }
    expect(looks).toBe(2)
    expect(renumbered).toEqual({ no: null, stays: [] })
    expect(fs.readdirSync(dir)).toEqual(['three.mp4.unfinished.lock'])
    untouched()

    // 3. WHAT THE TRY MADE CANNOT BE TAKEN AWAY AGAIN. (STAND-IN: the system refuses it with EPERM, as in a folder
    //    in which a user may make a file and may not take one away.) The place did not pass: none is offered, the
    //    way on is stop, and the words name whole what stays
    const kept = new Set<string>()
    vi.spyOn(fs, 'unlinkSync').mockImplementation(((p: any) => {
      if (ofATry(p)) {
        kept.add(String(p))
        throw Object.assign(new Error('EPERM: operation not permitted, unlink'), { code: 'EPERM', syscall: 'unlink', errno: -1 })
      }
      return realUnlink(p)
    }) as any)
    let stuck
    try {
      stuck = await refused(P.join({ ...o, patience: [1, 1] }))
    } finally {
      vi.restoreAllMocks()
    }
    expect({ code: stuck.code, way: stuck.way, newOut: stuck.more.newOut, next: cut(stuck).next, field: cut(stuck).field }).toEqual({ code: 39, way: 'stop', newOut: undefined, next: null, field: null })
    expect(kept.size).toBe(2)
    const home3 = path.dirname([...kept][0])
    expect(stuck.message.endsWith(`. No other file for --out is offered in ${dir}, where the call chose: what the try made there could not be taken away again (the system says EPERM at unlink), and a join must take away what it makes. What stands at the names that the call made for its try stays as it is: ${path.join(home3, 'b')}, ${path.join(home3, 'a')}, ${home3}. The tool has no film and no mark there. Nothing more is called by itself. This must be changed first: name an --out in a folder that this user may write, on a disk that gives a file a second name (NTFS on Windows). Then call the line again`)).toBe(true)
    expect(fs.readdirSync(home3).sort()).toEqual(['a', 'b'])
    untouched()
    fs.rmSync(home3, { recursive: true })
    expect(fs.readdirSync(dir)).toEqual(['three.mp4.unfinished.lock'])

    // 4. ANOTHER PLACE FOR --scratch is tried in the same way: in a folder of the try's own inside the place that
    //    was named. The place that is offered is never made and never taken away
    const scratch = path.join(root, 'scratch-b')
    const tools = path.join(scratch, P.SCRATCH_HOME)
    fs.mkdirSync(tools, { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(tools, 'sweep.lock'), goneLine)
    const seen4 = watch()
    let other
    try {
      other = await refused(P.sums({ repo: origin, branch: BRANCH, scratch }))
    } finally {
      vi.restoreAllMocks()
    }
    const place = path.join(scratch, 'film-parts-place-2')
    expect({ code: other.code, way: other.way, newScratch: other.more.newScratch }).toEqual({ code: 39, way: 'new-scratch', newScratch: place })
    expect(seen4.folders.includes(place)).toBe(false)
    const homes4 = seen4.folders.filter((p) => ofATry(p))
    expect(homes4.map((p) => path.dirname(p))).toEqual([scratch])
    expect(pairs(seen4.links)).toEqual([`${path.join(homes4[0], 'a')} -> ${path.join(homes4[0], 'b')}`])
    expect(fs.readdirSync(scratch)).toEqual([P.SCRATCH_HOME])
    expect(fs.readFileSync(path.join(tools, 'sweep.lock'), 'utf8')).toBe(goneLine)

    // 5. THE TRY BY ITSELF, as the library carries it out for its tests: it says no and names nothing where the
    //    folder is not there, and it leaves a folder as it found it where it passes
    expect(P.tryPlace(path.join(root, 'not there'))).toEqual({ no: 'the system says ENOENT at mkdir there', stays: [] })
    expect(P.tryPlace(dir)).toEqual({ no: null, stays: [] })
    expect(fs.readdirSync(dir)).toEqual(['three.mp4.unfinished.lock'])
    untouched()
  }, 240_000)

  it('a name beside the film is free only where the disk itself finds nothing at it and at the names that a join lays beside it, and where no name of the folder is the same without regard to the case of its letters (the eighth look, on Order 656 ruling 1 and Order 657 ruling 11): a name that is taken in either way is passed over, the next one is offered, and its line joins the film there', async () => {
    const { origin, f } = await theSending()
    const root = room()
    const dir = path.join(root, 'd')
    fs.mkdirSync(dir)
    const out = path.join(dir, 'three.mp4')
    fs.writeFileSync(`${out}.unfinished.lock`, goneLine)
    // (what stands in the folder under names that differ from the tool's next names by the case of letters alone: a
    // film of another, and the mark of a join of another beside a third name)
    const others: [string, string][] = [
      ['THREE.2.MP4', 'a film of another\n'],
      ['Three.3.mp4.UNFINISHED.LOCK', 'the mark of a join of another\n'],
    ]
    for (const [name, bytes] of others) fs.writeFileSync(path.join(dir, name), bytes)
    const scratch = path.join(root, 'scratch')
    const told = cli(['join', '--repo', origin, '--branch', BRANCH, '--name', NAME, '--out', out, '--scratch', scratch])
    const offered = path.join(dir, 'three.4.mp4')
    expect({ code: told.code, way: told.last?.way, newOut: told.last?.newOut }).toEqual({ code: 39, way: 'new-out', newOut: offered })
    const line = cut({ message: told.last.error })
    expect(line.shell).toBe(SHELL_HERE)
    // THE LINE IS RUN AS IT STANDS: the film lies at the name that was free, and what others had there is as it was
    for (const r of runLine(line.next!, line.shell!, () => fs.rmSync(offered, { force: true }))) {
      expect({ shell: r.shell, code: r.code, err: r.code === 0 ? '' : r.err }).toEqual({ shell: r.shell, code: 0, err: '' })
      expect(r.last).toMatchObject({ ok: true, state: 'DONE', partsFetched: 3, way: 'done' })
    }
    expect(fs.readFileSync(offered).equals(f.files.get(NAME)!)).toBe(true)
    for (const [name, bytes] of others) expect(fs.readFileSync(path.join(dir, name), 'utf8')).toBe(bytes)
    expect(fs.readdirSync(dir).sort()).toEqual(['THREE.2.MP4', 'Three.3.mp4.UNFINISHED.LOCK', 'three.4.mp4', 'three.mp4.unfinished.lock'])
    console.log(`MEASURED (${process.platform}) beside THREE.2.MP4 and Three.3.mp4.UNFINISHED.LOCK the way on named three.4.mp4, and its line, run as it stands in ${line.shell}, joined the film there: ${line.next}`)

    // STAND-IN for a name that the disk knows and the list of the folder does not show (Windows knows a file by a
    // short name as well): the list of this folder is handed out without one name. The disk is asked at the name
    // itself and at what a join lays beside it, so the name is passed over all the same
    const dir2 = path.join(root, 'e')
    fs.mkdirSync(dir2)
    const out2 = path.join(dir2, 'three.mp4')
    fs.writeFileSync(`${out2}.unfinished.lock`, goneLine)
    const hidden = 'three.2.mp4.unfinished'
    fs.writeFileSync(path.join(dir2, hidden), 'what a join of another wrote\n')
    const realList = fs.readdirSync
    vi.spyOn(fs, 'readdirSync').mockImplementation(((p: any, ...rest: any[]) => {
      const names = (realList as any)(p, ...rest)
      return path.resolve(String(p)) === dir2 && Array.isArray(names) ? names.filter((n: unknown) => n !== hidden) : names
    }) as any)
    let e2
    try {
      e2 = await refused(P.join({ repo: origin, branch: BRANCH, name: NAME, out: out2, scratch }))
    } finally {
      vi.restoreAllMocks()
    }
    expect({ code: e2.code, way: e2.way, newOut: e2.more.newOut }).toEqual({ code: 39, way: 'new-out', newOut: path.join(dir2, 'three.3.mp4') })
    expect(fs.readFileSync(path.join(dir2, hidden), 'utf8')).toBe('what a join of another wrote\n')
    expect(fs.readdirSync(dir2).sort()).toEqual([hidden, 'three.mp4.unfinished.lock'])
  }, 240_000)

  it('the line is part of the offer (the eighth look, on Order 656 ruling 1): a new place is offered only together with its whole line for the shell that the words name, and where no line can be written no place is offered, no typed value stands and the way on is stop. A name that Windows can give a folder has a line also where it holds a sign that cannot be seen: the sign stands in the line as [char] with its number, and the line run as it stands joins the film', async () => {
    const { origin, f } = await theSending()
    const root = room()
    const scratch = path.join(root, 'scratch')
    // 1. A FOLDER WHOSE NAME HOLDS THE SIGN 7f, which cannot be seen and which Windows takes in a name: the line of
    //    this system holds no such sign itself, and it is run as it stands
    const dir = path.join(root, 'with\x7fsign')
    fs.mkdirSync(dir)
    const out = path.join(dir, 'three.mp4')
    fs.writeFileSync(`${out}.unfinished.lock`, goneLine)
    const told = cli(['join', '--repo', origin, '--branch', BRANCH, '--name', NAME, '--out', out, '--scratch', scratch])
    const offered = path.join(dir, 'three.2.mp4')
    expect({ code: told.code, way: told.last?.way, newOut: told.last?.newOut }).toEqual({ code: 39, way: 'new-out', newOut: offered })
    const line = cut({ message: told.last.error })
    expect(line.shell).toBe(process.platform === 'win32' ? 'PowerShell' : 'bash')
    expect(line.next).toContain(process.platform === 'win32' ? "with' + [char]0x007F + 'sign" : 'with\\x7fsign')
    expect(/[\x00-\x1f\x7f-\x9f]/.test(line.next!)).toBe(false)
    for (const r of runLine(line.next!, line.shell!, () => fs.rmSync(offered, { force: true }))) {
      expect({ shell: r.shell, code: r.code, err: r.code === 0 ? '' : r.err }).toEqual({ shell: r.shell, code: 0, err: '' })
      expect(r.last).toMatchObject({ ok: true, state: 'DONE', partsFetched: 3, way: 'done' })
    }
    expect(fs.readFileSync(offered).equals(f.files.get(NAME)!)).toBe(true)
    console.log(`MEASURED (${process.platform}) a folder with the sign 7f in its name: the line of the way on, run as it stands in ${line.shell}, joined the film there: ${line.next}`)

    // 2. THE LINE FOR PowerShell OF THE SAME FOLDER, on every system. (STAND-IN where this is not Windows: the
    //    library is told that the system is Windows, and writes the line that it writes there.)
    const o = { repo: origin, branch: BRANCH, name: NAME, out, scratch, platform: 'win32' }
    const e = await refused(P.join(o))
    const third = path.join(dir, 'three.3.mp4')
    expect({ code: e.code, way: e.way, newOut: e.more.newOut, shell: cut(e).shell }).toEqual({ code: 39, way: 'new-out', newOut: third, shell: 'PowerShell' })
    const ps = (v: string) => `'${v.replace(/'/g, "''")}'`
    const [before, after] = third.split('\x7f')
    expect(cut(e).next).toBe(['node', ps(TOOL), 'join', '--repo', ps(origin), '--branch', ps(BRANCH), '--name', ps(NAME), '--out', `(${ps(before)} + [char]0x007F + ${ps(after)})`, '--scratch', ps(scratch)].join(' '))
    console.log(`${process.platform === 'win32' ? 'MEASURED' : 'STAND-IN'} (${process.platform}) the line for PowerShell of a folder with the sign 7f in its name, as the tool printed it: ${cut(e).next}`)

    // 3. WHERE NO LINE CAN BE WRITTEN, NO PLACE IS OFFERED. (STAND-IN, on a system that is not Windows: a folder with
    //    a double quote in its name, which no folder on Windows can have, and the library told that the system is
    //    Windows.) No typed value stands, the place is not even tried, and the words name what must be changed
    if (process.platform !== 'win32') {
      const dirQ = path.join(root, 'with "a quote"')
      fs.mkdirSync(dirQ)
      const outQ = path.join(dirQ, 'three.mp4')
      fs.writeFileSync(`${outQ}.unfinished.lock`, goneLine)
      const made: string[] = []
      const realMkdir = fs.mkdirSync
      vi.spyOn(fs, 'mkdirSync').mockImplementation(((p: any, ...rest: any[]) => {
        made.push(String(p))
        return (realMkdir as any)(p, ...rest)
      }) as any)
      let none
      try {
        none = await refused(P.join({ ...o, out: outQ }))
      } finally {
        vi.restoreAllMocks()
      }
      expect({ code: none.code, way: none.way, newOut: none.more.newOut, next: cut(none).next, field: cut(none).field }).toEqual({ code: 39, way: 'stop', newOut: undefined, next: null, field: null })
      expect(none.message.endsWith(`. No other file for --out is offered in ${dirQ}, where the call chose: the next line cannot be written whole for PowerShell, because the value of --out is empty or holds a double quote, a sign below the blank (a tab, a line end and their like) or half a sign, or a blank and a backslash at its end, which the versions of PowerShell do not hand on alike. Nothing more is called by itself. This must be changed first: write the value of --out without that (no name of a file or a folder on Windows is empty or holds a double quote or a sign below the blank). Then call the line again`)).toBe(true)
      expect(made.filter((p) => ofATry(p))).toEqual([])
      expect(fs.readdirSync(dirQ)).toEqual(['three.mp4.unfinished.lock'])
      // (the same folder on this system, where sh takes a double quote between single quotes: the place is offered)
      const here = await refused(P.join({ ...o, out: outQ, platform: undefined }))
      expect({ way: here.way, newOut: here.more.newOut, shell: cut(here).shell }).toEqual({ way: 'new-out', newOut: path.join(dirQ, 'three.2.mp4'), shell: 'sh' })
    }
    // A TYPED VALUE NEVER STANDS WITHOUT ITS LINE: the help says both in one sentence each
    const help = cli(['help']).out.replace(/\s+/g, ' ')
    expect(help).toContain('The line is part of the offer: where it cannot be written whole, no place is offered and the way is stop.')
    expect(help).toContain('Every name that Windows can give a file has a line, but one with half of a two-part sign alone, which no line can carry; a value with a double quote or a sign below the blank has none.')
  }, 240_000)

  it('what the tool does not know is never said again (the eighth look, on Order 656 ruling 3): the field word of the last line of JSON carries one of the tool\'s own words or null, and a word, a switch or a value that is none of the tool\'s stands neither in the words of the refusal nor in any field', () => {
    const root = room()
    const raw = 'Zq7-typed-by-mistake'
    // (an origin that is never reached)
    const origin = path.join(root, 'origin.git')
    const noWord = /^film-parts was called with a word that is none of its own, and nothing was done; what stood there is not shown\. Its words are send, join, sums, plan and help$/
    const calls: [string[], string | null, RegExp][] = [
      [[raw], null, noWord],
      [[raw, '--repo', origin], null, noWord],
      [[`--${raw}`], null, noWord],
      [['join', `--${raw}`, 'x'], 'join', /^join does not know what stands at place 1 after the word, which is not shown; its switches are --repo, --branch, --name, --out, /],
      [['join', '--repo', origin, raw], 'join', /^join does not know what stands at place 3 after the word, which is not shown; its switches are --repo, /],
      [['sums', '--repo', origin, '--branch', BRANCH, `--${raw}=1`], 'sums', /^sums does not know what stands at place 5 after the word, which is not shown; its switches are --repo, /],
      [['send', '--film', root, '--clone', path.join(root, 'parts'), '--branch', BRANCH, '--tries', raw], 'send', /^--tries wants a whole number of at most 15 digits; what stood there is not shown\. /],
      [['plan', '--bytes', `12,${raw}`], 'plan', /^--bytes wants a whole number of at most 15 digits; what stood there is not shown\. /],
      [['sums', '--repo', origin, '--branch', `${raw} with a blank`], 'sums', /^--branch wants a branch name in plain ASCII without spaces; what stood there is not shown$/],
    ]
    for (const [args, word, says] of calls) {
      const r = cli(args, root)
      expect({ args, code: r.code, said: r.last?.code, word: r.last?.word, way: r.last?.way }).toEqual({ args, code: 2, said: 2, word, way: 'stop' })
      expect(r.last.error).toMatch(says)
      expect(Object.keys(r.last)).toEqual(['tool', 'version', 'word', 'ok', 'code', 'error', 'way'])
      expect({ args, shown: `${r.out}${r.err}`.includes(raw) }).toEqual({ args, shown: false })
    }
    // THE TOOL'S OWN WORDS stand in the field as they are, and a call without a word carries null
    for (const word of ['send', 'join', 'sums', 'plan']) expect(cli([word], root).last).toMatchObject({ word, ok: false, code: 2, way: 'stop' })
    expect(cli([], root).last).toMatchObject({ word: null, ok: false, code: 2, way: 'stop' })
    expect(cli(['plan', '--bytes', '100000000'], root).last).toMatchObject({ word: 'plan', ok: true, way: 'done' })
    // nothing was made
    expect(fs.readdirSync(root)).toEqual([])
    // the help says it in one sentence
    expect(cli(['help']).out.replace(/\s+/g, ' ')).toContain("What the tool does not know (a word, a switch, what stands where a number belongs) is never said again, in the words or in the last line: the field word carries one of the tool's own words, or null.")
  })
})
