// Order 644 on a hosted Windows machine: what that order wants MEASURED there, under both entry points of git.
// This file lives on the rehearsal branch alone. It uses the library of the tool as the tool itself does, and
// git as this step finds it. It ends with code 0 whatever it finds: a red run sends a mail. Every finding is a
// line that begins with MEASURED or PROBLEM, printed and written to order644.txt beside the other files.
// It changes no setting of the user or of the machine. Where a setting is needed, it is a file of this proof's
// own, named to one child program by its environment (GIT_CONFIG_GLOBAL).
// Of git's settings it prints those that concern hooks, and no other: no address and no word of access.
//
// ONE, THE HOOKS (MUST ONE c). A whole sending by the library (send, sums, join of every film) beside hooks of
// every name that write a mark when they run, laid as the test lays them. At the first call of git in each
// word that works in a git folder of the tool, git itself is asked, with the very words the tool hands it:
// where it looks for hooks, what core.hooksPath is and where the value comes from, which hook.<step>.enabled
// it sees, and which hooks it lists for a step. The same is asked without the words of the tool, to show what
// the machine and the settings give by themselves. Twice: the machine as it is, and under a settings file of
// this proof's own that names another folder of hooks and defines a hook for every step.
//
// TWO, THE HOUR (MUST TWO e). By the library's own function: how the hour at which a process began is read
// here, how long one reading takes, whether readings of one living process give the same value, a process
// begun later, a process that is gone.
//
// THREE, WRITTEN THROUGH (MUST TWO c). What this system answers when a folder is to be written through, in
// each of the two ways the library tries, and what the library's function makes of it.
//
// FOUR, THE HOME FOLDER OF THE USER (run 16 found the name AppData in an empty home folder after a send). What
// the PowerShell that reads the hour writes into the home folder of the user: in a home folder that was empty,
// after one reading by the tool's function, after ten more, and after PowerShell was started with nothing to
// do; and in the home folder of this machine's own user, the names and times of PowerShell's folder before and
// after one reading. Names, sizes and times alone are printed, nothing that lies in a file.
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SELF = fileURLToPath(import.meta.url)
const ROOT = process.env.PROOF_ROOT || path.resolve(path.dirname(SELF), '..', '..')
const LIB = path.join(ROOT, 'tools', 'lib', 'film-parts.mjs')
const TEMP = process.env.RUNNER_TEMP || os.tmpdir()
const OUT = path.join(TEMP, 'parts-proof-584')
const NOTES = path.join(OUT, 'order644.txt')
const WIN = process.platform === 'win32'
const BRANCH = 'film/4k-parts'
const PIN = '0123456789abcdef0123456789abcdef01234567'
const PART = 1000
/** Every step for which git documents a hook (githooks, git 2.54): the list of the tool and of its test. */
const EVENTS = ['applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit', 'pre-rebase', 'post-checkout', 'post-merge', 'pre-push', 'pre-receive', 'update', 'proc-receive', 'post-receive', 'post-update', 'reference-transaction', 'push-to-checkout', 'pre-auto-gc', 'post-rewrite', 'sendemail-validate', 'fsmonitor-watchman', 'p4-changelist', 'p4-prepare-changelist', 'p4-post-changelist', 'p4-pre-submit', 'post-index-change']

fs.mkdirSync(OUT, { recursive: true })
const note = (line) => {
  console.log(line)
  fs.appendFileSync(NOTES, `${line}\n`)
}
const measured = (line) => note(`MEASURED: ${line}`)
const problem = (line) => note(`PROBLEM: ${line}`)
const short = (text, n = 400) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const msSince = (t0) => Number(process.hrtime.bigint() - t0) / 1e6
const slash = (p) => p.replace(/\\/g, '/')
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
/** Two paths that name one place: with either slash, and on Windows in either case. */
const samePlace = (a, b) => {
  const n = (p) => (WIN ? path.resolve(p).toLowerCase() : path.resolve(p))
  return Boolean(a) && Boolean(b) && n(a) === n(b)
}
const stats = (list) => {
  const s = [...list].sort((a, b) => a - b)
  return `least ${s[0].toFixed(1)} ms, middle ${s[Math.floor(s.length / 2)].toFixed(1)} ms, most ${s.at(-1).toFixed(1)} ms`
}
/** git as this step finds it, with no word of the tool. */
const plainGit = (args, o = {}) => {
  const r = spawnSync('git', args, { encoding: 'utf8', windowsHide: true, timeout: 120000, input: o.input, cwd: o.cwd, env: o.env })
  return { code: r.status, out: String(r.stdout ?? '').trim(), err: short(r.stderr || r.error?.message, 300) }
}
const mustGit = (args, o) => {
  const r = plainGit(args, o)
  if (r.code !== 0) throw new Error(`git ${args.slice(0, 4).join(' ')}: code ${r.code}: ${r.err}`)
  return r.out
}
/** What a hook writes when it runs: the git folder it ran for, under marks/near, or marks/far at the far end. */
const says = (marks, event, where) => `case "$(pwd)" in */origin.git) side=far;; *) side=near;; esac; echo "$GIT_DIR" >> "${slash(marks)}/$side/${event}.${where}"`
const lay = (marks, folder, where) => {
  fs.mkdirSync(folder, { recursive: true })
  for (const e of EVENTS) fs.writeFileSync(path.join(folder, e), `#!/bin/sh\n${says(marks, e, where)}\nexit 0\n`, { mode: 0o755 })
  return folder
}
const marksOf = (marks, side) => fs.readdirSync(path.join(marks, side)).sort()

