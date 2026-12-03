#!/usr/bin/env node
// node tools/relay.mjs <word> --switch value ...
// The channel's tool, both sides of it. Every word, switch, line and exit code: tools/relay/SPEC.md.
import fs from 'node:fs'
import path from 'node:path'
import { channelProblem, controlLine, controlsOf, keepAwake, lastEntry, makeChannel, readAfter, say, waitForBuilder } from './lib/relay.mjs'

const SAY = { needs: ['clone', 'text'], may: ['files'], line: '--clone <channel clone> --text <file> [--files <path,path>]' }
const READ = { needs: ['clone', 'after'], may: [], line: '--clone <channel clone> --after <N>' }
const WORDS = {
  init: { needs: ['tool', 'repo', 'branch', 'render-branch', 'parts-branch', 'dir'], may: [], flags: ['push'], line: '--tool <40 hex> --repo <address> --branch <channel branch> --render-branch <name> --parts-branch <name> --dir <new folder> [--push]' },
  'builder-say': SAY,
  'pc-read': READ,
  'pc-say': SAY,
  wait: { needs: ['clone', 'after'], may: ['seconds', 'every', 'alive-minutes'], line: '--clone <channel clone> --after <N> [--seconds 540] [--every 60] [--alive-minutes 30]' },
  'builder-read': READ,
}
const NUMBERS = { after: /^\d+$/, seconds: /^\d+(\.\d+)?$/, every: /^\d+(\.\d+)?$/, 'alive-minutes': /^\d+(\.\d+)?$/ }

function parse(argv) {
  const word = argv[0]
  if (!word || !Object.hasOwn(WORDS, word)) return { error: `relay.mjs takes one of the words ${Object.keys(WORDS).join(', ')}, then its switches; it does not know ${word ?? 'a line without a word'}` }
  const { needs, may, flags = [], line } = WORDS[word]
  const wrong = (what) => ({ error: `relay.mjs ${word} takes ${line}; ${what}` })
  const got = {}
  for (let i = 1; i < argv.length; i++) {
    const name = argv[i].startsWith('--') ? argv[i].slice(2) : ''
    if (!name || ![...needs, ...may, ...flags].includes(name)) return wrong(`it does not know ${argv[i]}`)
    if (Object.hasOwn(got, name)) return wrong(`--${name} stands twice`)
    if (flags.includes(name)) {
      got[name] = true
      continue
    }
    const value = argv[i + 1]
    if (value === undefined || value.startsWith('--')) return wrong(`--${name} has no value`)
    if (NUMBERS[name] && !NUMBERS[name].test(value)) return wrong(`--${name} is a number${name === 'after' ? ' without a point' : ''}, and ${value} is none`)
    got[name] = NUMBERS[name] ? Number(value) : value
    i += 1
  }
  for (const need of needs) if (!Object.hasOwn(got, need)) return wrong(`--${need} is missing`)
  if (got.every === 0) return wrong('--every is above 0')
  return { word, got }
}

function textOf(file) {
  const b = fs.readFileSync(file)
  if (b[0] === 0xff && b[1] === 0xfe) return b.subarray(2).toString('utf16le')
  if (b[0] === 0xfe && b[1] === 0xff) return Buffer.from(b.subarray(2, 2 + 2 * Math.floor((b.length - 2) / 2))).swap16().toString('utf16le')
  return b.toString('utf8')
}

async function run(argv, print) {
  const parsed = parse(argv)
  if (parsed.error) {
    print(parsed.error)
    return 2
  }
  const { word, got } = parsed
  if (word === 'init') {
    const made = makeChannel({ repoDir: process.cwd(), tool: got.tool, repo: got.repo, branch: got.branch, renderBranch: got['render-branch'], partsBranch: got['parts-branch'], dir: path.resolve(got.dir), push: got.push === true })
    print(made.ok ? `MADE: ${made.branch} at ${made.head} in ${made.dir}, ${made.pushed ? 'pushed' : 'not pushed'}` : `FAIL: ${made.error}`)
    return made.ok ? 0 : 1
  }
  const clone = path.resolve(got.clone)
  if (word === 'builder-say' || word === 'pc-say') {
    const who = word === 'pc-say' ? 'pc' : 'builder'
    let text
    try {
      text = textOf(got.text)
    } catch {
      print(`FAIL: The text ${got.text} is not there or cannot be read.`)
      return 1
    }
    const files = got.files ? got.files.split(',').map((f) => f.trim()).filter(Boolean) : []
    const said = say({ clone, who, text, files })
    if (!said.n) {
      print(`FAIL: ${said.error}`)
      return 1
    }
    for (const f of said.files) print(`FILE: ${f}`)
    if (who === 'builder') for (const c of controlsOf(text)) print(`CONTROL: ${controlLine(c)}`)
    if (said.same) print(`SAME: this text is ${who === 'pc' ? 'PC' : 'BUILDER'} ${said.n} already, and nothing was added a second time`)
    const state = !said.pushed ? `NOT PUSHED: ${said.error || 'the push did not go through'}` : said.readBack ? 'pushed' : `NOT READ BACK: ${said.error}`
    print(`SAID: ${who === 'pc' ? 'PC' : 'BUILDER'} ${said.n} in ${said.head}, ${state}`)
    return said.pushed && said.readBack ? 0 : 1
  }
  if (word === 'pc-read' || word === 'builder-read') {
    const kind = word === 'pc-read' ? 'PC' : 'BUILDER'
    const read = readAfter({ clone, who: word === 'pc-read' ? 'pc' : 'builder', after: got.after })
    if (!read.pulled) {
      print(`FAIL: ${read.error}`)
      return 1
    }
    for (const e of read.entries) {
      for (const l of e.lines) print(l)
      for (const c of e.controls) print(`CONTROL: ${controlLine(c)}`)
      print('')
    }
    if (read.open) print(`NOT WHOLE: ${kind} ${read.open.n} at line ${read.open.line}`)
    for (const f of read.faults) print(`OUT OF ORDER: ${f.why}`)
    if (read.unsent) print(`PUSH: ${read.unsent}`)
    if (word === 'pc-read') {
      const last = lastEntry(clone, 'pc')
      const ago = last.minutes === null ? 'at a time git does not name' : `${last.minutes} ${last.minutes === 1 ? 'minute' : 'minutes'} ago`
      print(last.n ? `AGE: PC ${last.n}, the last entry of the PC, was committed ${ago}` : 'AGE: the PC has written no entry yet')
    }
    print(read.entries.length ? `READ: ${kind} ${read.entries[0].n} to ${read.entries[read.entries.length - 1].n}` : `READ: no ${kind} entry after ${got.after}`)
    return 0
  }
  const problem = channelProblem(clone)
  if (problem) {
    print(`FAIL: ${problem}`)
    return 1
  }
  const awake = await keepAwake(process.pid)
  print(`AWAKE: ${awake.how}`)
  try {
    const waited = await waitForBuilder({ clone, after: got.after, seconds: got.seconds ?? 540, every: got.every ?? 60, aliveMinutes: got['alive-minutes'] ?? 30 })
    for (const l of waited.lines) print(l)
    return waited.code
  } finally {
    awake.stop()
  }
}

const print = (line) => process.stdout.write(`${line}\n`)
try {
  process.exitCode = await run(process.argv.slice(2), print)
} catch (e) {
  print(`FAIL: ${String(e?.message ?? e).split(/\r?\n/)[0]}`)
  process.exitCode = 1
}
