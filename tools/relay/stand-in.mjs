// A stand in for Claude Code on the render PC, for rehearsals of the channel. It does what the kickoff and the
// channel's page tell Claude Code to do, with the lines of those two texts as they stand in the channel, brought to
// this machine by the page's own rule for the Mac (the folder for C:\render\snow-globe-4k, / for \).
//   node tools/relay/stand-in.mjs --root <new folder> --repo <address> --branch <channel branch> --tool <40 hex>
//     [--doctor "<switches added to the doctor's line>"] [--wait "<switches added to the waiting line>"] [--minutes 60]
// It ends with 0 when a Builder entry said THE JOB IS DONE, with 1 when a line of the texts failed, with 2 for a
// switch it does not know, with 4 when its minutes are over.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const TAKES = ['root', 'repo', 'branch', 'tool', 'doctor', 'wait', 'minutes']
const WINDOWS_ROOT = 'C:\\render\\snow-globe-4k'
const HEX = /^[0-9a-f]{40}$/

export function parseArgs(argv) {
  /** @type {Record<string, string>} */
  const got = {}
  for (let i = 0; i < argv.length; i += 2) {
    const name = String(argv[i]).replace(/^--/, '')
    if (!String(argv[i]).startsWith('--') || !TAKES.includes(name) || argv[i + 1] === undefined) return { error: `the stand in takes --${TAKES.join(', --')}, each with a value; it does not know ${argv[i]}` }
    got[name] = String(argv[i + 1])
  }
  for (const need of ['root', 'repo', 'branch', 'tool']) if (!got[need]) return { error: `the stand in needs --${need}` }
  if (!HEX.test(got.tool)) return { error: '--tool is a commit by its 40 characters' }
  if (/\s/.test(path.resolve(got.root))) return { error: '--root is a folder with no space in its path, as the folder of the two texts has none' }
  return { got }
}