// ---------------------------------------------------------------------------------------------------------------
// the machine

function machine(P) {
  note(`--- Order 644, the machine, ${new Date().toISOString()}`)
  measured(`${os.type()} ${os.release()} ${os.arch()}, node ${process.version}, ${os.cpus().length} processors`)
  measured(`git says: ${short(plainGit(['--version']).out)}`)
  const where = spawnSync(WIN ? 'where' : 'which', ['git'], { encoding: 'utf8', windowsHide: true })
  const found = String(where.stdout ?? '').split(/\r?\n/).filter(Boolean)
  measured(`git is found first at ${found[0] ?? '(not found)'}${found.length > 1 ? ` (and after it at ${found.slice(1).join(', ')})` : ''}`)
  measured(`the tool's library says it is version ${P.VERSION}`)
  const head = plainGit(['-C', ROOT, 'rev-parse', 'HEAD'])
  const tree = plainGit(['-C', ROOT, 'ls-tree', 'HEAD', '--', 'tools/film-parts.mjs', 'tools/lib/film-parts.mjs', 'tests/film-parts.test.ts'])
  if (head.code === 0 && tree.code === 0) measured(`the commit of this checkout is ${head.out}; the three files of the tool in it, by git's names of their bytes: ${tree.out.split(/\r?\n/).map((l) => `${l.split(/\s+/)[2]} ${l.split('\t')[1]}`).join(', ')}`)
  else problem(`the commit of this checkout could not be read: code ${head.code} ${head.err}; code ${tree.code} ${tree.err}`)
}

// ---------------------------------------------------------------------------------------------------------------
// ONE, the hooks

