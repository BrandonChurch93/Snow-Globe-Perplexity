// THE LAUNCHER OF THE SENDING, proven without a network and without the real sender: a stand in for
// tools/film-parts.mjs plays the calls from a list (acts.json beside it), writes down each call it gets, and ends
// as the list says. The launcher is run as its line, node tools/send-films.mjs run ..., so what is held here is what
// the one who runs the line sees: the exit code and the last three lines.
// Where the stand in ends with code 3 it carries the value again, as the sender does; the value wait goes with the
// codes 39, 31 and 23 here. The launcher itself reads no code.
import { afterAll, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import * as L from '../tools/lib/send-films.mjs'
import { pick } from '../.github/handoff-proof/stage-zero-lines.mjs'

const CLI = fileURLToPath(new URL('../tools/send-films.mjs', import.meta.url))
const PAGE = fileURLToPath(new URL('../SEND-THE-FILMS.md', import.meta.url))
const GUIDE = fileURLToPath(new URL('../RENDER-ON-YOUR-PC.md', import.meta.url))
const LINUX = process.platform === 'linux'

vi.setConfig({ testTimeout: 120_000 })

type Act = { out?: string; err?: string; code?: number; sleep?: number; child?: number; detached?: boolean; kill?: boolean }

const STAND_IN = `// a stand in for the sender: it plays the next act of acts.json and writes down the call it got
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import './lib/film-parts.mjs'
const here = path.dirname(fileURLToPath(import.meta.url))
const acts = JSON.parse(fs.readFileSync(path.join(here, 'acts.json'), 'utf8'))
const act = acts.shift() ?? { out: 'the list of acts is empty\\n', code: 98 }
fs.writeFileSync(path.join(here, 'acts.json'), JSON.stringify(acts))
fs.appendFileSync(path.join(here, 'calls.jsonl'), JSON.stringify({ argv: process.argv.slice(2), at: Date.now(), pid: process.pid }) + '\\n')
if (act.child) {
  const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, ' + act.child + ')'], { stdio: 'ignore', detached: Boolean(act.detached) })
  fs.appendFileSync(path.join(here, 'children.txt'), c.pid + '\\n')
  c.unref()
}
if (act.err) process.stderr.write(act.err)
if (act.out !== undefined) process.stdout.write(act.out)
setTimeout(() => (act.kill ? process.kill(process.pid, 'SIGKILL') : process.exit(act.code ?? 0)), act.sleep ?? 0)
`

const roots: string[] = []
afterAll(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true })
})

/** A last line of the sender as the stand in prints it: the words before it, then one line of JSON with the field way. */
const says = (way: unknown, more: Record<string, unknown> = {}) => `film-parts: a line of words before the last one\n${JSON.stringify({ tool: 'film-parts', version: '1.4.4', word: 'send', ...more, ...(way === undefined ? {} : { way }) })}\n`
const jsonOf = (out: string) => out.trimEnd().split('\n').pop() as string

