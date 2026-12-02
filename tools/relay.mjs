#!/usr/bin/env node
// The channel's command: node tools/relay.mjs <word> --switch value ...
// Held to tools/relay/SPEC.md. Every word ends with one last line that begins with its state. A word or a switch it
// does not know ends with exit code 2 and one line, and nothing is read or written. Every line goes to stdout, in ASCII.
import fs from 'node:fs'
import path from 'node:path'
import * as R from './lib/relay.mjs'

const SAY = { needs: ['clone', 'text'], may: ['files'], flags: [] }
const READ = { needs: ['clone', 'after'], may: [], flags: [] }
const WORDS = {
  init: { needs: ['tool', 'repo', 'branch', 'render-branch', 'parts-branch', 'dir'], may: [], flags: ['push'], takes: 'init --tool <40 hex> --repo <address> --branch <channel branch> --render-branch <name> --parts-branch <name> --dir <new folder> [--push]' },
  'builder-say': { ...SAY, takes: 'builder-say --clone <channel clone> --text <file> [--files <path,path>]' },
  'pc-read': { ...READ, takes: 'pc-read --clone <channel clone> --after <N>' },
  'pc-say': { ...SAY, takes: 'pc-say --clone <channel clone> --text <file> [--files <path,path>]' },
  wait: { needs: ['clone', 'after'], may: ['seconds', 'every', 'alive-minutes'], flags: [], takes: 'wait --clone <channel clone> --after <N> [--seconds 540] [--every 60] [--alive-minutes 30]' },
  'builder-read': { ...READ, takes: 'builder-read --clone <channel clone> --after <N>' },
}
const WHOLE = /^(0|[1-9][0-9]*)$/
const DECIMAL = /^[0-9]+(\.[0-9]+)?$/

const print = (line) => process.stdout.write(`${line}\n`)

/** The word and its switches, or the one line that names what the command takes. */
function parse(argv) {
  const [word, ...rest] = argv
  const usage = (why, takes) => ({ usage: R.oneLine(`USAGE: ${why}. It takes: node tools/relay.mjs ${takes}`) })
  if (word === undefined || !Object.hasOwn(WORDS, word)) {
    const why = word === undefined ? 'no word is given' : `the word ${word} is not known`
    return usage(why, `<${Object.keys(WORDS).join('|')}> --switch value ...`)
  }
  const spec = WORDS[word]
  const values = {}
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    const name = arg.startsWith('--') ? arg.slice(2) : null
    const flag = name !== null && spec.flags.includes(name)
    if (name === null || !(flag || spec.needs.includes(name) || spec.may.includes(name))) return usage(`${arg} is no switch of ${word}`, spec.takes)
    if (Object.hasOwn(values, name)) return usage(`--${name} stands twice`, spec.takes)
    if (flag) values[name] = true
    else {
      const value = rest[++i]
      if (value === undefined || value === '' || value.startsWith('--')) return usage(`--${name} has no value`, spec.takes)
      values[name] = value
    }
  }
  const missing = spec.needs.find((name) => !Object.hasOwn(values, name))
  if (missing) return usage(`--${missing} is missing`, spec.takes)
  if (Object.hasOwn(values, 'after') && !WHOLE.test(values.after)) return usage(`--after ${values.after} is no whole number from 0`, spec.takes)
  for (const name of ['seconds', 'every', 'alive-minutes']) {
    if (Object.hasOwn(values, name) && !DECIMAL.test(values[name])) return usage(`--${name} ${values[name]} is no number`, spec.takes)
  }
  if (Object.hasOwn(values, 'every') && !(Number(values.every) > 0)) return usage('--every must be more than 0', spec.takes)
  return { word, values }
}

/** The text of an entry from its file: UTF-8, with or without a mark at its start, or UTF-16 with its mark. */
function readText(file) {
  const bytes = fs.readFileSync(file)
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return bytes.subarray(2).toString('utf16le')
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return bytes.subarray(3).toString('utf8')
  return bytes.toString('utf8')
}

function init(v) {
  const made = R.makeChannel({ repoDir: process.cwd(), tool: v.tool, repo: v.repo, branch: v.branch, renderBranch: v['render-branch'], partsBranch: v['parts-branch'], dir: path.resolve(v.dir), push: v.push === true })
  if (!made.ok) return [`FAIL: ${made.error}`, 1]
  return [`MADE: ${made.branch} at ${made.sha} in ${v.dir}, ${made.pushed ? 'pushed' : 'not pushed'}`, 0]
}

function sayWord(who, v) {
  let text
  try {
    text = readText(v.text)
  } catch {
    return [`FAIL: The text file ${v.text} cannot be read.`, 1]
  }
  const files = v.files ? v.files.split(',').filter(Boolean) : []
  const said = R.say({ clone: path.resolve(v.clone), who, text, files })
  if (!said.n) return [`FAIL: ${said.error}`, 1]
  const word = R.SIDES[who].word
  if (said.pushed) return [`SAID: ${word} ${said.n} in ${said.head}, pushed`, 0]
  return [`SAID: ${word} ${said.n} in ${said.head}, NOT PUSHED: ${said.error}`, 1]
}

function readWord(who, v) {
  const clone = path.resolve(v.clone)
  const after = Number(v.after)
  const got = R.readAfter({ clone, who, after })
  if (!got.pulled) return [`FAIL: ${got.error}`, 1]
  const text = fs.readFileSync(R.logPath(clone, who), 'utf8')
  for (const entry of got.entries) {
    print(R.entryText(text, entry))
    for (const control of entry.controls) print(`CONTROL: ${R.controlLine(control)}`)
    print('')
  }
  for (const line of R.notActed(got, who)) print(line)
  const word = R.SIDES[who].word
  if (!got.entries.length) return [`READ: no ${word} entry after ${after}`, 0]
  return [`READ: ${word} ${got.entries[0].n} to ${got.entries.at(-1).n}`, 0]
}

async function waitWord(v) {
  let awake = null
  const begin = async () => {
    try {
      awake = await R.keepAwake()
      print(`AWAKE: ${R.oneLine(awake.how)}`)
    } catch (e) {
      print(`AWAKE: ${R.oneLine(`the machine could not be kept awake (${e.message})`)}`)
    }
  }
  const number = (name, standard) => (Object.hasOwn(v, name) ? Number(v[name]) : standard)
  try {
    const ended = await R.waitForBuilder({ clone: path.resolve(v.clone), after: Number(v.after), seconds: number('seconds', 540), every: number('every', 60), aliveMinutes: number('alive-minutes', 30), print, begin })
    return [null, ended.code]
  } finally {
    try {
      awake?.stop()
    } catch {
      // the helper ends by itself when this process is gone
    }
  }
}

async function main(argv) {
  const parsed = parse(argv)
  if (parsed.usage) return [parsed.usage, 2]
  const { word, values } = parsed
  if (word === 'init') return init(values)
  if (word === 'builder-say') return sayWord('builder', values)
  if (word === 'pc-say') return sayWord('pc', values)
  if (word === 'pc-read') return readWord('pc', values)
  if (word === 'builder-read') return readWord('builder', values)
  return waitWord(values)
}

main(process.argv.slice(2))
  .catch((e) => [`FAIL: ${e?.message ?? e}`, 1])
  .then(([last, code]) => {
    if (last !== null) print(/^(FAIL|SAID): /.test(last) ? R.oneLine(last) : last)
    process.exitCode = code
    // Nothing may keep the word from ending once its last line is out: a helper that is slow to go is left behind.
    setTimeout(() => process.exit(code), 5000).unref()
  })