/** git itself, asked about hooks in a git folder of the tool: with the words of the tool, and without them. */
async function readBack(P, label, word, gitDir, hooks) {
  const tool = async (args) => {
    const r = await P.runGit(args, { gitDir, hooks })
    return { code: r.code, out: r.stdout.toString('utf8').trim(), err: short(r.stderr, 300) }
  }
  const plain = (args) => plainGit(['--git-dir', gitDir, ...args])
  const tabs = (text) => text.split(/\r?\n/).filter(Boolean).map((l) => l.split('\t').join(' | '))
  const at = `${label}, ${word}`
  let names = null
  try {
    names = fs.readdirSync(hooks)
  } catch {
    names = null
  }
  // where git looks for hooks
  const a = await tool(['rev-parse', '--git-path', 'hooks'])
  const b = plain(['rev-parse', '--git-path', 'hooks'])
  const whole = path.isAbsolute(hooks)
  note(`${a.code === 0 && samePlace(a.out, hooks) && whole && names?.length === 0 ? 'MEASURED' : 'PROBLEM'}: ${at}: git itself, asked with the words of the tool where it looks for hooks (rev-parse --git-path hooks), says "${a.out}"${a.code ? ` (code ${a.code}: ${a.err})` : ''}. The folder the tool made for this call is "${hooks}": ${samePlace(a.out, hooks) ? 'the same place' : 'NOT THE SAME PLACE'}, ${whole ? 'named by its whole path' : 'NOT NAMED BY ITS WHOLE PATH'}, ${names ? `${names.length} names in it` : 'NOT THERE'}. Asked without the words of the tool, git says "${b.out}"${b.code ? ` (code ${b.code}: ${b.err})` : ''}${fs.existsSync(path.join(gitDir, 'hooks')) ? `; the hooks folder of this git folder holds ${fs.readdirSync(path.join(gitDir, 'hooks')).length} hooks of this proof` : ''}`)
  // the setting itself, and where its value comes from
  const c = await tool(['config', '--show-scope', '--show-origin', '--get', 'core.hooksPath'])
  const all = await tool(['config', '--show-scope', '--show-origin', '--get-all', 'core.hooksPath'])
  const d = plain(['config', '--show-scope', '--show-origin', '--get', 'core.hooksPath'])
  const value = c.out.split('\t').at(-1)
  note(`${c.code === 0 && c.out.startsWith('command\t') && samePlace(value, hooks) ? 'MEASURED' : 'PROBLEM'}: ${at}: the setting core.hooksPath as git itself gives it under the words of the tool (config --show-scope --show-origin --get), as scope | where from | value: "${tabs(c.out).join(' ; ')}"${c.code ? ` (code ${c.code}: ${c.err})` : ''}. Every value git sees, the last one counts: ${tabs(all.out).map((l) => `"${l}"`).join(' ; ') || 'none'}. Without the words of the tool: ${d.code === 0 ? `"${tabs(d.out).join(' ; ')}"` : `not set (code ${d.code})`}`)
  // the switch of every step
  const e = await tool(['config', '--show-scope', '--get-regexp', '^hook\\..*\\.enabled$'])
  const off = new Set()
  const other = []
  for (const l of e.out.split(/\r?\n/).filter(Boolean)) {
    const m = /^command\thook\.(.+)\.enabled false$/.exec(l)
    if (m) off.add(m[1])
    else other.push(l.split('\t').join(' | '))
  }
  const missing = EVENTS.filter((x) => !off.has(x))
  const f = plain(['config', '--show-scope', '--get-regexp', '^hook\\.'])
  const scopes = new Map()
  for (const l of f.out.split(/\r?\n/).filter(Boolean)) scopes.set(l.split('\t')[0], (scopes.get(l.split('\t')[0]) ?? 0) + 1)
  note(`${missing.length === 0 && other.length === 0 ? 'MEASURED' : 'PROBLEM'}: ${at}: the switches hook.<step>.enabled as git itself gives them under the words of the tool (config --show-scope --get-regexp): ${off.size} of the ${EVENTS.length} steps stand at false with the scope "command"${missing.length ? `; NOT THERE: ${missing.join(', ')}` : ''}${other.length ? `; other lines: ${other.slice(0, 4).join(' ; ')}` : ''}. Without the words of the tool git sees ${f.code === 0 ? [...scopes].map(([s, n]) => `${n} settings that begin with hook. in the scope "${s}"`).join(', ') : `no setting that begins with hook. (code ${f.code})`}`)
  // the hooks git lists for a step (a word that git has from 2.54 on)
  const g = await tool(['hook', 'list', 'reference-transaction'])
  const h = plain(['hook', 'list', 'reference-transaction'])
  const listed = (r) => (r.code === 129 ? 'this git has no such word (code 129)' : `code ${r.code}, it prints "${short(r.out, 200)}"${r.err ? ` and says "${short(r.err, 200)}"` : ''}`)
  // what this word prints for a hook that is switched off differs from one git to the next: it is printed as it
  // comes and not judged here. What counts is whether a hook ran, and the mark files say that
  measured(`${at}: the hooks git itself lists for the step reference-transaction (hook list) under the words of the tool: ${listed(g)}. Without the words of the tool: ${listed(h)}`)
}

