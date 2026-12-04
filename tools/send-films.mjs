#!/usr/bin/env node
// The launcher of the sending, as a line: it calls the sender of the film's parts and goes by the field way in the
// last line of JSON of each call. What it does and why stands at the head of lib/send-films.mjs; what the one who
// runs it does stands in the page SEND-THE-FILMS.md at the root.
// Node's built ins only and no import from the repository, so that the two files run from the folder send.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as L from './lib/send-films.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const B = L.BOUNDS
const USAGE = `${L.NAME} ${L.VERSION}: the launcher of the sending.

  node tools/send-films.mjs run --sender-sha256 <64 characters> [--round <n>] -- <the line of the sender>
        Calls node tools/film-parts.mjs with the line that follows the two dashes (its word first: send, join or
        sums) and goes by the field way in the last line of JSON of each call:
          done         ends well.
          again        the same line again at once.
          wait         the same line again after ${B.pauseSeconds} s.
          new-clone    a new folder beside the old one, made by one step that fails where the name stands; the
          new-out      sender gets a name inside it for --clone, --out or --scratch. The old place stays as it
          new-scratch  is. At most ${B.places} of a kind, and only where ${B.roomMiB} MiB are free on that disk.
          stop         nothing more is called. So with a value that is not in this list.
        No whole last line of JSON, a hard end, or a call that the launcher ends after ${B.callSeconds} s with its
        whole tree: the same line again, at most ${B.silentRunning} times running without a line of JSON and at most ${B.lateRunning} times
        running at the time limit.
        Every call of the sender gets GIT_OPTIONAL_LOCKS=0 from the launcher, so that no git status below it
        writes the index of a checkout anew.
        After every call it looks until no process that the call started lives.
        It runs only the sender whose digest --sender-sha256 names, and looks before every call.

        ONE CALL IS SHORT. It ends with one of three words in its last line, and its exit code says the same:
          GOES ON  (exit code ${L.EXIT.GOES_ON})  run the same line again now. Nothing else is to do.
          SENT     (exit code ${L.EXIT.DONE})  the work of the line is whole (DONE for join and sums).
          STOPPED  (exit code ${L.EXIT.STOPPED})  nothing more is called by itself.
        The two lines above the last one are the exit code of the sender and its last line of JSON, byte for byte.
        The same stands in the record: last-exit.txt, last-line.json, state.txt, and end.txt once an end stands.
        An end that stands is printed again when the line is run again, and nothing is called.

        --round <n>      a record of its own for a changed line or another sender. 1 where it is not named.
        --record <dir>   where the records lie. Where it is not named: out/work/send-films beside the folder tools.
        --tools <dir>    the folder that holds film-parts.mjs. Where it is not named: the folder of this file.
        The bounds, each with the number that holds where the switch is not named:
        --call-seconds ${B.callSeconds}  --pause-seconds ${B.pauseSeconds}  --start-by-seconds ${B.startBySeconds}  --tree-seconds ${B.treeSeconds}  --room-mib ${B.roomMiB}
        --hours ${B.hours}  --most-again ${B.again}  --most-wait ${B.wait}  --most-places ${B.places}  --most-silent ${B.silentRunning}  --most-late ${B.lateRunning}

  node tools/send-films.mjs digest [--tools <dir>]
        Prints the 64 characters that name the sender in that folder: the SHA-256 of the two lines that
        sha256sum tools/film-parts.mjs tools/lib/film-parts.mjs prints in a checkout.
`

const say = (line) => process.stdout.write(`${line}\n`)
const raw = (bytes) => process.stdout.write(bytes)
process.stdout.on('error', () => {})

const TEXT = { 'sender-sha256': 'senderSha256', record: 'record', tools: 'tools' }
const COUNT = { round: 'round', 'call-seconds': 'callSeconds', 'pause-seconds': 'pauseSeconds', 'start-by-seconds': 'startBySeconds', 'tree-seconds': 'treeSeconds', 'room-mib': 'roomMiB', hours: 'hours', 'most-again': 'again', 'most-wait': 'wait', 'most-places': 'places', 'most-silent': 'silentRunning', 'most-late': 'lateRunning' }

/** A refusal before anything is read: the same three last lines as every end, so that no end is without them. */
function refuse(why) {
  say('SENDER EXIT CODE: none')
  say('SENDER LAST LINE: none')
  say(`STOPPED: ${why}. No call was made. Nothing more is called. Write the entry THE SENDING STOPPED, as the page says, and wait for the Builder's entry`)
  return L.EXIT.STOPPED
}

async function main() {
  const [word, ...args] = process.argv.slice(2)
  if (!word || word === 'help' || word === '--help' || word === '-h') {
    say(USAGE)
    return word ? 0 : 2
  }
  if (word === '--version') {
    say(L.VERSION)
    return 0
  }
  const cut = args.indexOf('--')
  const own = cut >= 0 ? args.slice(0, cut) : args
  const line = cut >= 0 ? args.slice(cut + 1) : []
  const o = {}
  const bounds = {}
  for (let i = 0; i < own.length; i++) {
    const key = own[i].startsWith('--') ? own[i].slice(2) : ''
    const value = own[++i]
    if (!(key in TEXT) && !(key in COUNT)) return refuse(`the launcher has no switch "${own[i - 1]}"`)
    if (value === undefined) return refuse(`--${key} wants a value`)
    if (key in TEXT) o[TEXT[key]] = value
    else {
      const n = Number(value)
      if (!Number.isFinite(n) || n < 0 || (key !== 'hours' && !Number.isInteger(n))) return refuse(`--${key} wants a number, not "${value}"`)
      if (key === 'round') o.round = n
      else bounds[COUNT[key]] = n
    }
  }
  const tools = path.resolve(o.tools ?? HERE)
  if (word === 'digest') {
    say(L.senderDigest(tools))
    return 0
  }
  if (word !== 'run') return refuse(`the launcher has no word "${word}"; its words are run, digest and help`)
  if (cut < 0) return refuse('the line of the sender follows two dashes of their own: run --sender-sha256 <64 characters> -- send --film ...')
  return L.run({ line, senderSha256: o.senderSha256, tools, record: path.resolve(o.record ?? path.join(HERE, '..', 'out', 'work', 'send-films')), round: o.round ?? 1, bounds, say, raw })
}

main().then(
  (code) => {
    process.exitCode = code
    // the last line is printed: nothing may hold the end of the line up after it
    setTimeout(() => process.exit(code), 5000).unref()
  },
  (e) => {
    process.stderr.write(`${L.NAME}: ${String(e?.stack ?? e)}\n`)
    say(`ERROR: the launcher itself failed (${String(e?.message ?? e).replace(/\s+/g, ' ')}). Run the same line again once. If this line comes again, write the entry THE SENDING STOPPED with it and wait for the Builder's entry`)
    process.exitCode = L.EXIT.ERROR
  },
)
