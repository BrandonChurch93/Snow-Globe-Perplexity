// A stand in for Claude Code on the render PC, for rehearsals of the channel. It does what the kickoff and the
// channel's page tell Claude Code to do, in the order of the page, with the lines of those two texts as they stand
// in the channel, brought to this machine by the page's own rule for the Mac (the folder for C:\render\snow-globe-4k,
// / for \, cd for Set-Location, npm for npm.cmd, cat for Get-Content, ps for the line after a restart). It follows
// no guide of a render commit and draws nothing.
//   node tools/relay/stand-in.mjs --root <new folder> --repo <address> --branch <channel branch> --tool <40 hex>
//     [--doctor "<switches added to the doctor's line>"] [--wait "<switches added to the waiting line>"]
//     [--programs leave-out] [--minutes 60]
// --programs leave-out leaves out the nine lines of the render's folder (the large fetch, npm ci and the build) and
// says so in the third entry.
// It ends with 0 when a Builder entry said THE JOB IS DONE, with 1 when a line of the texts failed, with 2 for a
// switch it does not know, with 4 when its minutes are over.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const TAKES = ['root', 'repo', 'branch', 'tool', 'doctor', 'wait', 'programs', 'minutes']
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
  if (got.programs !== undefined && got.programs !== 'leave-out') return { error: '--programs takes leave-out and nothing else' }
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
  return (here.match(/(?:[^\s"]+|"[^"]*")+/g) ?? []).map((w) => w.replace(/"/g, ''))
}

/** The calls of a line, parted at each ; that stands outside quotes. */
export function parts(line) {
  const out = []
  let now = ''
  let quote = ''
  for (const ch of line) {
    if (quote) {
      if (ch === quote) quote = ''
      now += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
      now += ch
    } else if (ch === ';') {
      if (now.trim()) out.push(now.trim())
      now = ''
    } else now += ch
  }
  if (now.trim()) out.push(now.trim())
  return out
}

/** A line of the page as calls on this machine, by the page's rule for the Mac; $env:NAME='value' holds for its calls. */
export function callsOf(line, root) {
  /** @type {Record<string, string>} */
  const env = {}
  /** @type {string | undefined} */
  let cwd
  /** @type {string[][]} */
  const calls = []
  for (const part of parts(line)) {
    const set = /^\$env:([A-Za-z_][A-Za-z0-9_]*)\s*=\s*'([^']*)'$/.exec(part)
    if (set) {
      env[set[1]] = set[2]
      continue
    }
    const w = words(part, root)
    if (w[0] === 'Set-Location' && w.length === 2) {
      cwd = w[1]
      continue
    }
    if (w[0] === 'npm.cmd') w[0] = 'npm'
    if (w[0] === 'Get-Content') w[0] = 'cat'
    calls.push(w)
  }
  return { env, cwd, calls }
}

/** The time of this machine with its seconds, as the page asks for the first line of an entry. */
export function clock(d = new Date()) {
  const h = d.getHours()
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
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
    const { env, cwd, calls } = callsOf(line, root)
    const from = Date.now()
    let out = ''
    let code = 0
    calls.forEach((call, i) => {
      const [file, ...args] = i === calls.length - 1 ? [...call, ...extra] : call
      const r = spawnSync(file === 'node' ? process.execPath : file, args, { encoding: 'utf8', windowsHide: true, timeout: 1500000, cwd, env: { ...process.env, ...env } })
      out += `${r.stdout ?? ''}${r.stderr ?? ''}`
      code = r.error ? 127 : r.status
      log(`$ ${cwd ? `(in ${cwd}) ` : ''}${[file, ...args].join(' ')}`)
    })
    const said = out.split(/\r?\n/).filter((l) => l.trim())
    const last = said.at(-1) ?? ''
    log(`  exit ${code}${last ? `, last line: ${last.slice(0, 300)}` : ''}`)
    return { code, out, last, said, seconds: Math.round((Date.now() - from) / 1000) }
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
  const pushed = (r) => /, pushed$/.test(r.last)
  const sayEntry = async (line) => {
    const first = run(line)
    if (pushed(first)) return first
    if (/^FAIL: Another line of the channel's tool is at work in this clone/.test(first.last)) await new Promise((r) => setTimeout(r, 60000))
    else if (!/NOT READ BACK: |NOT PUSHED: /.test(first.last)) return first
    log('the same line is run again from the same file, unchanged, before anything else is said')
    return run(line)
  }
  const gateOf = (r, what) => {
    if (pushed(r)) return
    log(`THE STAND IN ENDS: ${what} did not end with pushed, and the stand in has no owner to tell`)
    throw new Error(what)
  }

  try {
    log(`the stand in for the PC begins in ${root}`)
    // the kickoff's own lines; its first made the folder of the notes, its second is known before the channel is here
    const clone = `git clone -c core.autocrlf=false --branch ${got.branch} --single-branch ${got.repo} ${WINDOWS_ROOT}\\relay`
    must(run(clone), 'the clone of the channel')
    const kickoff = fs.readFileSync(path.join(root, 'relay', 'relay', 'KICKOFF.md'), 'utf8')
    const page = fs.readFileSync(path.join(root, 'relay', 'relay', 'README.md'), 'utf8')
    const first = linesUnder(kickoff, '-', 1)
    if (first[1] !== clone) log(`NOTE: the kickoff's own line for the channel reads otherwise: ${first[1]}`)
    if (!kickoff.includes(got.tool)) log(`NOTE: the kickoff in the channel does not name the commit ${got.tool}`)
    for (const l of first.slice(2)) must(run(l), 'a line of the kickoff')

    const alone = 'What you do on the kickoff alone'
    const named = 'When a Builder entry names a commit'
    const sayLine = linesUnder(page, 'To write an entry', 1)[0]
    const waitLine = linesUnder(page, 'To wait', 1)[0]
    const film = linesUnder(page, alone, 3)
    const send = linesUnder(page, alone, 4)
    const pairs = { 'RENDER PIN': linesUnder(page, named, 1), 'TOOL COMMIT': linesUnder(page, named, 2), 'SEND TOOLS': linesUnder(page, named, 3) }
    const folders = { 'RENDER PIN': 'film', 'TOOL COMMIT': 'tool', 'SEND TOOLS': 'send' }

    const nodeSays = run('node --version').last
    const gitSays = run('git --version').last.replace(/^git version /, '')
    write(`After BUILDER 0. ${clock()}, KICKOFF TAKEN. node ${nodeSays}, git ${gitSays}.`)
    gateOf(await sayEntry(sayLine), 'the line of the gate')

    const doctor = run(linesUnder(page, alone, 1)[0], extra(got.doctor))
    log(`the first doctor ended with ${doctor.code}; its report is the second entry either way`)
    gateOf(await sayEntry(linesUnder(page, alone, 2)[0]), 'the second entry')

    const third = []
    if (got.programs === 'leave-out') {
      third.push("The nine lines of the render's folder were left out by the stand in's own switch: no large fetch, no npm ci and no build ran here.")
    } else {
      const ran = film.slice(0, 3).map((l) => run(l))
      let fetch = run(film[3])
      if (fetch.code !== 0) fetch = run(film[3])
      ran.push(fetch)
      if (fetch.code !== 0) third.push('The large fetch failed twice, so the other lines of this step were left.')
      else {
        for (const l of film.slice(4)) ran.push(run(l))
        third.push(`The fetch of the commit took ${ran[3].seconds} s, the checkout ${ran[4].seconds} s, npm ci ${ran[5].seconds} s and the build ${ran[6].seconds} s.`)
        third.push('The last lines of npm ci:', ...ran[5].said.slice(-3), 'The last lines of the build:', ...ran[6].said.slice(-3))
        third.push(`The eighth line printed: ${ran[7].said.join(' ') || 'nothing'}`, `The ninth line printed: ${ran[8].said.join('; ') || 'nothing'}`)
      }
      ran.forEach((r, i) => {
        if (r.code !== 0) third.push(`Line ${i + 1} of the step ended with ${r.code}. Its last line: ${r.last || 'none'}`)
      })
    }
    for (const l of send) must(run(l), 'a line of the folder of the sending tools')
    write([`After BUILDER 0. ${clock()}, the programs of the render.`, ...third].join('\n'))
    gateOf(await sayEntry(sayLine), 'the third entry')

    const ps = spawnSync('ps', ['-ax', '-o', 'pid=,command='], { encoding: 'utf8' })
    const alive = String(ps.stdout ?? '').split('\n').filter((l) => l.includes(root))
    log(`the line after a restart, by the rule for the Mac, ended with ${ps.error ? 127 : ps.status} and shows ${alive.length} lines that name the folder`)
    const reading = run(linesUnder(page, 'If the tool itself fails', 1)[0])
    log(`the reading line without the tool ended with ${reading.code}`)
    log('THE WORD TO THE OWNER, which a stand in says to its log: the steps of the kickoff have run, the three entries are pushed and read back, and he may leave')

    const take = (kind, sha) => {
      const folder = folders[kind]
      const before = kind === 'RENDER PIN' && !fs.existsSync(path.join(root, 'film', '.git')) ? film.slice(0, 3) : []
      const [fetchLine, checkoutLine] = pairs[kind].map((l) => l.split('<the 40 characters>').join(sha))
      for (const l of before) run(l)
      let fetch = run(fetchLine)
      if (fetch.code !== 0) fetch = run(fetchLine)
      if (fetch.code !== 0) return `${kind} ${sha}: the fetch failed twice. Its last line: ${fetch.last || 'none'}`
      const checkout = run(checkoutLine)
      const head = spawnSync('git', ['-C', path.join(root, folder), 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim()
      if (checkout.code !== 0 || head !== sha) return `${kind} ${sha}: FAIL, ${folder}/ stands at ${head || 'nothing'}. The last line of the checkout: ${checkout.last || 'none'}`
      const guide = kind === 'RENDER PIN' ? (fs.existsSync(path.join(root, 'film', 'RENDER-ON-YOUR-PC.md')) ? ' Its guide is there; a stand in follows no guide and draws nothing.' : ' It has no guide at its root.') : ''
      return `${kind} ${sha}: ${folder}/ stands at that commit (git rev-parse HEAD says ${head}).${guide}`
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
          write([`After BUILDER ${after}. ${clock()}, STOP read in BUILDER ${stops.join(' and ')}, whose number does not follow: nothing of the render runs here, and nothing is started.`, `Waiting again with --after ${after}.`].join('\n'))
          if (!pushed(await sayEntry(sayLine))) log('the entry was not pushed; the stand in goes on, as the page says')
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
          else if (c.kind === 'GO') report.push(`BUILDER ${n}: GO ${c.step} read. A stand in runs no step of a render.`)
          else if (c.kind === 'THE JOB IS DONE') done = true
        }
      }
      after = read.to
      fs.writeFileSync(path.join(notes, 'builder-n.txt'), `${after}\n`)
      if (done) report.push('THE JOB IS DONE read in a Builder entry. The stand in ends here.')
      else report.push(`Waiting again with --after ${after}.`)
      write([`After BUILDER ${after}. ${clock()}, BUILDER ${read.from === read.to ? read.to : `${read.from} to ${read.to}`} acted on.`, ...report].join('\n'))
      if (!pushed(await sayEntry(sayLine))) log('the entry was not pushed; the stand in goes on, as the page says')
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