/** The child program of one pass: a whole sending by the library, with git asked on the way. */
async function hookedChild(base, label) {
  const P = await import(pathToFileURL(LIB).href)
  const film = path.join(base, 'film')
  const origin = path.join(base, 'origin.git')
  const template = path.join(base, 'for-a-git-folder')
  const marks = path.join(base, 'marks')
  const out = path.join(base, 'joined')
  const scratch = path.join(base, 'scratch')
  const seen = { folders: 0, calls: 0, withFolder: 0, notWhole: 0, notThere: 0, mostNames: 0, withoutFolder: [], asked: [] }
  let word = 'send'
  const git = async (args, o = {}) => {
    let i = 0
    while (args[i] === '-c' || args[i] === '-C') i += 2
    seen.calls++
    if (o.hooks === undefined) seen.withoutFolder.push(`${word}: ${args[i]}`)
    else {
      seen.withFolder++
      if (!path.isAbsolute(o.hooks)) seen.notWhole++
      try {
        seen.mostNames = Math.max(seen.mostNames, fs.readdirSync(o.hooks).length)
      } catch {
        seen.notThere++
      }
    }
    if (o.gitDir && o.hooks && !seen.asked.includes(word) && fs.existsSync(path.join(o.gitDir, 'HEAD'))) {
      seen.asked.push(word)
      try {
        await readBack(P, label, word, o.gitDir, o.hooks)
      } catch (e) {
        problem(`${label}, ${word}: git could not be asked: ${short(e?.stack ?? e)}`)
      }
    }
    const r = await P.runGit(args, o)
    // a hook of every name into the hooks folder of every git folder the tool makes, the moment git has made it
    if (args[i] === 'init' && r.code === 0) {
      fs.cpSync(template, path.join(args.at(-1), 'hooks'), { recursive: true })
      seen.folders++
    }
    return r
  }
  const answer = { seen }
  try {
    const sent = await P.send({ film, clone: path.join(base, 'parts'), repo: origin, branch: BRANCH, partBytes: PART, pushBytes: 2 * PART, gap: 0, minutes: 0, git })
    answer.sent = sent.state
    word = 'sums'
    const sums = await P.sums({ repo: origin, branch: BRANCH, manifestSha256: sent.manifestSha256, scratch, git })
    answer.sums = sums.state
    word = 'join'
    answer.joined = []
    for (const f of sums.files) answer.joined.push({ name: f.name, state: (await P.join({ repo: origin, branch: BRANCH, name: f.name, out: path.join(out, f.name), manifestSha256: sent.manifestSha256, scratch, git })).state })
  } catch (e) {
    answer.thrown = short(e?.stack ?? e, 900)
  }
  answer.near = marksOf(marks, 'near')
  answer.far = marksOf(marks, 'far')
  // THE SAME STEP WITH AND WITHOUT THE WORDS OF THE TOOL, in a git folder of this proof's own that holds the same
  // hooks: a name is written by git as it is, and then by git as the tool calls it
  try {
    const ctl = path.join(base, 'without-the-tool.git')
    mustGit(['init', '--quiet', '--bare', '--template=', ctl])
    fs.cpSync(template, path.join(ctl, 'hooks'), { recursive: true })
    const blob = mustGit(['--git-dir', ctl, 'hash-object', '-w', '--stdin'], { input: 'a name is written\n' })
    // a hook ran when its mark file is new or has grown: the making of this git folder may have run one already
    const sizes = () => new Map(marksOf(marks, 'near').map((n) => [n, fs.statSync(path.join(marks, 'near', n)).size]))
    const ran = async (how) => {
      const before = sizes()
      await how()
      return [...sizes()].filter(([n, size]) => size > (before.get(n) ?? 0)).map(([n]) => n)
    }
    const empty = path.join(base, 'empty-of-the-proof')
    fs.mkdirSync(empty)
    answer.control = {
      asItIs: await ran(async () => void mustGit(['--git-dir', ctl, 'update-ref', 'refs/names/n1', blob])),
      asTheToolCalls: await ran(async () => {
        const r = await P.runGit(['update-ref', 'refs/names/n2', blob], { gitDir: ctl, hooks: empty })
        if (r.code !== 0) throw new Error(`update-ref as the tool calls git: code ${r.code}: ${short(r.stderr)}`)
      }),
      written: mustGit(['--git-dir', ctl, 'for-each-ref', '--format=%(refname)', 'refs/names']).split(/\r?\n/).filter(Boolean),
    }
  } catch (e) {
    answer.controlThrown = short(e?.stack ?? e, 600)
  }
  fs.writeFileSync(path.join(base, 'answer.json'), JSON.stringify(answer))
}