function room(acts: Act[]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'send-films-test-'))
  roots.push(dir)
  const tools = path.join(dir, 'send', 'tools')
  fs.mkdirSync(path.join(tools, 'lib'), { recursive: true })
  fs.writeFileSync(path.join(tools, 'film-parts.mjs'), STAND_IN)
  fs.writeFileSync(path.join(tools, 'lib', 'film-parts.mjs'), '// the library of the stand in\nexport const NAME = "film-parts"\n')
  fs.writeFileSync(path.join(tools, 'acts.json'), JSON.stringify(acts))
  const film = path.join(dir, 'film')
  fs.mkdirSync(film)
  fs.writeFileSync(path.join(film, 'kept.txt'), 'the folder of the film\n')
  const clone = path.join(dir, 'parts')
  const record = path.join(dir, 'send', 'out', 'work', 'send-films')
  const line = ['send', '--film', film, '--clone', clone, '--repo', 'https://github.com/BrandonChurch93/Snow-Globe-Perplexity', '--branch', 'film/4k-parts', '--pin', '0123456789abcdef0123456789abcdef01234567', '--names', 'A Film - With.mp4/A Film - Without.mp4']
  const calls = (): { argv: string[]; at: number; pid: number }[] => {
    try {
      return fs.readFileSync(path.join(tools, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    } catch {
      return []
    }
  }
  const noted = (word = 'send', round = 1): any[] => fs.readFileSync(path.join(record, `${word}-${round}`, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  const kept = (name: string, word = 'send', round = 1) => fs.readFileSync(path.join(record, `${word}-${round}`, name))
  const children = () => fs.readFileSync(path.join(tools, 'children.txt'), 'utf8').trim().split('\n').map(Number)
  return { dir, tools, film, clone, record, line, digest: L.senderDigest(tools) as string, calls, noted, kept, children }
}
type Room = ReturnType<typeof room>

const lineOf = (r: Room, more: string[] = [], line = r.line, digest = r.digest) => [CLI, 'run', '--sender-sha256', digest, '--tools', r.tools, '--record', r.record, '--room-mib', '16', ...more, '--', ...line]
function launch(r: Room, more: string[] = [], line = r.line, digest = r.digest) {
  const p = spawnSync(process.execPath, lineOf(r, more, line, digest), { timeout: 100_000 })
  const out = p.stdout.toString('utf8')
  const lines = out.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return { code: p.status, out, lines, last: lines.slice(-3), err: p.stderr.toString('utf8') }
}
const lives = (pid: number) => {
  try {
    process.kill(pid, 0)
    // a process that has ended and waits for its parent to read its end does not live
    return !LINUX || !/^\d+ \(.*\) Z /s.test(fs.readFileSync(`/proc/${pid}/stat`, 'utf8'))
  } catch {
    return false
  }
}
/** Every file and folder below a folder, with its size and the hour it was written, as one text. */
const listing = (dir: string): string =>
  fs
    .readdirSync(dir, { recursive: true, withFileTypes: true })
    .map((e) => {
      const file = path.join(e.parentPath ?? (e as any).path, e.name)
      const s = fs.statSync(file)
      return `${path.relative(dir, file)} ${e.isDirectory() ? 'folder' : `${s.size} ${s.mtimeMs}`}`
    })
    .sort()
    .join('\n')

describe('the launcher of the sending: what follows a call, by the field way alone', () => {
  it('knows the seven values and gives each its act; a code never comes into it', () => {
    expect(L.WAYS).toEqual(['done', 'again', 'wait', 'new-clone', 'new-out', 'new-scratch', 'stop'])
    const act = (way: unknown) => L.decide({}, { kind: 'json', way }).act
    expect(L.WAYS.map(act)).toEqual(['end', 'again', 'pause', 'place', 'place', 'place', 'stopped'])
    expect(L.decide({}, { kind: 'json', way: 'new-out' }).kind).toBe('new-out')
    // a value that is not in the list, another type, and no field at all: nothing more is called
    for (const way of ['later', 'DONE', 'done ', '', 7, null, true, ['done'], undefined]) expect(act(way)).toBe('stopped')
    expect(L.decide({}, { kind: 'json', way: undefined }).why).toContain('has no field way')
    expect(L.decide({}, { kind: 'json', way: 'later' }).why).toContain('"later"')
  })

  it('holds every bound: the answers again and wait, the new places of a kind, the calls without a line and at the limit', () => {
    const b = L.BOUNDS
    const many = (outcome: any, times: number) => {
      let c: Record<string, number> = {}
      const acts: string[] = []
      for (let i = 0; i < times; i++) {
        const d = L.decide(c, outcome)
        c = d.counts
        acts.push(d.act)
      }
      return acts
    }
    const again = many({ kind: 'json', way: 'again' }, b.again + 1)
    expect(again.slice(0, b.again).every((a) => a === 'again')).toBe(true)
    expect(again[b.again]).toBe('stopped')
    const wait = many({ kind: 'json', way: 'wait' }, b.wait + 1)
    expect(wait.slice(0, b.wait).every((a) => a === 'pause')).toBe(true)
    expect(wait[b.wait]).toBe('stopped')
    for (const way of ['new-clone', 'new-out', 'new-scratch']) expect(many({ kind: 'json', way }, b.places + 1)).toEqual([...Array(b.places).fill('place'), 'stopped'])
    expect(many({ kind: 'silent' }, b.silentRunning)).toEqual([...Array(b.silentRunning - 1).fill('again'), 'stopped'])
    expect(many({ kind: 'late' }, b.lateRunning)).toEqual([...Array(b.lateRunning - 1).fill('again'), 'stopped'])
    // a line of JSON between two calls without one begins the count of those running anew; the count in all stays
    let c: Record<string, number> = {}
    for (const outcome of [{ kind: 'silent' }, { kind: 'silent' }, { kind: 'json', way: 'again' }, { kind: 'silent' }, { kind: 'silent' }] as any[]) {
      const d = L.decide(c, outcome)
      expect(d.act).toBe('again')
      c = d.counts
    }
    expect(c.silent).toBe(4)
    expect(c.silentRunning).toBe(2)
    // one call of the launcher fits into the ten minutes of a line, at its worst: a pause, a call to its limit, the look for the tree twice
    expect(b.pauseSeconds).toBeLessThanOrEqual(b.startBySeconds)
    expect(b.startBySeconds + b.callSeconds + 2 * b.treeSeconds).toBeLessThanOrEqual(b.lineSeconds - 30)
  })

  it('takes the last line only where it is whole and one JSON object, and keeps its bytes', () => {
    const line = '{"tool":"film-parts",  "note":"caf\\u00e9 é / \\\\ x","way":"done"}'
    expect(L.lastLine(Buffer.from(`words\n${line}\n`))?.line.toString('utf8')).toBe(line)
    expect(L.lastLine(Buffer.from(`words\r\n${line}\r\n`))?.line.toString('utf8')).toBe(line)
    expect(L.lastLine(Buffer.from(`${line}\n`))?.object.way).toBe('done')
    for (const out of ['', '\n', line, `${line}\nfilm-parts 1.4.4\n`, '[1,2]\n', '"done"\n', 'null\n', `${line.slice(0, 30)}\n`]) expect(L.lastLine(Buffer.from(out))).toBeNull()
  })
})

describe('the launcher of the sending: the named sender and no other', () => {
  it.skipIf(!LINUX)('names the sender by the 64 characters that sha256sum prints of its two files', () => {
    const r = room([])
    const sums = spawnSync('sh', ['-c', 'sha256sum tools/film-parts.mjs tools/lib/film-parts.mjs | sha256sum'], { cwd: path.join(r.dir, 'send'), encoding: 'utf8' })
    expect(sums.stdout.slice(0, 64)).toBe(r.digest)
    const said = spawnSync(process.execPath, [CLI, 'digest', '--tools', r.tools], { encoding: 'utf8' })
    expect(said.stdout).toBe(`${r.digest}\n`)
    expect(said.status).toBe(0)
  })

  it('refuses another sender before the first call, and a sender that changed between two calls', () => {
    const r = room([{ out: says('done'), code: 0 }])
    const other = launch(r, [], r.line, 'a'.repeat(64))
    expect(other.code).toBe(L.EXIT.STOPPED)
    expect(other.last).toEqual(['SENDER EXIT CODE: none', 'SENDER LAST LINE: none', expect.stringMatching(/^STOPPED: the sender in .* has the digest [0-9a-f]{64}, and the line names a{64}: this launcher runs no other sender than the named one\. No call was made\./)])
    expect(launch(r, [], r.line, 'not a digest').last[2]).toMatch(/^STOPPED: --sender-sha256 wants the 64 characters/)
    expect(r.calls()).toHaveLength(0)
    // one byte more in the library: the digest that was right is right no more
    fs.appendFileSync(path.join(r.tools, 'lib', 'film-parts.mjs'), '\n')
    const changed = launch(r)
    expect(changed.code).toBe(L.EXIT.STOPPED)
    expect(changed.last[2]).toMatch(/^STOPPED: the sender in /)
    expect(r.calls()).toHaveLength(0)
  })
})

describe('the launcher of the sending: the ways', () => {
  it('done: SENT with both names, their bytes and digests and the place, and the last line of the sender byte for byte', () => {
    const files = [
      { name: 'A Film - With.mp4', bytes: 123456789, sha256: 'a'.repeat(64), parts: 3 },
      { name: 'A Film - Without.mp4', bytes: 98765432, sha256: 'b'.repeat(64), parts: 2 },
    ]
    // a line that no writer of JSON would give back the same: spaces, an escape that could be written plainly
    const json = `{"tool":"film-parts",  "word":"send","ok":true,"state":"DONE","head":"${'c'.repeat(40)}","repo":"https://github.com/x/y","branch":"film/4k-parts","manifestSha256":"${'d'.repeat(64)}","files":${JSON.stringify(files)},"note":"caf\\u00e9 é","way":"done"}`
    const r = room([{ out: `film-parts: words\n${json}\n`, code: 0 }])
    const before = listing(r.film)
    const a = launch(r)
    expect(a.code).toBe(L.EXIT.DONE)
    expect(a.last[0]).toBe('SENDER EXIT CODE: 0')
    expect(a.last[1]).toBe(json)
    expect(a.last[2]).toMatch(/^SENT: the sender says done after 1 call\. Write the entry THE FILES ARE SENT, as the page says\.$/)
    expect(a.out).toContain(`SENT FILE: A Film - With.mp4, 123456789 bytes, SHA-256 ${'a'.repeat(64)}, 3 parts\n`)
    expect(a.out).toContain(`SENT FILE: A Film - Without.mp4, 98765432 bytes, SHA-256 ${'b'.repeat(64)}, 2 parts\n`)
    expect(a.out).toContain(`SENT WHERE: https://github.com/x/y branch film/4k-parts commit ${'c'.repeat(40)}; manifest SHA-256 ${'d'.repeat(64)}; the parts folder on this disk: ${r.clone}\n`)
    expect(r.kept('last-line.json').equals(Buffer.from(json))).toBe(true)
    expect(r.kept('last-exit.txt').toString()).toBe('0\n')
    expect(r.kept('end.txt').toString().split('\n').slice(-4, -1)).toEqual(a.last)
    expect(r.kept('end.txt').toString()).toContain('SENT FILE: A Film - Without.mp4')
    // the same line again: the same end, byte for byte, and no call
    const b = launch(r)
    expect(b.code).toBe(L.EXIT.DONE)
    expect(b.last).toEqual(a.last)
    expect(b.out).toContain('THIS END STANDS SINCE')
    expect(Buffer.from(b.out).includes(r.kept('end.txt'))).toBe(true)
    expect(r.calls()).toHaveLength(1)
    // nothing was written into the folder of the film, and nothing outside the record
    expect(listing(r.film)).toBe(before)
    expect(fs.readdirSync(r.dir).sort()).toEqual(['film', 'send'])
  })

  it('again: the same line at once, as it stands; code 3 carries again', () => {
    const r = room([{ out: says('again', { state: 'RUNNING' }), code: 3 }, { out: says('again', { code: 15 }), code: 15 }, { out: says('again', { code: 1 }), code: 1 }, { out: says('done'), code: 0 }])
    const a = launch(r)
    expect(a.code).toBe(L.EXIT.DONE)
    const calls = r.calls()
    expect(calls).toHaveLength(4)
    for (const c of calls) expect(c.argv).toEqual(r.line)
    expect(calls[3].at - calls[0].at).toBeLessThan(8000)
    expect(r.noted().map((n) => n.act)).toEqual(['again', 'again', 'again', 'end'])
  })

  it('wait: the same line after the pause; the codes 39, 31 and 23 carry it here', () => {
    const r = room([{ out: says('wait', { code: 39, certain: true }), code: 39 }, { out: says('wait', { code: 31 }), code: 31 }, { out: says('wait', { code: 23 }), code: 23 }, { out: says('done'), code: 0 }])
    const a = launch(r, ['--pause-seconds', '1'])
    expect(a.code).toBe(L.EXIT.DONE)
    const calls = r.calls()
    expect(calls).toHaveLength(4)
    for (const c of calls) expect(c.argv).toEqual(r.line)
    for (let i = 1; i < 4; i++) expect(calls[i].at - calls[i - 1].at).toBeGreaterThanOrEqual(1000)
    expect(a.out.match(/^PAUSE: 1 s, as the value wait asks\.$/gm)).toHaveLength(3)
  })

  it('wait: a pause that does not fit into this call ends it with GOES ON, and the next call waits the rest itself', () => {
    const r = room([{ out: says('wait', { code: 39 }), code: 39 }, { out: says('done'), code: 0 }])
    const a = launch(r, ['--pause-seconds', '3', '--start-by-seconds', '3'])
    expect(a.code).toBe(L.EXIT.GOES_ON)
    expect(a.last[0]).toBe('SENDER EXIT CODE: 39')
    expect(a.last[1]).toBe(jsonOf(says('wait', { code: 39 })))
    expect(a.last[2]).toMatch(/^GOES ON: the pause of 3 s after the value wait is not over; the next call of this line waits the rest itself\. Run the same line again now$/)
    expect(r.calls()).toHaveLength(1)
    const b = launch(r, ['--pause-seconds', '3', '--start-by-seconds', '3'])
    expect(b.code).toBe(L.EXIT.DONE)
    const calls = r.calls()
    expect(calls).toHaveLength(2)
    expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(3000)
  })

  it('goes by the field and not by the code', () => {
    // each code here stands beside a value it does not usually come with
    const r = room([{ out: says('again'), code: 0 }, { out: says('new-clone', { code: 39, certain: false }), code: 39 }, { out: says('stop'), code: 0 }, { out: says('done'), code: 0 }])
    const a = launch(r)
    expect(a.code).toBe(L.EXIT.STOPPED)
    expect(r.noted().map((n) => [n.exit, n.way, n.act])).toEqual([
      [0, 'again', 'again'],
      [39, 'new-clone', 'place'],
      [0, 'stop', 'stopped'],
    ])
    expect(a.last[0]).toBe('SENDER EXIT CODE: 0')
    expect(a.last[2]).toMatch(/^STOPPED: the sender says stop, after 3 calls of the sender\. Nothing more is called\. Write the entry THE SENDING STOPPED, as the page says, and wait for the Builder's entry$/)
  })

  it('new-clone: a new folder beside the old one, made where no name stands, a name inside it for the sender, and the old one as it is', () => {
    const r = room([{ out: says('new-clone', { code: 39 }), code: 39 }, { out: says('done'), code: 0 }])
    fs.mkdirSync(r.clone)
    fs.writeFileSync(path.join(r.clone, 'film-parts.at-work'), 'othermachine 4242 2026-12-02T22:54:00.000Z\n')
    fs.writeFileSync(path.join(r.clone, 'film-parts.json'), '{}\n')
    // the first name beside it stands already, and holds something
    fs.mkdirSync(`${r.clone}-2`)
    fs.writeFileSync(path.join(`${r.clone}-2`, 'another.txt'), 'not the launcher\'s\n')
    const old = [listing(r.clone), listing(`${r.clone}-2`), listing(r.film)]
    const a = launch(r)
    expect(a.code).toBe(L.EXIT.DONE)
    const calls = r.calls()
    expect(calls).toHaveLength(2)
    expect(calls[0].argv).toEqual(r.line)
    const value = path.join(`${r.clone}-3`, 'parts')
    expect(calls[1].argv).toEqual(r.line.map((v) => (v === r.clone ? value : v)))
    expect(fs.readdirSync(`${r.clone}-3`)).toEqual([])
    expect([listing(r.clone), listing(`${r.clone}-2`), listing(r.film)]).toEqual(old)
    expect(a.out).toContain(`PLACE: new-clone after call 1. New folder ${r.clone}-3; --clone is now ${value}. The old one stays as it is: ${r.clone}\n`)
    expect(a.out).toContain(`the parts folder on this disk: ${value}\n`)
    const rec = JSON.parse(r.kept('record.json').toString())
    expect(rec.places).toHaveLength(1)
    expect(rec.places[0]).toMatchObject({ kind: 'new-clone', switch: '--clone', folder: `${r.clone}-3`, value, old: r.clone, namesThatStood: [`${r.clone}-2`] })
    // what the launcher made: its record below send, and the one new folder
    expect(fs.readdirSync(r.dir).sort()).toEqual(['film', 'parts', 'parts-2', 'parts-3', 'send'])
  })

  it('new-out and new-scratch: a new folder for each, also where the line named no scratch place; a word other than send ends DONE', () => {
    const r = room([{ out: says('new-out', { code: 36 }), code: 36 }, { out: says('new-scratch', { code: 39 }), code: 39 }, { out: says('done', { name: 'A Film - With.mp4', bytes: 5, sha256: 'e'.repeat(64), parts: 1, out: 'x' }), code: 0 }])
    const out = path.join(r.dir, 'films', 'A Film - With.mp4')
    fs.mkdirSync(path.dirname(out))
    fs.writeFileSync(out, 'whatever stood there')
    const line = ['join', '--repo', 'https://github.com/x/y', '--branch', 'film/4k-parts', '--name', 'A Film - With.mp4', '--out', out, '--manifest-sha256', 'd'.repeat(64)]
    const a = launch(r, [], line)
    expect(a.code).toBe(L.EXIT.DONE)
    expect(a.last[2]).toMatch(/^DONE: the sender says done after 3 calls\.$/)
    const calls = r.calls()
    const newOut = path.join(r.dir, 'films-2', 'A Film - With.mp4')
    const newScratch = path.join(r.record, 'join-1', 'scratch-2', 'scratch')
    expect(calls[1].argv).toEqual(line.map((v) => (v === out ? newOut : v)))
    expect(calls[2].argv).toEqual([...line.map((v) => (v === out ? newOut : v)), '--scratch', newScratch])
    expect(fs.readFileSync(out, 'utf8')).toBe('whatever stood there')
    expect(fs.readdirSync(path.join(r.dir, 'films-2'))).toEqual([])
    expect(fs.readdirSync(path.join(r.record, 'join-1', 'scratch-2'))).toEqual([])
  })

  it('new places have a bound, and none is made where the disk has not the room', () => {
    const r = room(Array(5).fill({ out: says('new-clone', { code: 2 }), code: 2 }))
    const a = launch(r)
    expect(a.code).toBe(L.EXIT.STOPPED)
    expect(a.last[2]).toMatch(/^STOPPED: the sender said new-clone 4 times, and the bound is 3 new places of a kind, after 4 calls of the sender\./)
    expect(r.calls().map((c) => c.argv[4])).toEqual([r.clone, path.join(`${r.clone}-2`, 'parts'), path.join(`${r.clone}-3`, 'parts'), path.join(`${r.clone}-4`, 'parts')])
    expect(fs.readdirSync(r.dir).sort()).toEqual(['film', 'parts-2', 'parts-3', 'parts-4', 'send'])
    const tight = room([{ out: says('new-clone', { code: 2 }), code: 2 }, { out: says('done'), code: 0 }])
    const b = launch(tight, ['--room-mib', '999999999'])
    expect(b.code).toBe(L.EXIT.STOPPED)
    expect(b.last[2]).toMatch(/^STOPPED: the sender says new-clone, and the disk of .* has \d+ MiB free: a new place is made only where 999999999 MiB are free, after 1 call of the sender\./)
    expect(fs.readdirSync(tight.dir).sort()).toEqual(['film', 'send'])
    expect(tight.calls()).toHaveLength(1)
  })

  it('with --most-places 0, as the line of the page has it, each of the three ways ends STOPPED and no place is made', () => {
    for (const [way, code] of [['new-clone', 2], ['new-out', 36], ['new-scratch', 39]] as const) {
      const r = room([{ out: says(way, { code }), code }, { out: says('done'), code: 0 }])
      const old = listing(r.film)
      const a = launch(r, ['--most-places', '0'])
      expect(a.code, way).toBe(L.EXIT.STOPPED)
      expect(a.last[0]).toBe(`SENDER EXIT CODE: ${code}`)
      expect(a.last[1]).toBe(jsonOf(says(way, { code })))
      expect(a.last[2]).toMatch(new RegExp(`^STOPPED: the sender said ${way} 1 times, and the bound is 0 new places of a kind, after 1 call of the sender\\.`))
      expect(a.out).not.toContain('PLACE: ')
      expect(r.calls()).toHaveLength(1)
      // no folder was made: beside the folder of the film stands the record below send and nothing else
      expect(fs.readdirSync(r.dir).sort()).toEqual(['film', 'send'])
      expect(listing(r.film)).toBe(old)
      // the end stands: the same line again prints the same three lines and calls nothing
      const again = launch(r, ['--most-places', '0'])
      expect(again.code).toBe(L.EXIT.STOPPED)
      expect(again.last).toEqual(a.last)
      expect(r.calls()).toHaveLength(1)
    }
  })

  it('stop, a value that is not in the list, and a line without the field: nothing more is called, and the end stands', () => {
    for (const [way, why] of [['stop', 'the sender says stop'], ['later', 'the field way holds a value that is not in the list: "later"'], [undefined, 'the last line of JSON of the sender has no field way']] as const) {
      const out = says(way, { ok: false, code: 11, error: 'the pin is another' })
      const r = room([{ out, err: 'film-parts: the pin is another\n', code: 11 }, { out: says('done'), code: 0 }])
      const a = launch(r)
      expect(a.code).toBe(L.EXIT.STOPPED)
      expect(a.last).toEqual(['SENDER EXIT CODE: 11', jsonOf(out), `STOPPED: ${why}, after 1 call of the sender. Nothing more is called. Write the entry THE SENDING STOPPED, as the page says, and wait for the Builder's entry`])
      expect(a.out).toContain('SENDER SAID: film-parts: the pin is another\n')
      expect(r.kept('last-line.json').toString()).toBe(jsonOf(out))
      expect(r.kept('last-exit.txt').toString()).toBe('11\n')
      const b = launch(r)
      expect(b.code).toBe(L.EXIT.STOPPED)
      expect(b.last).toEqual(a.last)
      expect(r.calls()).toHaveLength(1)
      // a changed line and another sender each want a round of their own, and the round begins anew
      expect(launch(r, [], [...r.line, '--tries', '2']).last[2]).toMatch(/^STOPPED: the record of round 1 in .* belongs to another line of the sender\. A changed line wants a round of its own/)
      expect(r.calls()).toHaveLength(1)
      expect(launch(r, ['--round', '2']).code).toBe(L.EXIT.DONE)
      expect(r.calls()).toHaveLength(2)
    }
  })

  it('no line of JSON: the same line again; three such calls running are the end', () => {
    const page = { out: 'film-parts 1.4.4\n', code: 0 }
    const cut = { out: '{"tool":"film-parts","way":"done"}', code: 0 }
    const r = room([page, cut, { out: says('again'), code: 3 }, page, { out: '', code: 1 }, { out: says('done'), code: 0 }])
    const a = launch(r)
    expect(a.code).toBe(L.EXIT.DONE)
    expect(r.noted().map((n) => [n.lineOfJson, n.act])).toEqual([[false, 'again'], [false, 'again'], [true, 'again'], [false, 'again'], [false, 'again'], [true, 'end']])
    for (const c of r.calls()) expect(c.argv).toEqual(r.line)
    const s = room([page, page, page, { out: says('done'), code: 0 }])
    const b = launch(s)
    expect(b.code).toBe(L.EXIT.STOPPED)
    expect(b.last).toEqual(['SENDER EXIT CODE: none', 'SENDER LAST LINE: none', expect.stringMatching(/^STOPPED: 3 calls running left no line of JSON, and the bound is 3, after 3 calls of the sender\./)])
    expect(s.calls()).toHaveLength(3)
  })

  it.skipIf(!LINUX)('a hard end of the sender: what it printed before is no last line, and the same line is called again', () => {
    const r = room([{ out: says('done'), kill: true, sleep: 300 }, { out: says('done'), code: 0 }])
    const a = launch(r)
    expect(a.code).toBe(L.EXIT.DONE)
    expect(r.noted().map((n) => [n.exit, n.signal, n.lineOfJson, n.act])).toEqual([[null, 'SIGKILL', false, 'again'], [0, null, true, 'end']])
  })
})

describe.skipIf(!LINUX)('the launcher of the sending: the tree of a call', () => {
  it('a call out of time: the launcher ends the whole tree, waits for its end, writes what it saw, and calls the same line again', () => {
    const r = room([{ sleep: 60_000, child: 60_000 }, { out: says('done'), code: 0 }])
    const from = Date.now()
    const a = launch(r, ['--call-seconds', '2', '--tree-seconds', '5'])
    expect(a.code).toBe(L.EXIT.DONE)
    expect(Date.now() - from).toBeLessThan(20_000)
    const [first, second] = r.noted()
    expect(first).toMatchObject({ call: 1, endedByTheLauncher: true, lineOfJson: false, act: 'again' })
    const sender = r.calls()[0].pid
    const child = r.children()[0]
    expect(first.tree.how).toBe('/proc')
    expect(first.tree.ended.map((p: any) => p.pid).sort()).toEqual([sender, child].sort())
    expect(first.tree.left).toEqual([])
    expect(lives(sender)).toBe(false)
    expect(lives(child)).toBe(false)
    expect(second).toMatchObject({ call: 2, way: 'done', act: 'end' })
    expect(a.out).toMatch(/^CALL 1: ended by the launcher at its limit of 2 s, exit code none \(SIGKILL\), .* Tree by \/proc: 2 processes seen, 0 alive at the call's end, 2 ended by the launcher, 0 left\.$/m)
    expect(r.calls()[1].argv).toEqual(r.line)
  })

  it('three calls out of time running are the end, and each tree is ended', () => {
    const r = room(Array(4).fill({ sleep: 60_000, child: 60_000 }))
    const a = launch(r, ['--call-seconds', '1', '--tree-seconds', '5'])
    expect(a.code).toBe(L.EXIT.STOPPED)
    expect(a.last).toEqual(['SENDER EXIT CODE: none', 'SENDER LAST LINE: none', expect.stringMatching(/^STOPPED: 3 calls running were ended at their time limit, and the bound is 3, after 3 calls of the sender\./)])
    expect(r.calls()).toHaveLength(3)
    for (const pid of [...r.calls().map((c) => c.pid), ...r.children()]) expect(lives(pid)).toBe(false)
  })

  it('a process that the call left behind: the launcher waits until it is gone before the next call', () => {
    const r = room([{ out: says('again'), code: 3, child: 2500, sleep: 300 }, { out: says('done'), code: 0 }])
    const a = launch(r, ['--tree-seconds', '10'])
    expect(a.code).toBe(L.EXIT.DONE)
    const calls = r.calls()
    expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(2400)
    const [first] = r.noted()
    expect(first.tree.after.map((p: any) => p.pid)).toEqual(r.children())
    expect(first.tree.ended).toEqual([])
    expect(first.tree.left).toEqual([])
    expect(a.out).toMatch(/^CALL 1: way again, exit code 3, .* Tree by \/proc: 2 processes seen, 1 alive at the call's end, 0 ended by the launcher, 0 left\.$/m)
  })

  it('a process that will not go by itself, in a group of its own: the launcher ends it after its look and then calls again', () => {
    const r = room([{ out: says('again'), code: 3, child: 60_000, detached: true, sleep: 700 }, { out: says('done'), code: 0 }])
    const a = launch(r, ['--tree-seconds', '2'])
    expect(a.code).toBe(L.EXIT.DONE)
    const [first] = r.noted()
    expect(first.tree.after.map((p: any) => p.pid)).toEqual(r.children())
    expect(first.tree.ended.map((p: any) => p.pid)).toEqual(r.children())
    expect(first.tree.left).toEqual([])
    expect(lives(r.children()[0])).toBe(false)
    const calls = r.calls()
    expect(calls[1].at - calls[0].at).toBeGreaterThanOrEqual(2000)
  })

  it('a call of the launcher that ran long ends with GOES ON, and the next one goes on with the counts of the record', () => {
    const r = room([{ out: says('again', { state: 'RUNNING' }), code: 3, sleep: 1500 }, { out: says('done'), code: 0 }])
    const a = launch(r, ['--start-by-seconds', '1'])
    expect(a.code).toBe(L.EXIT.GOES_ON)
    expect(a.last[0]).toBe('SENDER EXIT CODE: 3')
    expect(a.last[1]).toBe(jsonOf(says('again', { state: 'RUNNING' })))
    expect(a.last[2]).toMatch(/^GOES ON: this call of the launcher has run \d+ s, and a call of the sender is begun only in its first 1 s\. Run the same line again now$/)
    expect(r.kept('state.txt').toString().trimEnd().split('\n')).toEqual(a.last)
    const b = launch(r, ['--start-by-seconds', '1'])
    expect(b.code).toBe(L.EXIT.DONE)
    expect(b.out).toMatch(/round 1, the sender [0-9a-f]{64} as the line names it, 1 call so far/)
    expect(JSON.parse(r.kept('record.json').toString())).toMatchObject({ calls: 2, counts: { again: 1 }, state: 'SENT' })
  })

  it('a launcher that was ended while a call ran: the next one ends that call with its tree, counts it, and goes on', async () => {
    const r = room([{ sleep: 60_000, child: 60_000 }, { out: says('done'), code: 0 }])
    const first = spawn(process.execPath, lineOf(r), { stdio: 'ignore' })
    const open = () => {
      try {
        return JSON.parse(r.kept('record.json').toString()).open
      } catch {
        return null
      }
    }
    for (const until = Date.now() + 20_000; !(open() && r.calls().length && fs.existsSync(path.join(r.tools, 'children.txt'))) && Date.now() < until; ) await new Promise((done) => setTimeout(done, 50))
    expect(open()).toMatchObject({ call: 1, pid: r.calls()[0].pid })
    await new Promise((done) => {
      first.on('exit', done)
      first.kill('SIGKILL')
    })
    expect(lives(r.calls()[0].pid)).toBe(true)
    const a = launch(r, ['--tree-seconds', '5'])
    expect(a.code).toBe(L.EXIT.DONE)
    expect(a.out).toMatch(/^CALL 1: the launcher was ended while it ran\. Tree: 2 still alive and ended now, 0 left\.$/m)
    expect(lives(r.calls()[0].pid)).toBe(false)
    expect(lives(r.children()[0])).toBe(false)
    expect(r.calls()).toHaveLength(2)
    expect(JSON.parse(r.kept('record.json').toString())).toMatchObject({ calls: 2, counts: { silent: 1 }, state: 'SENT', open: null })
  })

  it('two calls of the launcher on one record: the second waits for the first and calls nothing beside it', async () => {
    const r = room([{ out: says('again'), code: 3, sleep: 2500 }, { out: says('done'), code: 0 }])
    const first = spawn(process.execPath, lineOf(r), { stdio: 'ignore' })
    const ended = new Promise<number | null>((done) => first.on('exit', done))
    for (const until = Date.now() + 20_000; !r.calls().length && Date.now() < until; ) await new Promise((done) => setTimeout(done, 50))
    const b = launch(r)
    expect(await ended).toBe(L.EXIT.DONE)
    expect(b.code).toBe(L.EXIT.DONE)
    expect(b.out).toContain('THIS END STANDS SINCE')
    expect(r.calls()).toHaveLength(2)
  })
})

// ---------------------------------------------------------------------------------------------------------------
// WITH THE SENDER ITSELF. No stand in for it here: the launcher calls tools/film-parts.mjs as it lies beside it, by
// its digest. A bare repository on the disk stands in for GitHub, and a small film folder with a stand in for
// `node tools/handoff.mjs pin` and a check.json of the design's shape stands in for the render checkout, as in the
// sender's own tests. What the sender answers is what it answers; the launcher goes by the field way alone.
const TOOLS = fileURLToPath(new URL('../tools/', import.meta.url))
const PIN = '0123456789abcdef0123456789abcdef01234567'
const BRANCH = 'film/4k-parts'
const NAMES = ['A Film - With.mp4', 'A Film - Without.mp4']
const PIN_STAND_IN = `// the stand in for tools/handoff.mjs: the word pin alone
import fs from 'node:fs'
const args = process.argv.slice(2)
const answer = JSON.parse(fs.readFileSync(new URL('../pin-answer.json', import.meta.url), 'utf8'))
const expect = args[args.indexOf('--expect') + 1]
if (args[0] === 'pin' && answer.pass && expect === answer.pin) {
  console.log('PASS: the head is the pin ' + expect + ', engine ' + answer.engine)
  process.exit(0)
}
console.log('FAIL: ' + (answer.why ?? 'the head is not the pin'))
process.exit(1)
`
const PIN_WITH_STATUS = `// the stand in for tools/handoff.mjs with what the render's tool does in its checkout: a plain git status
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
const args = process.argv.slice(2)
const answer = JSON.parse(fs.readFileSync(new URL('../pin-answer.json', import.meta.url), 'utf8'))
const expect = args[args.indexOf('--expect') + 1]
const status = spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' })
fs.appendFileSync(new URL('../../pin-saw.jsonl', import.meta.url), JSON.stringify({ locks: process.env.GIT_OPTIONAL_LOCKS ?? null, status: status.status, said: status.stdout }) + '\\n')
if (args[0] === 'pin' && answer.pass && expect === answer.pin) {
  console.log('PASS: the head is the pin ' + expect + ', engine ' + answer.engine)
  process.exit(0)
}
console.log('FAIL: ' + (answer.why ?? 'the head is not the pin'))
process.exit(1)
`
const SENDER_WITH_STATUS = `// a stand in for the sender that runs a plain git status in the folder that --film names, and says what it saw
import { spawnSync } from 'node:child_process'
import './lib/film-parts.mjs'
const args = process.argv.slice(2)
const status = spawnSync('git', ['status', '--porcelain'], { cwd: args[args.indexOf('--film') + 1], encoding: 'utf8' })
process.stdout.write(JSON.stringify({ tool: 'film-parts', word: 'send', way: 'done', locks: process.env.GIT_OPTIONAL_LOCKS ?? null, status: status.status, said: status.stdout }) + '\\n')
`
const git = (dir: string, args: string[], input?: string) => {
  const r = spawnSync('git', args, { cwd: dir, input, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout
}

function real() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'send-films-real-'))
  roots.push(dir)
  const origin = path.join(dir, 'origin.git')
  spawnSync('git', ['init', '--quiet', '--bare', origin])
  git(origin, ['config', 'uploadpack.allowFilter', 'true'])
  const blob = git(origin, ['hash-object', '-w', '--stdin'], 'the page itself\n').trim()
  const tree = git(origin, ['mktree'], `100644 blob ${blob}\tREADME.md\n`).trim()
  git(origin, ['update-ref', 'refs/heads/main', git(origin, ['-c', 'user.name=Some One', '-c', 'user.email=some.one@example.invalid', 'commit-tree', tree, '-m', 'main']).trim()])
  const film = path.join(dir, 'film')
  fs.mkdirSync(path.join(film, 'tools'), { recursive: true })
  fs.mkdirSync(path.join(film, 'out', 'deliver'), { recursive: true })
  fs.mkdirSync(path.join(film, 'out', 'work', 'handoff'), { recursive: true })
  fs.writeFileSync(path.join(film, 'tools', 'handoff.mjs'), PIN_STAND_IN)
  fs.writeFileSync(path.join(film, 'pin-answer.json'), JSON.stringify({ pass: true, pin: PIN, engine: '62116dac6f36b935' }))
  const films = new Map<string, Buffer>()
  const list = NAMES.map((name, i) => {
    const bytes = randomBytes(3500 - 900 * i)
    fs.writeFileSync(path.join(film, 'out', 'deliver', name), bytes)
    films.set(name, bytes)
    return { name, path: path.join(film, 'out', 'deliver', name), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
  })
  fs.writeFileSync(path.join(film, 'out', 'work', 'handoff', 'check.json'), JSON.stringify({ pin: PIN, engine: '62116dac6f36b935', planSha256: 'f2af03666bd6ac307fce62e618dae395e2b28eab2a642dec1e8edd7ffdc1e5d8', verdict: 'PASS', files: list }, null, 1))
  const clone = path.join(dir, 'parts')
  const record = path.join(dir, 'send', 'out', 'work', 'send-films')
  const line = (o: { clone?: string; pin?: string } = {}) => ['send', '--film', film, '--clone', o.clone ?? clone, '--repo', origin, '--branch', BRANCH, '--author', 'Some One <some.one@example.invalid>', '--trailer', 'Co-authored-by: Another <another@example.invalid>', '--pin', o.pin ?? PIN, '--names', NAMES.join('/'), '--part-bytes', '1000', '--push-bytes', '3000', '--gap', '0', '--minutes', '7']
  const digest = L.senderDigest(TOOLS) as string
  const argv = (more: string[], words: string[]) => [CLI, 'run', '--sender-sha256', digest, '--record', record, '--room-mib', '16', ...more, '--', ...words]
  /** The line as the page has it run: again while the launcher says GOES ON. */
  const go = (more: string[], words: string[]) => {
    let r
    let calls = 0
    do {
      const p = spawnSync(process.execPath, argv(more, words), { timeout: 110_000 })
      const out = p.stdout.toString('utf8')
      const lines = out.split('\n')
      if (lines[lines.length - 1] === '') lines.pop()
      r = { code: p.status, out, lines, last: lines.slice(-3), err: p.stderr.toString('utf8') }
      calls++
    } while (r.code === L.EXIT.GOES_ON && calls < 12)
    return { ...r, calls }
  }
  const noted = (folder: string): any[] => fs.readFileSync(path.join(record, folder, 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  const hold = (seconds: number) => {
    fs.mkdirSync(path.join(origin, 'hooks'), { recursive: true })
    fs.writeFileSync(path.join(origin, 'hooks', 'pre-receive'), `#!/bin/sh\necho $$ > hook.pid.new\nmv hook.pid.new hook.pid\nexec sleep ${seconds}\n`, { mode: 0o755 })
  }
  const free = () => fs.rmSync(path.join(origin, 'hooks', 'pre-receive'), { force: true })
  /** The receiver: sums, then each name joined, each through the launcher with the same digest; the joined bytes. */
  const receive = (manifestSha256: string, round: number) => {
    const out = path.join(dir, `joined-${round}`)
    fs.mkdirSync(out)
    const sums = go(['--round', String(round)], ['sums', '--repo', origin, '--branch', BRANCH, '--manifest-sha256', manifestSha256, '--scratch', path.join(dir, `scratch-${round}`)])
    // each name is a line of its own, so each has a round of its own
    const joins = NAMES.map((name, i) => go(['--round', String(round * 10 + i)], ['join', '--repo', origin, '--branch', BRANCH, '--name', name, '--out', path.join(out, name), '--manifest-sha256', manifestSha256, '--scratch', path.join(dir, `scratch-${round}`)]))
    return { sums, joins, bytes: NAMES.map((name) => (fs.existsSync(path.join(out, name)) ? fs.readFileSync(path.join(out, name)) : null)) }
  }
  return { dir, origin, film, films, clone, record, line, digest, argv, go, noted, hold, free, receive }
}

describe.skipIf(!LINUX)('the launcher of the sending, with the sender itself', () => {
  vi.setConfig({ testTimeout: 400_000 })

  it('sends both films and ends SENT; the receiver, through the same launcher and by the same digest, joins them byte for byte', () => {
    const r = real()
    const before = listing(r.film)
    const a = r.go([], r.line())
    expect(a.err).toBe('')
    expect(a.code).toBe(L.EXIT.DONE)
    expect(a.last[0]).toBe('SENDER EXIT CODE: 0')
    const j = JSON.parse(a.last[1])
    expect(j).toMatchObject({ tool: 'film-parts', word: 'send', ok: true, way: 'done' })
    expect(a.last[2]).toMatch(/^SENT: the sender says done after \d+ calls?\. Write the entry THE FILES ARE SENT, as the page says\.$/)
    for (const name of NAMES) {
      const bytes = r.films.get(name) as Buffer
      expect(a.out).toContain(`SENT FILE: ${name}, ${bytes.length} bytes, SHA-256 ${createHash('sha256').update(bytes).digest('hex')}, ${Math.ceil(bytes.length / 1000)} parts\n`)
    }
    expect(a.out).toContain(`SENT WHERE: ${r.origin} branch ${BRANCH} commit ${git(r.origin, ['rev-parse', `refs/heads/${BRANCH}`]).trim()}; manifest SHA-256 ${j.manifestSha256}; the parts folder on this disk: ${r.clone}\n`)
    const files = /^FILES FOR THE ENTRY: (.*)$/m.exec(a.out)?.[1].split(',') as string[]
    expect(files.map((f) => path.relative(path.join(r.record, 'send-1'), f))).toEqual(['end.txt', 'last-line.json', 'last-exit.txt', 'calls.jsonl'])
    expect(fs.readFileSync(files[1]).equals(Buffer.from(a.last[1]))).toBe(true)
    expect(fs.readFileSync(files[2], 'utf8')).toBe('0\n')
    // every call of the sender was begun with the same line, and every one left a line of JSON with a value of the list
    for (const n of r.noted('send-1')) {
      expect(n.args).toEqual(r.line())
      expect(L.WAYS).toContain(n.way)
      expect(n.tree.left).toEqual([])
    }
    // nothing was written into the folder of the film but what the stand in for the pin word and the sender's own check leave there
    expect(listing(r.film)).toBe(before)
    expect(fs.readdirSync(r.dir).sort()).toEqual(['film', 'origin.git', 'parts', 'send'])
    // the receiver
    const got = r.receive(j.manifestSha256, 1)
    expect(got.sums.code).toBe(L.EXIT.DONE)
    expect(got.sums.last[2]).toMatch(/^DONE: the sender says done after \d+ calls?\.$/)
    for (const [i, name] of NAMES.entries()) {
      expect(got.joins[i].code).toBe(L.EXIT.DONE)
      expect(got.joins[i].out).toContain(`DONE FILE: ${name}, ${(r.films.get(name) as Buffer).length} bytes, SHA-256 ${createHash('sha256').update(r.films.get(name) as Buffer).digest('hex')}`)
      expect(got.bytes[i]?.equals(r.films.get(name) as Buffer)).toBe(true)
    }
    // another sum of the manifest than the one that was handed on: the receiver does not join
    const other = r.go(['--round', '9'], ['sums', '--repo', r.origin, '--branch', BRANCH, '--manifest-sha256', 'a'.repeat(64), '--scratch', path.join(r.dir, 'scratch-9')])
    expect(other.code).toBe(L.EXIT.STOPPED)
    expect(JSON.parse(other.last[1]).way).toBe('stop')
  })

  it('stop: the pin of another commit ends the line at once, and the end stands', () => {
    const r = real()
    const a = r.go([], r.line({ pin: 'f'.repeat(40) }))
    expect(a.code).toBe(L.EXIT.STOPPED)
    expect(JSON.parse(a.last[1])).toMatchObject({ ok: false, way: 'stop' })
    expect(a.last[0]).toBe(`SENDER EXIT CODE: ${JSON.parse(a.last[1]).code}`)
    expect(a.last[2]).toMatch(/^STOPPED: the sender says stop, after 1 call of the sender\. Nothing more is called\./)
    expect(a.out).toMatch(/^SENDER SAID: /m)
    expect(r.noted('send-1')).toHaveLength(1)
    expect(r.go([], r.line({ pin: 'f'.repeat(40) })).last).toEqual(a.last)
    expect(r.noted('send-1')).toHaveLength(1)
    expect(fs.existsSync(path.join(r.origin, 'refs', 'heads', BRANCH))).toBe(false)
  })

  it('new-clone: a folder for --clone that holds a file of another is left as it is, and the sending goes on in a new one beside it', () => {
    const r = real()
    fs.mkdirSync(r.clone)
    fs.writeFileSync(path.join(r.clone, 'note.txt'), 'a note of the owner\n')
    const old = listing(r.clone)
    const a = r.go([], r.line())
    expect(a.code).toBe(L.EXIT.DONE)
    const calls = r.noted('send-1')
    expect(calls[0]).toMatchObject({ way: 'new-clone', act: 'place' })
    const value = path.join(`${r.clone}-2`, 'parts')
    expect(calls[1].args).toEqual(r.line({ clone: value }))
    expect(a.out).toContain(`PLACE: new-clone after call 1. New folder ${r.clone}-2; --clone is now ${value}. The old one stays as it is: ${r.clone}\n`)
    expect(a.out).toContain(`the parts folder on this disk: ${value}\n`)
    expect(listing(r.clone)).toBe(old)
    const got = r.receive(JSON.parse(a.last[1]).manifestSha256, 1)
    for (const [i, name] of NAMES.entries()) expect(got.bytes[i]?.equals(r.films.get(name) as Buffer)).toBe(true)
  })

  it('new-clone: a mark of another machine in the parts folder, which nobody can prove dead, and the sending goes on in a new folder', () => {
    const r = real()
    expect(r.go([], r.line()).code).toBe(L.EXIT.DONE)
    const mark = path.join(r.clone, 'film-parts.at-work')
    expect(fs.existsSync(mark)).toBe(false)
    fs.writeFileSync(mark, 'othermachine 4242 2026-12-02T22:54:00.000Z\n')
    const old = listing(r.clone)
    const a = r.go(['--round', '2'], r.line())
    expect(a.code).toBe(L.EXIT.DONE)
    const calls = r.noted('send-2')
    expect(calls[0]).toMatchObject({ way: 'new-clone', act: 'place' })
    expect(calls.at(-1)).toMatchObject({ way: 'done', act: 'end' })
    expect(a.out).toContain(`the parts folder on this disk: ${path.join(`${r.clone}-2`, 'parts')}\n`)
    expect(listing(r.clone)).toBe(old)
    expect(fs.readFileSync(mark, 'utf8')).toBe('othermachine 4242 2026-12-02T22:54:00.000Z\n')
  })

  it('wait: a second line while a first sender is at work pauses and calls again, until the first is through', async () => {
    const r = real()
    r.hold(8)
    const first = spawn(process.execPath, r.argv(['--pause-seconds', '1'], r.line()), { stdio: 'ignore' })
    const ended = new Promise<number | null>((done) => first.on('exit', done))
    const mark = path.join(r.clone, 'film-parts.at-work')
    for (const until = Date.now() + 60_000; !(fs.existsSync(mark) && fs.existsSync(path.join(r.origin, 'hook.pid'))) && Date.now() < until; ) await new Promise((done) => setTimeout(done, 50))
    expect(fs.existsSync(mark)).toBe(true)
    // the second line has a record of its own, as a second program on the PC would have none of the first
    const second = spawnSync(process.execPath, [CLI, 'run', '--sender-sha256', r.digest, '--record', path.join(r.dir, 'send', 'out', 'work', 'second'), '--room-mib', '16', '--pause-seconds', '1', '--', ...r.line()], { timeout: 110_000 })
    const out = second.stdout.toString('utf8')
    const calls = fs.readFileSync(path.join(r.dir, 'send', 'out', 'work', 'second', 'send-1', 'calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(calls[0]).toMatchObject({ way: 'wait', act: 'pause' })
    expect(out).toMatch(/^PAUSE: 1 s, as the value wait asks\.$/m)
    r.free()
    expect([L.EXIT.DONE, L.EXIT.GOES_ON]).toContain(await ended)
    // both lines end SENT, each by itself, and nothing was sent twice
    expect(r.go(['--pause-seconds', '1'], r.line()).code).toBe(L.EXIT.DONE)
    let b = { code: second.status }
    for (let i = 0; b.code === L.EXIT.GOES_ON && i < 12; i++) b = { code: spawnSync(process.execPath, [CLI, 'run', '--sender-sha256', r.digest, '--record', path.join(r.dir, 'send', 'out', 'work', 'second'), '--room-mib', '16', '--pause-seconds', '1', '--', ...r.line()], { timeout: 110_000 }).status }
    expect(b.code).toBe(L.EXIT.DONE)
    expect(fs.readdirSync(r.dir).sort()).toEqual(['film', 'origin.git', 'parts', 'send'])
    const got = r.receive(JSON.parse(fs.readFileSync(path.join(r.record, 'send-1', 'last-line.json'), 'utf8')).manifestSha256, 1)
    for (const [i, name] of NAMES.entries()) expect(got.bytes[i]?.equals(r.films.get(name) as Buffer)).toBe(true)
  })

  it('out of time: a push that does not end is ended with its whole tree, down to the receiving end, and the same line goes on from there', async () => {
    const r = real()
    r.hold(600)
    // the line without its --minutes: a call that the launcher ends after 6 s does not fit to 7 minutes of the sender, and the launcher would refuse the two together
    const line = r.line().slice(0, -2)
    const a = r.go(['--call-seconds', '6', '--tree-seconds', '5', '--most-late', '1'], line)
    expect(a.code).toBe(L.EXIT.STOPPED)
    expect(a.last[2]).toMatch(/^STOPPED: 1 calls running were ended at their time limit, and the bound is 1, after 1 call of the sender\./)
    const [call] = r.noted('send-1')
    expect(call).toMatchObject({ endedByTheLauncher: true, lineOfJson: false, act: 'stopped' })
    expect(call.tree.left).toEqual([])
    expect(call.tree.ended.map((p: any) => p.name)).toEqual(expect.arrayContaining(['git', 'sleep']))
    const hook = Number(fs.readFileSync(path.join(r.origin, 'hook.pid'), 'utf8'))
    expect(hook).toBeGreaterThan(1)
    expect(call.tree.ended.map((p: any) => p.pid)).toContain(hook)
    expect(lives(hook)).toBe(false)
    for (const p of call.tree.seen) expect(lives(p.pid)).toBe(false)
    // the way on: the same line, in a round of its own because the end above stands
    r.free()
    const b = r.go(['--round', '2', '--pause-seconds', '1'], line)
    expect(b.code).toBe(L.EXIT.DONE)
    const got = r.receive(JSON.parse(b.last[1]).manifestSha256, 1)
    for (const [i, name] of NAMES.entries()) expect(got.bytes[i]?.equals(r.films.get(name) as Buffer)).toBe(true)
  })

  it('no line of JSON: the words help and --version of the sender print none, and three such calls running are the end', () => {
    const r = real()
    for (const [word, folder] of [['--version', 'version-1'], ['help', 'help-1']]) {
      const a = r.go([], [word])
      expect(a.code).toBe(L.EXIT.STOPPED)
      expect(a.last).toEqual(['SENDER EXIT CODE: none', 'SENDER LAST LINE: none', expect.stringMatching(/^STOPPED: 3 calls running left no line of JSON, and the bound is 3, after 3 calls of the sender\./)])
      expect(r.noted(folder).map((n) => [n.exit, n.lineOfJson])).toEqual([[0, false], [0, false], [0, false]])
    }
  })

  it('leaves the index of the checkout of the film as it is: its SHA-256 is the same before the sending and after it', () => {
    const r = real()
    // the folder of the film as a checkout of git, with a stand in for the word pin that does there what the
    // render's tool does: a plain git status. A tracked file was written at another hour than the index knows, so
    // a git status that may write reads the file again, finds it the same and writes the index anew.
    fs.writeFileSync(path.join(r.film, '.gitignore'), '/out/\n')
    fs.writeFileSync(path.join(r.film, 'tools', 'handoff.mjs'), PIN_WITH_STATUS)
    git(r.film, ['init', '--quiet'])
    git(r.film, ['config', 'core.autocrlf', 'false'])
    git(r.film, ['add', '.gitignore', 'tools/handoff.mjs', 'pin-answer.json'])
    git(r.film, ['-c', 'user.name=Some One', '-c', 'user.email=some.one@example.invalid', 'commit', '--quiet', '-m', 'the film'])
    const hour = new Date('2020-01-02T03:04:05Z')
    fs.utimesSync(path.join(r.film, 'pin-answer.json'), hour, hour)
    const index = path.join(r.film, '.git', 'index')
    const sha = () => createHash('sha256').update(fs.readFileSync(index)).digest('hex')
    const before = sha()
    const a = r.go([], r.line())
    expect(a.code).toBe(L.EXIT.DONE)
    expect(JSON.parse(a.last[1])).toMatchObject({ tool: 'film-parts', word: 'send', ok: true, way: 'done' })
    const afterSending = sha()
    // the same line again, and the receiver: nothing of it writes the index either
    expect(r.go([], r.line()).last).toEqual(a.last)
    const got = r.receive(JSON.parse(a.last[1]).manifestSha256, 1)
    expect(got.sums.code).toBe(L.EXIT.DONE)
    for (const [i, name] of NAMES.entries()) expect(got.bytes[i]?.equals(r.films.get(name) as Buffer)).toBe(true)
    // every look at the pin ran its git status with the switch of the launcher, and none of them wrote
    const saw = fs.readFileSync(path.join(r.dir, 'pin-saw.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
    expect(saw.length).toBeGreaterThan(0)
    for (const s of saw) expect(s).toEqual({ locks: '0', status: 0, said: '' })
    expect([afterSending, sha()]).toEqual([before, before])
    console.log(`MEASURED on ${process.platform}: SHA-256 of the index of the film's checkout before the sending ${before}, after it ${afterSending}, after the same line again and the receiver ${sha()}; ${saw.length} looks at the pin, each with GIT_OPTIONAL_LOCKS 0`)
    // the control: the same stand in, called as the sender calls it but without the switch, writes the index anew
    const env = { ...process.env }
    delete env.GIT_OPTIONAL_LOCKS
    const c = spawnSync(process.execPath, ['tools/handoff.mjs', 'pin', '--expect', PIN], { cwd: r.film, env, encoding: 'utf8' })
    expect(c.status).toBe(0)
    expect(sha()).not.toBe(before)
    console.log(`MEASURED on ${process.platform}: the control, the same look at the pin without the switch, left the index with SHA-256 ${sha()}`)
  })
})

describe('the launcher of the sending: no optional write of git below a call of the sender', () => {
  it('gives every call the environment of the launcher with GIT_OPTIONAL_LOCKS 0, whatever stood there', () => {
    expect(L.senderEnv({ PATH: 'x', Git_Optional_Locks: '1', GIT_OPTIONAL_LOCKS: '1', OTHER: 'kept' })).toEqual({ PATH: 'x', OTHER: 'kept', GIT_OPTIONAL_LOCKS: '0' })
    expect(L.senderEnv({})).toEqual({ GIT_OPTIONAL_LOCKS: '0' })
    expect(L.senderEnv().GIT_OPTIONAL_LOCKS).toBe('0')
    expect((L.senderEnv() as Record<string, string | undefined>).PATH).toBe(process.env.PATH)
  })

  it('a git status that the sender runs in a checkout does not write its index anew, where one without the launcher does', () => {
    const lay = () => {
      const r = room([])
      fs.writeFileSync(path.join(r.tools, 'film-parts.mjs'), SENDER_WITH_STATUS)
      git(r.film, ['init', '--quiet'])
      git(r.film, ['config', 'core.autocrlf', 'false'])
      git(r.film, ['add', 'kept.txt'])
      git(r.film, ['-c', 'user.name=Some One', '-c', 'user.email=some.one@example.invalid', 'commit', '--quiet', '-m', 'the film'])
      const hour = new Date('2020-01-02T03:04:05Z')
      fs.utimesSync(path.join(r.film, 'kept.txt'), hour, hour)
      const index = path.join(r.film, '.git', 'index')
      return { r, digest: L.senderDigest(r.tools) as string, sha: () => createHash('sha256').update(fs.readFileSync(index)).digest('hex') }
    }
    // the control: the stand in called without the launcher, with the switch in no shape
    const c = lay()
    const before = c.sha()
    const env = { ...process.env }
    delete env.GIT_OPTIONAL_LOCKS
    const plain = spawnSync(process.execPath, [path.join(c.r.tools, 'film-parts.mjs'), ...c.r.line], { env, encoding: 'utf8' })
    expect(JSON.parse(jsonOf(plain.stdout))).toMatchObject({ way: 'done', locks: null, status: 0, said: '' })
    expect(c.sha()).not.toBe(before)
    // through the launcher, also where the one who runs the line has set the switch the other way
    const t = lay()
    const old = t.sha()
    const p = spawnSync(process.execPath, lineOf(t.r, [], t.r.line, t.digest), { env: { ...process.env, GIT_OPTIONAL_LOCKS: '1' }, encoding: 'utf8', timeout: 100_000 })
    expect(p.status).toBe(L.EXIT.DONE)
    expect(JSON.parse(p.stdout.trimEnd().split('\n').slice(-2)[0])).toMatchObject({ way: 'done', locks: '0', status: 0, said: '' })
    expect(t.sha()).toBe(old)
  })
})

describe('the launcher of the sending: the look on Windows', () => {
  const shell = process.env.PROOF_POWERSHELL
  it.skipIf(!shell)('is one text of PowerShell without a fault of its grammar', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'send-films-look-'))
    roots.push(dir)
    const file = path.join(dir, 'look.ps1')
    fs.writeFileSync(file, L.watcherScript(4242, Date.now(), [{ pid: 77, started: '639000000000000000', name: 'git.exe' }]))
    const parse = path.join(dir, 'parse.ps1')
    fs.writeFileSync(parse, `$t = $null\n$e = $null\n[void][System.Management.Automation.Language.Parser]::ParseFile('${file}', [ref]$t, [ref]$e)\nforeach ($x in $e) { $x.Message }\nexit $e.Count\n`)
    const p = spawnSync(shell as string, ['-NoProfile', '-File', parse], { encoding: 'utf8', timeout: 100_000 })
    expect(p.stdout.trim()).toBe('')
    expect(p.status).toBe(0)
    expect(fs.readFileSync(file, 'utf8')).toContain('$known[77] = [long]639000000000000000')
  })
})

describe('the page SEND-THE-FILMS.md', () => {
  const page = fs.readFileSync(PAGE, 'utf8')
  const lineOfPage = (() => {
    const blocks = [...page.matchAll(/```powershell\n([\s\S]*?)\n```/g)].map((m) => m[1])
    return blocks.find((b) => b.includes('send-films.mjs run')) ?? ''
  })()

  it('carries the line of the sending: the launcher, the named sender, and after the two dashes the line of the guide', () => {
    expect(lineOfPage.split('\n')).toHaveLength(1)
    expect(lineOfPage.startsWith('node C:\\render\\snow-globe-4k\\send\\tools\\send-films.mjs run --sender-sha256 <the 64 characters> --most-places 0 -- send ')).toBe(true)
    const guide = fs.readFileSync(GUIDE, 'utf8')
    const ofGuide = [...guide.matchAll(/```powershell\n([\s\S]*?)\n```/g)].map((m) => m[1]).find((b) => b.includes('film-parts.mjs send')) as string
    // the line of the guide, word for word, from its word send on; the page adds one switch at its end, the minutes of a call
    const fromSend = ofGuide.slice(ofGuide.indexOf(' send ') + 1)
    expect(lineOfPage.slice(lineOfPage.indexOf(' -- ') + 4)).toBe(`${fromSend} --minutes 7`)
    expect(7 * 60 + 15).toBeLessThanOrEqual(L.BOUNDS.callSeconds)
  })

  it('names every bound with the number that the launcher holds', () => {
    const b = L.BOUNDS
    for (const words of [
      `${b.lineSeconds / 60} minutes (${b.lineSeconds * 1000} ms)`,
      `after ${b.pauseSeconds} seconds`,
      `after ${b.callSeconds} seconds`,
      `for ${b.treeSeconds} seconds`,
      `first ${b.startBySeconds} seconds`,
      `at most ${b.again} times`,
      `at most ${b.wait} times`,
      `at most ${b.places} new places of each kind`,
      `${b.roomMiB} MiB`,
      `${b.silentRunning} calls running without a line of JSON`,
      `${b.silentInAll} such calls in all`,
      `${b.lateRunning} calls running that the launcher ended at the time limit`,
      `${b.lateInAll} such calls in all`,
      `${b.held} calls of the launcher running`,
      `${b.hours} hours`,
    ])
      expect(page, words).toContain(words)
    for (const [name, code] of [['GOES ON', L.EXIT.GOES_ON], ['SENT', L.EXIT.DONE], ['STOPPED', L.EXIT.STOPPED]] as const) expect(page).toContain(`\`${name}\`, exit code ${code}`)
  })

  it('asks nobody to remove, move or rename anything, ties no code of the sender to a value, and keeps to plain words', () => {
    expect(page).toContain('Remove nothing, move nothing and rename nothing')
    // the page names the three exit codes of the launcher and no code of the sender
    expect(page).not.toMatch(/\bcode (3[19]|15|23|11|2)\b/)
    expect(page).not.toMatch(/[\u2014!]/)
  })

  it('has the PC run one line and no other, in the usual place alone, and nothing further at STOPPED', () => {
    // the line of the page makes no new place: each of the three ways that ask for one ends STOPPED on the PC
    expect(lineOfPage.split(' --most-places 0 ')).toHaveLength(2)
    expect(lineOfPage.indexOf(' --most-places 0 ')).toBeLessThan(lineOfPage.indexOf(' -- '))
    for (const words of [
      'Of the commit in `C:\\render\\snow-globe-4k\\send` you run the one line of this page and nothing else: no other tool of that folder, no test and no script.',
      '`new-clone`, `new-out`, `new-scratch`: `STOPPED`, because the line of this page carries `--most-places 0`.',
      'the line calls nothing more by itself, and you run nothing further.',
      'At `STOPPED` you run nothing further.',
      'Do not follow a printed line.',
      'such as one with the word `check` or the word `pin`',
      'Do not mend anything by hand: no file, no folder and no setting.',
      'Do not raise `--minutes`, and change no other number of the line',
      'gets `GIT_OPTIONAL_LOCKS=0` from the line itself',
    ])
      expect(page, words).toContain(words)
    // the page sends nobody to make a place by hand or by another line
    expect(page).not.toContain('the line makes a new one beside it by itself')
  })
})

describe('the hosted proof of the sending', () => {
  const rel = (...p: string[]) => fileURLToPath(new URL(`../${p.join('/')}`, import.meta.url))
  const read = (...p: string[]) => fs.readFileSync(rel(...p), 'utf8')
  const code = read('.github', 'workflows', 'handoff-proof.yml').split('\n').filter((l) => !/^\s*#/.test(l)).join('\n')
  const jobOf = (name: string, next: string) => code.slice(code.indexOf(`\n  ${name}:\n`), code.indexOf(`\n  ${next}:\n`))
  const send = jobOf('send', 'send-cases')
  const cases = jobOf('send-cases', 'render')
  const render = jobOf('render', 'verdicts')
  const flow = read('.github', 'handoff-proof', 'send.ps1')
  const renderFlow = read('.github', 'handoff-proof', 'render.ps1')
  const wanted = (job: string) => (/\n      PROOF_EXPECT: (.*)/.exec(job)?.[1] ?? '').split(',')

  it('runs the lines of the guide with the pin of the render in the folder of the film, then the page, and wants every line of both', () => {
    expect(send).toContain("\n    if: ${{ inputs.only == 'send' }}\n")
    expect(send).toContain('\n      PROOF_PIN: 49d65524465c41336350f00fb5a2e24700562e7c\n')
    expect(send).toContain('\n      PROOF_PARTS_BRANCH: rehearsal/654-parts-${{ github.run_number }}\n')
    expect(send).toContain('handoff-proof\\render.ps1"')
    expect(send).toContain('stage-zero-verdict.mjs" "$RUNNER_TEMP/proof-out" windows-send "$PROOF_EXPECT"')
    expect(renderFlow).toContain('if ($env:PROOF_PIN) { $Sha = $env:PROOF_PIN }')
    expect(renderFlow).toContain("if ($env:PROOF_SEND) {\n  . (Join-Path $Help 'send.ps1')\n}")
    const ran = [...new Set([...flow.matchAll(/\b(?:Line|Builder-Says|Pc-Says) ['"]([a-z0-9-]+)['"]/g)].map((m) => m[1]))]
    expect(ran).toEqual(['send-init', 'send-autocrlf', 'send-remote', 'send-sparse', 'builder-send-tools', 'wait-send-tools', 'send-tools-fetch', 'send-tools-checkout', 'say-sending-begins', 'send', 'say-sent', 'send-again'])
    expect(wanted(send)).toEqual([...wanted(render), ...ran])
  })

  it('gives the token of the run to the one step that sends, and the leave to write to that one job', () => {
    expect(send).toContain('\n    permissions:\n      contents: write\n')
    expect(send.match(/github\.token/g)).toHaveLength(1)
    expect(send).toContain('\n        env:\n          PROOF_TOKEN: ${{ github.token }}\n        run: ')
    expect(code.match(/github\.token|secrets\.|contents: write/g)).toHaveLength(2)
    expect(cases).not.toMatch(/token|TOKEN|permissions|contents: write|secrets/)
    // the token reaches git only after the render, right before the sending
    expect(flow.indexOf('$env:GH_TOKEN = $env:PROOF_TOKEN')).toBeGreaterThan(flow.indexOf("Line 'send-tools-checkout'"))
    expect(flow.indexOf('$env:GH_TOKEN = $env:PROOF_TOKEN')).toBeLessThan(flow.indexOf("Line 'send' "))
    expect(renderFlow).not.toMatch(/GH_TOKEN|PROOF_TOKEN/)
  })

  it('takes every line of Claude Code out of the text that gives it: the kickoff, the page of the channel, the page of the sending', () => {
    const asked = [...flow.matchAll(/Lines-Of \$(Readme|Page|NamedPage) '([^']+)' (\d+) (\d+)/g)].map((m) => `${m[1]}: ${m[2]} ${m[3]} ${m[4]}`)
    expect(asked).toEqual(['Readme: What you do on the kickoff alone 4 4', 'Page: When a Builder entry names a commit 3 2', 'NamedPage: The line 1 1'])
    const readme = read('tools', 'relay', 'README.md')
    const made = pick(readme, 'What you do on the kickoff alone', 4) as string[]
    expect(made).toHaveLength(4)
    for (const l of made) expect(l).toContain('C:\\render\\snow-globe-4k\\send')
    const filled = pick(readme, 'When a Builder entry names a commit', 3) as string[]
    expect(filled).toHaveLength(2)
    for (const l of filled) expect(l).toMatch(/^git -C C:\\render\\snow-globe-4k\\send (fetch|checkout) .*<the 40 characters>$/)
    const line = pick(read('SEND-THE-FILMS.md'), 'The line', 1) as string[]
    expect(line).toHaveLength(1)
    // the places that the flow fills or replaces stand in the line once each
    for (const part of ['<the 64 characters>', '<the 40 characters>', ' --branch film/4k-parts ', '--names "']) expect(line[0].split(part), part).toHaveLength(2)
    expect(flow).toContain("$TheLine = $PageLine.Replace('<the 64 characters>', $Named).Replace('<the 40 characters>', $Sha).Replace(' --branch film/4k-parts ', \" --branch $PartsBranch \")")
    // the entry names the page by its path and the sender by its 64 characters, and the flow reads both back out of the waiting line
    expect(flow).toContain('"SEND TOOLS $env:GITHUB_SHA"')
    expect(flow).toContain('The page to read there is $Send\\SEND-THE-FILMS.md, and the line of step 14 of the guide is not run. SENDER $Digest')
  })

  it('wants every case that the job of the cases runs, and the cases are those of the list', () => {
    const program = read('.github', 'handoff-proof', 'send-cases.mjs')
    const shell = read('.github', 'handoff-proof', 'send-cases.ps1')
    const rows = [...[...shell.matchAll(/\bLine '([a-z0-9-]+)'/g)].map((m) => m[1]), ...[...program.matchAll(/await run\('([a-z0-9-]+)'/g)].map((m) => m[1])]
    expect(new Set(rows).size).toBe(rows.length)
    expect([...wanted(cases)].sort()).toEqual([...rows].sort())
    for (const name of ['case-stop', 'case-no-json', 'case-new-clone-file', 'case-new-clone-mark', 'case-new-clone-stopped', 'case-wait', 'case-out-of-time', 'case-hard-end', 'case-index-kept']) expect(rows).toContain(name)
    expect(shell.trimEnd().split('\n').slice(-2)).toEqual(["Note 'the flow ran to its end'", 'exit 0'])
    expect(cases).toContain('stage-zero-verdict.mjs" "$RUNNER_TEMP/proof-out" windows-send-cases "$PROOF_EXPECT"')
  })

  it('is red where it failed: every job of Windows ends with a step of its own that fails unless the verdict is PASS, and the last job with one that fails where a job is red', () => {
    const jobs = { 'stage-zero': jobOf('stage-zero', 'send'), send, 'send-cases': cases, render }
    for (const [id, job] of Object.entries(jobs)) {
      const steps = job.split('\n      - name: ').slice(1)
      const last = steps[steps.length - 1]
      expect(last, id).toMatch(/^the job is red unless its verdict is PASS\n        if: always\(\)\n        shell: bash\n        run: node "\$GITHUB_WORKSPACE\/_proof\/\.github\/handoff-proof\/red-unless-pass\.mjs" "\$RUNNER_TEMP\/proof-out"\s*$/)
      expect(last, id).not.toContain('continue-on-error')
      // every step before it goes on after a failure, so that the verdict and the reports are written
      for (const step of steps.slice(0, -1)) expect(step, `${id}: ${step.split('\n')[0]}`).toContain('\n        continue-on-error: true\n')
    }
    const table = code.slice(code.indexOf('\n  verdicts:\n'))
    expect(table).toContain('\n    needs: [stage-zero, send, send-cases, render]\n    if: always()\n')
    const steps = table.split('\n      - name: ').slice(1)
    const last = steps[steps.length - 1]
    expect(last).toMatch(/^the run is red where a job is red\n        if: always\(\)\n/)
    expect(last).not.toContain('continue-on-error')
    expect(last).toContain("\n          PROOF_RESULTS: ${{ join(needs.*.result, ',') }}\n")
    expect(last).toContain('*,failure,*|*,cancelled,*) echo "a job is red or was cancelled: the run is red"; exit 1 ;;')

    // the step itself: PASS is 0; FAIL, no line VERDICT and no file are 1
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'red-unless-'))
    roots.push(tmp)
    const helper = rel('.github', 'handoff-proof', 'red-unless-pass.mjs')
    const ends = (text: string | null) => {
      const dir = fs.mkdtempSync(path.join(tmp, 'job-'))
      if (text !== null) fs.writeFileSync(path.join(dir, 'verdict.txt'), text)
      const r = spawnSync(process.execPath, [helper, dir], { encoding: 'utf8' })
      return { code: r.status, said: r.stdout.trim().split('\n') }
    }
    expect(ends('===== VERDICT of a job =====\nVERDICT: PASS, MEASURED 11 lines ran as wanted\n===== END =====\n')).toEqual({ code: 0, said: ['VERDICT: PASS, MEASURED 11 lines ran as wanted'] })
    expect(ends('===== VERDICT of a job =====\r\nVERDICT: PASS, MEASURED 2 lines ran as wanted\r\n')).toEqual({ code: 0, said: ['VERDICT: PASS, MEASURED 2 lines ran as wanted'] })
    expect(ends('VERDICT: FAIL, MEASURED 1 problem:\n  the line send\n')).toEqual({ code: 1, said: ['VERDICT: FAIL, MEASURED 1 problem:', 'the verdict is not PASS: the job is red'] })
    expect(ends('  VERDICT: PASS in a line that does not begin with it\n').code).toBe(1)
    expect(ends('nothing of the kind\n').code).toBe(1)
    expect(ends(null).code).toBe(1)
  })

  it.skipIf(!process.env.PROOF_POWERSHELL)('is PowerShell without a fault of its grammar, both flows', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'send-flow-'))
    roots.push(tmp)
    const parse = path.join(tmp, 'parse.ps1')
    fs.writeFileSync(parse, "param([string]$File)\n$errors = $null\n$tokens = $null\n[void][System.Management.Automation.Language.Parser]::ParseFile($File, [ref]$tokens, [ref]$errors)\nif ($errors.Count) { foreach ($e in $errors) { \"$($e.Extent.StartLineNumber): $($e.Message)\" }; exit 1 } else { 'no error' }\n")
    for (const f of ['send.ps1', 'send-cases.ps1']) {
      const r = spawnSync(process.env.PROOF_POWERSHELL as string, ['-NoProfile', '-File', parse, rel('.github', 'handoff-proof', f)], { encoding: 'utf8' })
      expect(r.stdout.trim(), f).toBe('no error')
    }
  })
})