/** Every fenced block of a text with the heading it stands under. */
export function blocksOf(md) {
  /** @type {{ heading: string, lang: string, lines: string[] }[]} */
  const blocks = []
  let heading = ''
  /** @type {{ heading: string, lang: string, lines: string[] } | null} */
  let open = null
  for (const raw of String(md).split(/\r?\n/)) {
    const line = raw.replace(/\s+$/, '')
    if (open) {
      if (/^```\s*$/.test(line)) {
        blocks.push(open)
        open = null
      } else if (line.trim()) open.lines.push(line)
      continue
    }
    const fence = /^```([A-Za-z0-9-]*)$/.exec(line)
    if (fence) open = { heading, lang: fence[1], lines: [] }
    else if (/^#{1,6} /.test(line)) heading = line.replace(/^#+ /, '')
  }
  return blocks
}

export function linesUnder(md, heading, n = 1) {
  const under = blocksOf(md).filter((b) => b.lang === 'powershell' && (heading === '-' || b.heading === heading))
  if (!under[n - 1]) throw new Error(`the text has no block ${n} under "${heading}"`)
  return under[n - 1].lines
}

/** A line of the texts on this machine: the folder for the Windows folder, / for \, split into its words. */
export function words(line, root) {
  const here = line.split(WINDOWS_ROOT).join(root).replace(/\\/g, '/')
  return here.match(/"[^"]*"|\S+/g).map((w) => w.replace(/^"|"$/g, ''))
}

/** What the last line of the waiting word and the entries above it say. */
export function readWait(out) {
  const lines = String(out).split(/\r?\n/).map((l) => l.replace(/\s+$/, ''))
  const last = lines.filter((l) => l.trim()).at(-1) ?? ''
  const fresh = /^NEW: BUILDER (\d+) to (\d+)$/.exec(last)
  /** @type {{ n: number, body: string[] }[]} */
  const entries = []
  let open = null
  for (const l of lines) {
    const head = /^## BUILDER ([1-9][0-9]*)(,.*)?$/.exec(l)
    const end = /^END OF ENTRY ([1-9][0-9]*)$/.exec(l)
    if (head) open = { n: Number(head[1]), body: [] }
    else if (end && open && Number(end[1]) === open.n) {
      entries.push(open)
      open = null
    } else if (open) open.body.push(l)
  }
  const stops = lines.map((l) => /^STOP: in BUILDER (\d+)$/.exec(l)).filter(Boolean).map((m) => Number(m[1]))
  return { last, waiting: /^WAITING: /.test(last), from: fresh ? Number(fresh[1]) : 0, to: fresh ? Number(fresh[2]) : 0, entries, stops }
}

/** The lines of a body that the tools read, as the page lists them. */
export function controlsIn(body) {
  const out = []
  for (const raw of body) {
    const l = raw.trim()
    const commit = /^(TOOL COMMIT|RENDER PIN|SEND TOOLS) ([0-9a-f]{40})$/.exec(l)
    if (commit) out.push({ kind: commit[1], sha: commit[2] })
    else if (l === 'STOP' || l === 'THE JOB IS DONE') out.push({ kind: l })
    else if (/^GO [a-z][a-z0-9-]*$/.test(l)) out.push({ kind: 'GO', step: l.slice(3) })
  }
  return out
}

export async function standIn(argv, { say = console.log } = {}) {
  const parsed = parseArgs(argv)
  if (parsed.error) {
    say(parsed.error)
    return 2
  }
  const { got } = parsed
  const root = path.resolve(got.root)
  const notes = path.join(root, 'notes')
  const until = Date.now() + Number(got.minutes ?? 60) * 60000
  fs.mkdirSync(notes, { recursive: true })
  const log = (text) => {
    const line = `${new Date().toISOString().slice(11, 19)} UTC  ${text}`
    say(line)
    fs.appendFileSync(path.join(notes, 'stand-in.log'), line + '\n')
  }
  const run = (line, extra = []) => {
    const [file, ...args] = [...words(line, root), ...extra]
    const r = spawnSync(file === 'node' ? process.execPath : file, args, { encoding: 'utf8', windowsHide: true, timeout: 1500000 })
    const out = `${r.stdout ?? ''}${r.stderr ?? ''}`
    const last = out.split(/\r?\n/).filter((l) => l.trim()).at(-1) ?? ''
    const code = r.error ? 127 : r.status
    log(`$ ${[file, ...args].join(' ')}`)
    log(`  exit ${code}${last ? `, last line: ${last.slice(0, 300)}` : ''}`)
    return { code, out, last }
  }
  const must = (r, what) => {
    if (r.code === 0) return
    log(`THE STAND IN ENDS: ${what} did not end with 0`)
    throw new Error(what)
  }
  const extra = (text) => (text ? text.match(/\S+/g) ?? [] : [])
  let count = 0
  const write = (text) => {
    count += 1
    fs.writeFileSync(path.join(notes, 'entry.txt'), text.trimEnd() + '\n')
    fs.writeFileSync(path.join(notes, `entry-${String(count).padStart(3, '0')}.txt`), text.trimEnd() + '\n')
  }

  try {
    log(`the stand in for the PC begins in ${root}`)
    // the first two lines of the kickoff, before the channel is on this machine
    const clone = `git clone -c core.autocrlf=false --branch ${got.branch} --single-branch ${got.repo} ${WINDOWS_ROOT}\\relay`
    must(run(clone), 'the clone of the channel')
    const kickoff = fs.readFileSync(path.join(root, 'relay', 'relay', 'KICKOFF.md'), 'utf8')
    const page = fs.readFileSync(path.join(root, 'relay', 'relay', 'README.md'), 'utf8')
    const first = linesUnder(kickoff, '-', 1)
    if (first[1] !== clone) log(`NOTE: the kickoff's own line for the channel reads otherwise: ${first[1]}`)
    if (!kickoff.includes(got.tool)) log(`NOTE: the kickoff in the channel does not name the commit ${got.tool}`)
    for (const l of first.slice(2)) must(run(l), 'a line of the kickoff')

    // what the page says under "What you do on the kickoff alone"
    const alone = 'What you do on the kickoff alone'
    const doctor = run(linesUnder(page, alone, 1)[0], extra(got.doctor))
    log(`the first doctor ended with ${doctor.code}; its report is the first entry either way`)
    must(run(linesUnder(page, alone, 2)[0]), 'the first entry')

    const sayLine = linesUnder(page, 'To write an entry', 1)[0]
    const waitLine = linesUnder(page, 'To wait', 1)[0]
    const commitLines = linesUnder(page, 'When a Builder entry names a commit', 1)
    const folders = { 'TOOL COMMIT': 'tool', 'RENDER PIN': 'film', 'SEND TOOLS': 'send' }
    const take = (kind, sha) => {
      const folder = folders[kind]
      const there = fs.existsSync(path.join(root, folder, '.git'))
      const lines = (there ? commitLines.slice(3) : commitLines).map((l) => l.split(`${WINDOWS_ROOT}\\film`).join(`${WINDOWS_ROOT}\\${folder}`).split('<the 40 characters>').join(sha))
      for (const l of lines) if (run(l).code !== 0) return `${kind} ${sha}: a line failed, its last lines are in notes/stand-in.log`
      const head = spawnSync('git', ['-C', path.join(root, folder), 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      return head === sha ? `${kind} ${sha}: ${folder}/ stands at that commit (git rev-parse HEAD says ${head}).` : `${kind} ${sha}: FAIL, ${folder}/ stands at ${head || 'nothing'}.`
    }

    let after = 0
    const stopped = new Set()
    for (;;) {
      if (Date.now() > until) {
        log('THE STAND IN ENDS: its minutes are over and no Builder entry said THE JOB IS DONE')
        return 4
      }
      const waited = run(waitLine.replace(/--after N$/, `--after ${after}`), extra(got.wait))
      const read = readWait(waited.out)
      const stops = read.stops.filter((n) => !stopped.has(n))
      for (const n of stops) stopped.add(n)
      if (waited.code === 3 && read.waiting) {
        if (stops.length) {
          write([...stops.map((n) => `STOP read in BUILDER ${n}, an entry whose number does not follow: nothing of the render runs here, and nothing is started.`), `Waiting again with --after ${after}.`].join('\n'))
          if (run(sayLine).code !== 0) log('the entry was not pushed; the stand in goes on, as the page says')
        }
        continue
      }
      if (waited.code !== 0 || !read.to) {
        log(`the waiting line ended with ${waited.code} and no NEW line; it is run again in 20 seconds`)
        await new Promise((r) => setTimeout(r, 20000))
        continue
      }
      const report = []
      let done = false
      for (const n of stops) report.push(`STOP read in BUILDER ${n}: nothing of the render runs here, and nothing is started.`)
      for (let n = read.from; n <= read.to; n++) {
        const entry = read.entries.find((e) => e.n === n)
        if (!entry) {
          report.push(`BUILDER ${n} was named by the waiting line and not printed above it.`)
          continue
        }
        const controls = controlsIn(entry.body)
        if (!controls.length) report.push(`BUILDER ${n} read. It names no commit and no step.`)
        for (const c of controls) {
          if (c.sha) report.push(`BUILDER ${n}: ${take(c.kind, c.sha)}`)
          else if (c.kind === 'GO') report.push(`BUILDER ${n}: GO ${c.step} read.`)
          else if (c.kind === 'THE JOB IS DONE') done = true
        }
      }
      after = read.to
      if (done) report.push(`THE JOB IS DONE read in a Builder entry. The stand in ends here.`)
      else report.push(`Waiting again with --after ${after}.`)
      write(report.join('\n'))
      const said = run(sayLine)
      if (said.code !== 0) log('the entry was not pushed; the stand in goes on, as the page says')
      if (done) {
        log('THE STAND IN ENDS: a Builder entry said THE JOB IS DONE')
        return 0
      }
    }
  } catch (e) {
    log(`THE STAND IN ENDS with an error: ${e.message}`)
    return 1
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await standIn(process.argv.slice(2))
}