/** One pass: the folders, the hooks, the settings file where one is asked for, the child, and what was left. */
function hooksPass(base, label, own) {
  fs.mkdirSync(base, { recursive: true })
  const marks = path.join(base, 'marks')
  for (const side of ['near', 'far']) fs.mkdirSync(path.join(marks, side), { recursive: true })
  const from = path.join(base, 'called-from')
  fs.mkdirSync(from)
  // the stand in for GitHub: a bare repository of this machine that knows the filter
  const origin = path.join(base, 'origin.git')
  mustGit(['init', '--quiet', '--bare', '--template=', origin])
  mustGit(['--git-dir', origin, 'config', 'uploadpack.allowFilter', 'true'])
  const blob = mustGit(['--git-dir', origin, 'hash-object', '-w', '--stdin'], { input: 'the page itself\n' })
  const tree = mustGit(['--git-dir', origin, 'mktree'], { input: `100644 blob ${blob}\tREADME.md\n` })
  const who = { ...process.env, GIT_AUTHOR_NAME: 'proof', GIT_AUTHOR_EMAIL: 'proof@example.invalid', GIT_COMMITTER_NAME: 'proof', GIT_COMMITTER_EMAIL: 'proof@example.invalid' }
  mustGit(['--git-dir', origin, 'update-ref', 'refs/heads/main', mustGit(['--git-dir', origin, 'commit-tree', tree, '-m', 'main'], { env: who })])
  // the stand in for the render checkout: three films, the record of their check, and the pin word
  const film = path.join(base, 'film')
  for (const d of ['tools', path.join('out', 'deliver'), path.join('out', 'work', 'handoff')]) fs.mkdirSync(path.join(film, d), { recursive: true })
  fs.writeFileSync(path.join(film, 'tools', 'handoff.mjs'), `// the stand in for tools/handoff.mjs: the word pin alone\nconst args = process.argv.slice(2)\nconst expect = args[args.indexOf('--expect') + 1]\nif (args[0] === 'pin' && expect === '${PIN}') {\n  console.log('PASS: the head is the pin ' + expect + ', engine engine-584-proof')\n  process.exit(0)\n}\nconsole.log('FAIL: the head is not the pin')\nprocess.exit(1)\n`)
  const films = [
    ['Snow Globe - With Prompt - 3840x2160.mp4', randomBytes(3 * PART + 500)],
    ['Snow Globe - Without Prompt - 3840x2160.mp4', randomBytes(300)],
    ['Exactly Three Parts.mp4', randomBytes(3 * PART)],
  ]
  const files = []
  for (const [name, bytes] of films) {
    fs.writeFileSync(path.join(film, 'out', 'deliver', name), bytes)
    files.push({ name, path: `out/deliver/${name}`, bytes: bytes.length, sha256: sha256(bytes) })
  }
  fs.writeFileSync(path.join(film, 'out', 'work', 'handoff', 'check.json'), JSON.stringify({ pin: PIN, engine: 'engine-584-proof', planSha256: 'a'.repeat(64), verdict: 'PASS', files }, null, 1))
  // a hook of every name where git would look for it if the tool said nothing
  lay(marks, path.join(base, 'for-a-git-folder'), 'git-folder')
  lay(marks, path.join(origin, 'hooks'), 'git-folder')
  const env = { ...process.env }
  let settings = null
  if (own) {
    const named = lay(marks, path.join(base, 'named-by-a-setting'), 'named')
    const quoted = (text) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
    settings = path.join(base, 'settings-of-the-proof.gitconfig')
    fs.writeFileSync(settings, `[core]\n\thooksPath = ${quoted(slash(named))}\n${EVENTS.map((e) => `[hook "mark-${e}"]\n\tevent = ${e}\n\tcommand = ${quoted(says(marks, e, 'defined'))}\n`).join('')}`)
    env.GIT_CONFIG_GLOBAL = settings
    // git reads the file as it was meant: the command of one hook comes back letter for letter
    const back = plainGit(['config', '--file', settings, '--get', 'hook.mark-pre-receive.command'])
    note(`${back.out === says(marks, 'pre-receive', 'defined') ? 'MEASURED' : 'PROBLEM'}: ${label}: the settings file of this proof names the folder "${slash(named)}" as core.hooksPath and defines a hook for each of the ${EVENTS.length} steps; git reads the command of one of them back ${back.out === says(marks, 'pre-receive', 'defined') ? 'letter for letter' : `NOT AS WRITTEN: "${short(back.out, 300)}" (code ${back.code} ${back.err})`}. It is named to the one child program by GIT_CONFIG_GLOBAL; no setting of the user or of the machine is changed`)
  }
  const t0 = Date.now()
  const r = spawnSync(process.execPath, [SELF, 'hooked', base, label], { cwd: from, env, stdio: ['ignore', 'inherit', 'pipe'], encoding: 'utf8', windowsHide: true, timeout: 900000 })
  let answer = null
  try {
    answer = JSON.parse(fs.readFileSync(path.join(base, 'answer.json'), 'utf8'))
  } catch {
    answer = null
  }
  if (r.status !== 0 || !answer) {
    problem(`${label}: the child program ended with code ${r.status}${r.error ? ` (${r.error.message})` : ''} and ${answer ? 'an' : 'NO'} answer: ${short(r.stderr, 900)}`)
    return
  }
  const s = answer.seen
  const whole = answer.sent === 'DONE' && answer.sums === 'DONE' && answer.joined?.length === films.length && answer.joined.every((j) => j.state === 'DONE') && !answer.thrown
  const sameBytes = whole && films.every(([name, bytes]) => fs.existsSync(path.join(base, 'joined', name)) && sha256(fs.readFileSync(path.join(base, 'joined', name))) === sha256(bytes))
  note(`${whole && sameBytes ? 'MEASURED' : 'PROBLEM'}: ${label}: a whole sending by the library in ${((Date.now() - t0) / 1000).toFixed(1)} s: send ${answer.sent}, sums ${answer.sums}, join ${answer.joined?.map((j) => j.state).join(', ')}${answer.thrown ? `; THROWN: ${answer.thrown}` : ''}; the ${films.length} films that were joined ${sameBytes ? 'have the bytes of the films that were sent' : 'DO NOT HAVE THE BYTES THAT WERE SENT'}`)
  note(`${s.notWhole === 0 && s.notThere === 0 && s.mostNames === 0 && s.withFolder > 0 ? 'MEASURED' : 'PROBLEM'}: ${label}: the library called git ${s.calls} times; ${s.withFolder} calls named a folder of hooks: ${s.notWhole} of them not by its whole path, ${s.notThere} when the folder was not there, and it held at most ${s.mostNames} names at any of them. ${s.withoutFolder.length} calls named no folder of hooks (${[...new Set(s.withoutFolder)].join('; ') || 'none'}). Hooks of this proof were laid into ${s.folders} git folders that the tool made; git was asked in the words ${s.asked.join(', ')}`)
  note(`${answer.near.length === 0 ? 'MEASURED' : 'PROBLEM'}: ${label}: after the whole sending, mark files written by hooks on the side of the tool: ${answer.near.length === 0 ? 'none' : `${answer.near.length} (${answer.near.join(', ')})`}. At the far end, a folder of this machine that stands for GitHub and is not the tool's: ${answer.far.length} (${answer.far.join(', ') || 'none'})`)
  if (answer.control) note(`${answer.control.asItIs.length > 0 && answer.control.asTheToolCalls.length === 0 && answer.control.written.length === 2 ? 'MEASURED' : 'PROBLEM'}: ${label}: the same hooks beside one step, a name that is written, in a git folder of this proof's own. By git as it is: ${answer.control.asItIs.length ? `hooks ran (${answer.control.asItIs.join(', ')})` : 'NO HOOK RAN, so this pass shows nothing'}. By git as the tool calls it: ${answer.control.asTheToolCalls.length ? `HOOKS RAN (${answer.control.asTheToolCalls.join(', ')})` : 'no hook ran'}. Both names were written: ${answer.control.written.length === 2 ? 'yes' : 'NO'}`)
  else problem(`${label}: the step with and without the words of the tool could not be made: ${answer.controlThrown}`)
}

function theHooks(base) {
  note('--- ONE, the hooks: what git itself says in a git folder of the tool, during a whole sending')
  hooksPass(path.join(base, 'as-it-is'), 'the machine as it is', false)
  hooksPass(path.join(base, 'own-settings'), 'under a settings file of this proof that names a folder of hooks and defines a hook for every step', true)
}

// ---------------------------------------------------------------------------------------------------------------
// TWO, the hour

async function theHour(P) {
  note('--- TWO, the hour at which a process began, read by the function of the tool (beganOf)')
  if (WIN) {
    const ps = path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    measured(`how it is read here: the tool starts the PowerShell of the system by its whole path, ${ps} (${fs.existsSync(ps) ? 'it is there' : 'IT IS NOT THERE'}), and asks it for (Get-Process -Id <number>).StartTime.ToFileTimeUtc(), the units of 100 ns since 1601`)
  } else measured(`how it is read here (${process.platform}): ${process.platform === 'linux' ? 'field 22 of /proc/<number>/stat, with the boot id of the machine' : 'ps -o lstart= -p <number>'}`)
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true })
  await wait(1500)
  const read = (pid) => {
    const t0 = process.hrtime.bigint()
    const value = P.beganOf(pid)
    return { value, ms: msSince(t0) }
  }
  for (const [who, pid] of [
    ['this process', process.pid],
    ['a child that lives', child.pid],
  ]) {
    const readings = []
    for (let i = 0; i < 10; i++) readings.push(read(pid))
    const values = new Set(readings.map((r) => r.value))
    if (values.size === 1 && readings[0].value) measured(`the hour of ${who} (process ${pid}): 10 readings, 10 times the same value ${readings[0].value}; the first reading took ${readings[0].ms.toFixed(1)} ms, the nine after it: ${stats(readings.slice(1).map((r) => r.ms))}`)
    else problem(`the hour of ${who} (process ${pid}): 10 readings gave ${values.size} values: ${[...values].join(' | ')}`)
  }
  const a = read(child.pid)
  await wait(3000)
  const b = read(child.pid)
  note(`${a.value && a.value === b.value ? 'MEASURED' : 'PROBLEM'}: two readings of the same living process (${child.pid}), 3 s apart: ${a.value} and ${b.value}: ${a.value && a.value === b.value ? 'the same value' : 'NOT THE SAME'}`)
  const later = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true })
  await wait(1500)
  const c = read(later.pid)
  note(`${a.value && c.value && a.value !== c.value ? 'MEASURED' : 'PROBLEM'}: a process begun later (${later.pid}) has another hour: ${c.value} beside ${a.value}`)
  const gonePid = later.pid
  later.kill('SIGKILL')
  await new Promise((r) => later.once('exit', r))
  await wait(500)
  const gone = read(gonePid)
  note(`${gone.value === null && !P.alive(gonePid) ? 'MEASURED' : 'PROBLEM'}: a process that is gone (${gonePid}): the tool's look says it is ${P.alive(gonePid) ? 'ALIVE' : 'not there'}; a reading of its hour gives ${gone.value ?? 'nothing'} in ${gone.ms.toFixed(1)} ms`)
  if (WIN) {
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const admin = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', `[Console]::Out.Write(([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))`], { encoding: 'utf8', windowsHide: true, timeout: 60000 })
    measured(`the user of this hosted machine is an administrator with its rights raised: ${short(admin.stdout) || `not readable (${short(admin.stderr, 200)})`}. A PC's user as a rule is not, and there the process of another user may be closed to the reading: that is not measured here`)
  }
  child.kill('SIGKILL')
}

// ---------------------------------------------------------------------------------------------------------------
// THREE, written through

function through(P, base) {
  note('--- THREE, a folder written through to the disk, as the marks of the tool want it')
  const dir = path.join(base, 'through')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'a-name'), 'x')
  const asked = (way) => {
    let fd
    try {
      fd = fs.openSync(dir, way)
    } catch (e) {
      return `the opening is refused (${e?.code})`
    }
    try {
      fs.fsyncSync(fd)
      return 'written through'
    } catch (e) {
      return `opened, and the writing through is refused (${e?.code})`
    } finally {
      fs.closeSync(fd)
    }
  }
  const [reading, writing] = [asked('r'), asked('r+')]
  const times = []
  let here = null
  for (let i = 0; i < 20; i++) {
    const t0 = process.hrtime.bigint()
    here = P.folderThrough(dir)
    times.push(msSince(t0))
  }
  const agree = here === (reading === 'written through' || writing === 'written through')
  note(`${agree ? 'MEASURED' : 'PROBLEM'}: a folder written through by node on this system (${process.platform}). Opened for reading: ${reading}. Opened for reading and writing: ${writing}. The tool's function answers ${here}: the folder of a mark is ${here ? 'written through here' : 'NOT written through here, and the call goes on without that step'}. 20 calls of the function: ${stats(times)}. The folder still holds ${fs.readdirSync(dir).join(', ')}`)
  // a file written through, as the marks are
  const file = []
  for (let i = 0; i < 10; i++) {
    const p = path.join(dir, `mark-${i}`)
    const t0 = process.hrtime.bigint()
    const fd = fs.openSync(p, 'wx')
    fs.writeSync(fd, 'a line of a mark\n')
    fs.fsyncSync(fd)
    fs.closeSync(fd)
    fs.renameSync(p, path.join(dir, 'the-mark'))
    file.push(msSince(t0))
  }
  measured(`a small file made, written through and given its name by one step, 10 times: ${stats(file)}`)
  if (WIN) {
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const root = path.parse(path.resolve(dir)).root
    const fmt = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', `[Console]::Out.Write(([System.IO.DriveInfo]::new('${root}')).DriveFormat)`], { encoding: 'utf8', windowsHide: true, timeout: 60000 })
    measured(`the disk of that folder (${root}) is formatted as ${short(fmt.stdout) || `not readable (${short(fmt.stderr, 200)})`}. What such a disk keeps when the power goes is not measured here: no power was cut`)
  }
}

// ---------------------------------------------------------------------------------------------------------------
// FOUR, the home folder of the user

/** All that lies in a folder, by its paths from that folder: a file with its bytes, a folder with a stroke. */
function treeOf(dir) {
  const all = []
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const r = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) {
        all.push(`${r}/`)
        walk(path.join(d, e.name), r)
      } else {
        let bytes = '?'
        try {
          bytes = fs.statSync(path.join(d, e.name)).size
        } catch {
          // it went meanwhile
        }
        all.push(`${r} (${bytes} bytes)`)
      }
    }
  }
  walk(dir, '')
  return all
}

function theHome(P, base) {
  note('--- FOUR, what the reading of the hour leaves in the home folder of the user')
  const homeEnv = (home) => {
    const env = {}
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined && !/^(HOME|USERPROFILE|HOMEDRIVE|HOMEPATH)$/i.test(k)) env[k] = v
    return Object.assign(env, { HOME: home, USERPROFILE: home })
  }
  // one program that reads the hour at which it began itself, by the tool's own function, so many times
  const reader = (times) => ['--input-type=module', '-e', [`import * as P from ${JSON.stringify(pathToFileURL(LIB).href)}`, `const seen = new Set()`, `for (let i = 0; i < ${times}; i++) seen.add(String(P.beganOf(process.pid)))`, `process.stdout.write([...seen].join(' | '))`].join('\n')]
  const read = (home, times) => {
    const t0 = process.hrtime.bigint()
    const r = spawnSync(process.execPath, reader(times), { encoding: 'utf8', env: homeEnv(home), windowsHide: true, timeout: 300000 })
    return { code: r.status, value: short(r.stdout, 200), ms: msSince(t0) }
  }
  const empty = (name) => {
    const dir = path.join(base, name)
    fs.mkdirSync(dir, { recursive: true })
    return dir
  }

  // 1. a home folder that was empty, one reading
  const one = empty('home-one-reading')
  const r1 = read(one, 1)
  const t1 = treeOf(one)
  note(`${r1.code === 0 && r1.value && r1.value !== 'null' ? 'MEASURED' : 'PROBLEM'}: a program whose home folder is an empty folder of this proof reads the hour at which it began once, by the tool's function: code ${r1.code}, the reading gave ${r1.value || 'nothing'}, ${r1.ms.toFixed(0)} ms for the program in all. The home folder then holds ${t1.length} names: ${t1.join(', ') || 'none'}`)
  // 2. ten more readings into the same folder: does it grow
  const r2 = read(one, 10)
  const t2 = treeOf(one)
  const came = t2.filter((n) => !t1.includes(n))
  note(`${r2.code === 0 && r2.value && !r2.value.includes('|') && r2.value !== 'null' ? 'MEASURED' : 'PROBLEM'}: ten more readings in a second program with the same home folder: code ${r2.code}, one value (${r2.value || 'nothing'}), ${r2.ms.toFixed(0)} ms in all. The home folder then holds ${t2.length} names; new or of another size: ${came.join(', ') || 'none'}`)
  const top = fs.readdirSync(one)
  note(`${top.every((n) => WIN && n === 'AppData') ? 'MEASURED' : 'PROBLEM'}: the names at the top of that home folder: ${top.join(', ') || 'none'}${WIN ? '' : ` (${process.platform}: nothing is started for the reading, and nothing may lie there)`}`)

  if (!WIN) return
  const ps = path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  // 3. PowerShell started with nothing to do, in another empty home folder: is it PowerShell's start as such
  const idle = empty('home-powershell-alone')
  const t0 = process.hrtime.bigint()
  const r3 = spawnSync(ps, ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', 'exit 0'], { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', env: homeEnv(idle), windowsHide: true, timeout: 120000 })
  const t3 = treeOf(idle)
  measured(`the same PowerShell started by this proof with nothing to do ("exit 0"), its home folder another empty folder: code ${r3.status} after ${msSince(t0).toFixed(0)} ms. That home folder then holds ${t3.length} names: ${t3.join(', ') || 'none'}`)

  // 4. the home folder of this machine's own user: PowerShell's folder there, before and after one reading
  const real = process.env.USERPROFILE
  const own = real ? path.join(real, 'AppData', 'Local', 'Microsoft', 'Windows', 'PowerShell') : null
  const look = () => {
    if (!own || !fs.existsSync(own)) return null
    return fs.readdirSync(own, { withFileTypes: true }).map((e) => {
      let st = null
      try {
        st = fs.statSync(path.join(own, e.name))
      } catch {
        // it went meanwhile
      }
      return `${e.name}${e.isDirectory() ? '/' : ''} (${st ? `${st.size} bytes, changed ${st.mtime.toISOString()}` : 'not readable'})`
    }).sort()
  }
  const before = look()
  const mine = P.beganOf(process.pid)
  const after = look()
  if (before === null && after === null) measured(`the home folder of this machine's own user holds no folder AppData\\Local\\Microsoft\\Windows\\PowerShell, before and after one reading (${mine})`)
  else {
    const b = before ?? []
    const a = after ?? []
    const changed = a.filter((n) => !b.includes(n))
    measured(`the home folder of this machine's own user ${before === null ? 'held no folder' : 'already held the folder'} AppData\\Local\\Microsoft\\Windows\\PowerShell before the reading${before === null ? '' : `, with ${b.length} names: ${b.join(', ') || 'none'}`}. After one reading by the tool's function (${mine}) it holds ${a.length} names; new or changed by that reading: ${changed.join(', ') || 'none'}`)
  }
}

// ---------------------------------------------------------------------------------------------------------------

if (process.argv[2] === 'hooked') {
  try {
    await hookedChild(process.argv[3], process.argv[4])
  } catch (e) {
    problem(`${process.argv[4]}: the child program: ${short(e?.stack ?? e, 900)}`)
  }
  process.exit(0)
}
const BASE = fs.mkdtempSync(path.join(TEMP, 'order644-'))
let P = null
try {
  P = await import(pathToFileURL(LIB).href)
} catch (e) {
  problem(`the library of the tool could not be loaded: ${short(e?.stack ?? e, 900)}`)
}
if (P) {
  const want = process.argv.slice(2)
  const all = want.length === 0
  for (const [name, step] of [
    ['machine', () => machine(P)],
    ['hooks', () => theHooks(BASE)],
    ['hour', () => theHour(P)],
    ['through', () => through(P, BASE)],
    ['home', () => theHome(P, BASE)],
  ]) {
    if (!all && !want.includes(name)) continue
    try {
      await step()
    } catch (e) {
      problem(`${name}: ${short(e?.stack ?? e, 900)}`)
    }
  }
}
try {
  fs.rmSync(BASE, { recursive: true, force: true })
} catch {
  // it stays in the machine's own place
}
process.exit(0)
