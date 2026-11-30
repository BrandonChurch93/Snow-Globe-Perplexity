import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

// Order 365, ruling A: a refused check writes nothing. The hold of the saved cut (tools/lib/cutcheck.mjs) and the hold
// of a pack's timing (tools/lib/packcheck.mjs) ask the source a question. They used to load it with the page's Vite
// config, whose plugin writes public/assets/index.json when it starts, so a run that was refused had written to the
// tree first. Both now load the source alone (tools/lib/source.mjs).
//
// Each test runs a tool's own command line in a tree of its own, made here without git: the tools, the source, the
// config, the cut and the pack are copies, public/assets is the repo's files without the index, the approved images are
// there because the page's config asks for them (so the page's config would load here, and write its index, if a check
// loaded it), and node_modules is a folder of links to the repo's packages, so that anything a tool writes under
// node_modules is seen in the tree too.
// The tools find their root from their own place, so the copy is its own root and the repo is not touched. A listing
// of every path of the tree (its kind, its size, its time of modification and its sha256) is taken before and after.
describe('a refused check writes nothing (order 365, A)', () => {
  const repo = process.cwd()
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'refused-check-'))
  afterAll(() => fs.rmSync(base, { recursive: true, force: true }))
  const INDEX = path.join('public', 'assets', 'index.json')

  const link = (from: string, to: string): void => {
    try {
      fs.linkSync(from, to)
    } catch {
      fs.copyFileSync(from, to)
    }
  }
  const tree = (name: string): string => {
    const root = path.join(base, name)
    fs.mkdirSync(root)
    for (const d of ['tools', 'src', 'config', 'cut', path.join('public', 'opening')]) fs.cpSync(path.join(repo, d), path.join(root, d), { recursive: true })
    for (const f of ['package.json', 'package-lock.json', 'vite.config.ts', 'tsconfig.json']) fs.copyFileSync(path.join(repo, f), path.join(root, f))
    const walk = (dir: string): void => {
      fs.mkdirSync(path.join(root, dir), { recursive: true })
      for (const e of fs.readdirSync(path.join(repo, dir), { withFileTypes: true })) {
        const at = path.join(dir, e.name)
        if (e.isDirectory()) walk(at)
        else if (at !== INDEX) link(path.join(repo, at), path.join(root, at))
      }
    }
    walk(path.join('public', 'assets'))
    walk(path.join('references', 'approved'))
    fs.mkdirSync(path.join(root, 'node_modules'))
    for (const e of fs.readdirSync(path.join(repo, 'node_modules'))) if (!e.startsWith('.')) fs.symlinkSync(path.join(repo, 'node_modules', e), path.join(root, 'node_modules', e))
    return root
  }
  // Every path of a tree: a folder, a link (and where it points), or a file with its size, its time and its sha256.
  // With `times` a folder is listed with its own time of modification too, which moves when a path in it comes or goes.
  const listing = (root: string, times = false): string[] => {
    const out: string[] = []
    const walk = (dir: string): void => {
      for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const at = path.join(dir, e.name)
        const full = path.join(root, at)
        if (e.isSymbolicLink()) out.push(`${at} -> ${fs.readlinkSync(full)}`)
        else if (e.isDirectory()) {
          out.push(times ? `${at}/ ${fs.statSync(full).mtimeMs}` : `${at}/`)
          walk(at)
        } else {
          const st = fs.statSync(full)
          out.push(`${at} ${st.size} ${st.mtimeMs} ${crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')}`)
        }
      }
    }
    walk('')
    return out
  }
  const run = (root: string, args: string[], env: Record<string, string> = {}): { status: number | null; out: string[]; err: string[] } => {
    const r = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } })
    const lines = (s: string): string[] => s.split('\n').filter((l) => l !== '')
    return { status: r.status, out: lines(r.stdout), err: lines(r.stderr) }
  }
  type Saved = { opening: { cues: { cue: string; frame: number; class: string; file: string }[] } }
  type Manifest = { states: { typed: number }[] }

  it("the mix's command line with a stale key and no index exits 1 with its one line, and no path of the tree changed", () => {
    const root = tree('mix')
    const file = path.join(root, 'cut', 'CUTLIST.json')
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as Saved
    const key = saved.opening.cues.filter((c) => c.cue === 'key-tap')[6]!
    const was = key.frame
    key.frame = was + 1
    fs.writeFileSync(file, JSON.stringify(saved))
    expect(fs.existsSync(path.join(root, INDEX))).toBe(false)
    const before = listing(root)
    const r = run(root, [path.join('tools', 'mix.mjs'), '--final', '--candidate', 'blockout'])
    expect(r.status).toBe(1)
    expect(r.out).toEqual([])
    expect(r.err).toEqual([`cut/CUTLIST.json is not the cut of this config: key 7 of the opening is on frame ${was + 1}, class ${key.class}, file ${key.file} in the saved cut, and on frame ${was}, class ${key.class}, file ${key.file} in the cut the config gives. Run npm run cut, then mix again. Nothing was read, drawn or written.`])
    expect(fs.existsSync(path.join(root, INDEX))).toBe(false)
    expect(listing(root)).toEqual(before)
    expect(before.length).toBeGreaterThan(300)
  }, 120_000)

  // Order 446, on decision 437. The hold is one function for its three callers: the mix, the film and the master. The
  // mix lays a tick on each frame on which a build step ticks off, and reads those frames from the saved cut:
  // `opening.steps` from the second on, then `opening.lastDone`. The case the reviewer of order 444 measured, the saved
  // `opening.lastDone` alone moved from 714 to 720, goes here through the command line of each caller in one tree with
  // no index: an exit code of 1, the hold's one line, and every path of the tree as it was, its time and the time of
  // every folder too. The mix and the film say nothing else; the master says its limits on the way in, as it does
  // before the pack check's line, and the refusal is its one last line.
  it("the mix's, the film's and the master's command lines with a saved cut whose last check mark is six frames late exit 1 with the hold's one line, and no path of the tree changed", () => {
    const root = tree('last-done')
    const file = path.join(root, 'cut', 'CUTLIST.json')
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as { opening: { lastDone: number } }
    expect(saved.opening.lastDone).toBe(714)
    saved.opening.lastDone = 720
    fs.writeFileSync(file, JSON.stringify(saved))
    const LINE = 'cut/CUTLIST.json is not the cut of this config: the last check mark of the build steps (opening.lastDone) is on frame 720 in the saved cut, and on frame 714 in the cut the config gives. Run npm run cut, then mix again. Nothing was read, drawn or written.'
    expect(fs.existsSync(path.join(root, INDEX))).toBe(false)
    const before = listing(root, true)
    expect(before.length).toBeGreaterThan(300)
    for (const tool of [
      [path.join('tools', 'mix.mjs'), '--final', '--candidate', 'blockout'],
      [path.join('tools', 'film.mjs'), '--which', 'a'],
    ]) {
      const r = run(root, tool)
      expect(r.err, tool[0]).toEqual([LINE])
      expect(r.out, tool[0]).toEqual([])
      expect(r.status, tool[0]).toBe(1)
      expect(listing(root, true), tool[0]).toEqual(before)
    }
    const r = run(root, [path.join('tools', 'master.mjs'), '--what', 'opening', '--format', 'hd'], { GIT_CEILING_DIRECTORIES: base })
    const said = [...r.out, ...r.err]
    expect(said.filter((l) => l.startsWith('master: '))).toEqual([`master: ${LINE}`])
    expect(said.at(-1)).toBe(`master: ${LINE}`)
    expect(r.status).toBe(1)
    expect(fs.existsSync(path.join(root, INDEX))).toBe(false)
    expect(listing(root, true)).toEqual(before)
  }, 120_000)

  it("the master's command line with a pack of another timing and no index exits 1 with the pack check's one line, and no path of the tree changed", () => {
    const root = tree('pack')
    // The committed pack with key 12 one frame late: the count and the rate are the film's, so only the timing tells.
    const file = path.join(root, 'public', 'opening', 'manifest.json')
    const m = JSON.parse(fs.readFileSync(file, 'utf8')) as Manifest
    const plan = JSON.parse(fs.readFileSync(path.join(root, 'cut', 'CUTLIST.json'), 'utf8')) as { opening: { keyTaps: number[] } }
    const frame = plan.opening.keyTaps[11]!
    m.states[frame]!.typed = 11
    fs.writeFileSync(file, JSON.stringify(m))
    expect(fs.existsSync(path.join(root, INDEX))).toBe(false)
    const before = listing(root)
    const r = run(root, [path.join('tools', 'master.mjs'), '--what', 'opening', '--format', 'hd', '--pack', path.join(root, 'public', 'opening')])
    expect(r.status).toBe(1)
    // The master says its limits and what it is about to draw on the way in; the refusal is its one last line.
    const said = [...r.out, ...r.err]
    expect(said.filter((l) => l.startsWith('master: '))).toEqual([`master: the opening pack was drawn for another timing: on frame ${frame} the pack shows characters typed 11, and the film's opening has characters typed 12 there. Make it again with npm run opening.`])
    expect(said.at(-1)).toMatch(/^master: the opening pack was drawn for another timing/)
    expect(fs.existsSync(path.join(root, INDEX))).toBe(false)
    expect(listing(root)).toEqual(before)
  }, 120_000)

  it('the two checks that pass write nothing either: with no index, the cut and the pack are held and the tree is as it was', () => {
    const root = tree('pass')
    const before = listing(root)
    const code = [
      "import { holdSavedCut } from './tools/lib/cutcheck.mjs'",
      "import { holdPackTiming } from './tools/lib/packcheck.mjs'",
      'const cut = await holdSavedCut()',
      "await holdPackTiming('public/opening')",
      "console.log('held ' + cut.opening.cues.length)",
    ].join('\n')
    const r = run(root, ['--input-type=module', '-e', code])
    expect(r.err).toEqual([])
    expect(r.out).toEqual(['held 88'])
    expect(r.status).toBe(0)
    expect(fs.existsSync(path.join(root, INDEX))).toBe(false)
    expect(listing(root)).toEqual(before)
  }, 120_000)

  // Order 370, ruling 1: a refused pack removes nothing. The master used to open the opening's pack only where it made
  // its source, after it had swept the frames on disk whose key was another's and, with --ship, after it had prepared
  // the clone it ships from. So a pack that was refused had already cost the PNGs in the work folder. Now the whole
  // block that opens the pack (what the reader itself refuses, the rate, the size, the count, then the timing) stands
  // before the sweep, before the ship's preparation and before any line of what is on disk.
  // The work folder is seeded with a chunk's folder of frames (its frames.json, one PNG and its side file) whose key is
  // not this run's, so a sweep would take it away; the out folder with the files of a finished chunk. After each refusal
  // every path of the tree is what it was: its size, its sha256, its time, and the time of every folder.
  describe('a refused pack removes nothing (order 370, ruling 1)', () => {
    let root = ''
    let total = 0
    let keyFrame = 0
    const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64')
    const work = (): string => path.join(root, 'out', 'work', 'master', 'test', 'opening')
    const frames = (): string => path.join(work(), 'frames-000030-000059')
    const kept = (): string => path.join(work(), 'frames-000060-000089')
    const chunk = (): string => path.join(root, 'out', 'master', 'test', 'opening')
    // Four ranges of 30 frames: 0 to 29 is a finished chunk; 30 to 59 has a PNG under a key that is not this run's (a
    // sweep takes that folder away); 60 to 89 has a PNG under this run's own key (a run that goes on keeps it); and 90
    // to 119 has nothing on disk (a run that goes on writes its key there first).
    const seed = (): void => {
      fs.rmSync(path.join(root, 'out'), { recursive: true, force: true })
      const key = { what: 'opening', engineHash: '', samples: 0, motion: null, format: 'hd', width: 1920, height: 1080, renderer: 'pack', calibration: null }
      for (const [dir, first, k] of [
        [frames(), 30, { ...key, format: 'uhd', width: 3840, height: 2160 }],
        [kept(), 60, key],
      ] as const) {
        const name = String(first).padStart(6, '0')
        fs.mkdirSync(dir, { recursive: true })
        fs.writeFileSync(path.join(dir, 'frames.json'), JSON.stringify(k))
        fs.writeFileSync(path.join(dir, `${name}.png`), PNG)
        fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify({ index: first, seconds: 0.01, sha256: crypto.createHash('sha256').update(PNG).digest('hex'), mean: 0, flat: false }))
      }
      fs.mkdirSync(chunk(), { recursive: true })
      fs.writeFileSync(path.join(chunk(), 'opening-000000-000029.mp4'), 'the picture of a finished chunk')
      fs.writeFileSync(path.join(chunk(), 'opening-000000-000029.json'), JSON.stringify({ what: 'opening', first: 0, last: 29, bytes: 31 }))
      fs.writeFileSync(path.join(chunk(), 'opening-000000-000029.jpg'), 'its look')
    }
    type Pack = Manifest & { fps: number; width: number; height: number; frameCount: number; frames: number[] }
    const pack = (name: string, change: ((m: Pack) => void) | string): string => {
      const dir = path.join(root, 'packs', name)
      fs.mkdirSync(dir, { recursive: true })
      link(path.join(root, 'public', 'opening', 'opening.bin'), path.join(dir, 'opening.bin'))
      const m = JSON.parse(fs.readFileSync(path.join(root, 'public', 'opening', 'manifest.json'), 'utf8')) as Pack
      if (typeof change !== 'string') change(m)
      fs.writeFileSync(path.join(dir, 'manifest.json'), typeof change === 'string' ? change : JSON.stringify(m))
      return dir
    }
    const master = (dir: string, more: string[] = []): { status: number | null; said: string[] } => {
      const r = run(root, [path.join('tools', 'master.mjs'), '--what', 'opening', '--format', 'hd', '--chunk', '30', '--first', '0', '--last', '119', '--pack', dir, ...more], { GIT_CEILING_DIRECTORIES: base })
      return { status: r.status, said: [...r.out, ...r.err] }
    }
    // One refusal: the line, and the tree as it was. Nothing of what is on disk is said before it either.
    const refusedWith = (dir: string, line: string, more: string[] = []): void => {
      seed()
      const before = listing(root, true)
      expect(before.filter((l) => l.startsWith(path.join('out', '')) && !l.includes('/ ')).length).toBe(9)
      const r = master(dir, more)
      expect(r.status).toBe(1)
      // Nothing removed and nothing written: every PNG, its key (frames.json), its folder and the time of each are as
      // they were, and no key stands in a range that had none (0 to 29, which is finished, and 90 to 119).
      expect(listing(root, true)).toEqual(before)
      expect(fs.existsSync(path.join(frames(), '000030.png'))).toBe(true)
      expect(fs.existsSync(path.join(kept(), '000060.png'))).toBe(true)
      expect(fs.readdirSync(work()).sort()).toEqual(['frames-000030-000059', 'frames-000060-000089'])
      expect(fs.existsSync(path.join(root, 'out', 'work', 'master', 'ship'))).toBe(false)
      expect(r.said.filter((l) => l.startsWith('master: '))).toEqual([line])
      expect(r.said.at(-1)).toBe(line)
      expect(r.said.filter((l) => /finished|to render|on disk|drawn again/.test(l))).toEqual([])
    }

    beforeAll(() => {
      root = tree('held-pack')
      const plan = JSON.parse(fs.readFileSync(path.join(root, 'cut', 'CUTLIST.json'), 'utf8')) as { opening: { frameCount: number; keyTaps: number[] } }
      total = plan.opening.frameCount
      keyFrame = plan.opening.keyTaps[11]!
    }, 120_000)

    it('a pack of another timing', () => {
      const dir = pack('timing', (m) => void (m.states[keyFrame]!.typed = 11))
      refusedWith(dir, `master: the opening pack was drawn for another timing: on frame ${keyFrame} the pack shows characters typed 11, and the film's opening has characters typed 12 there. Make it again with npm run opening.`)
    }, 120_000)

    it('a pack of another count', () => {
      const dir = pack('count', (m) => {
        m.frames.pop()
        m.states.pop()
        m.frameCount -= 1
      })
      refusedWith(dir, `master: the opening pack holds ${total - 1} frames, cut/CUTLIST.json holds ${total} for the opening`)
    }, 120_000)

    it('a pack of another size', () => {
      const dir = pack('size', (m) => void (m.width -= 2))
      refusedWith(dir, 'master: the opening pack is 1918 x 1080, the master is 1920 x 1080')
    }, 120_000)

    it('a pack of another rate', () => {
      const dir = pack('rate', (m) => void (m.fps = 59))
      refusedWith(dir, 'master: the opening pack is at 59 frames a second, the master is at 60')
    }, 120_000)

    it('a pack its own reader refuses', () => {
      const dir = pack('damaged', '{ "version": ')
      refusedWith(dir, "master: the opening pack's manifest is not JSON")
    }, 120_000)

    // A worker that is started by hand (--worker 0) holds no saved cut and says no line of what is on disk, and it
    // sweeps and writes a key as a direct run does. It opens and holds the pack first too.
    it('an explicit --worker with a pack of another timing', () => {
      const dir = pack('timing-worker', (m) => void (m.states[keyFrame]!.typed = 11))
      refusedWith(dir, `master: the opening pack was drawn for another timing: on frame ${keyFrame} the pack shows characters typed 11, and the film's opening has characters typed 12 there. Make it again with npm run opening.`, ['--worker', '0'])
    }, 120_000)

    it('an explicit --worker with a pack of another size', () => {
      const dir = pack('size-worker', (m) => void (m.width -= 2))
      refusedWith(dir, 'master: the opening pack is 1918 x 1080, the master is 1920 x 1080', ['--worker', '0'])
    }, 120_000)

    // The ship's preparation makes a clone of its own under out/work/master/ship (git init, a remote, the name and the
    // e-mail) before it asks anything of the remote, and then fetches, checks out and pushes the finished chunks. This
    // tree is no clone and has no remote, so the old order stopped at the question of whose name a commit would carry,
    // with that clone already made. Now the pack is refused before the shipper exists.
    it('with --ship, a refused pack is refused before the clone to ship from is made', () => {
      const dir = pack('timing-ship', (m) => void (m.states[keyFrame]!.typed = 11))
      refusedWith(dir, `master: the opening pack was drawn for another timing: on frame ${keyFrame} the pack shows characters typed 11, and the film's opening has characters typed 12 there. Make it again with npm run opening.`, ['--ship', 'chunks/refused-pack-test'])
    }, 120_000)

    it('the order of the calls in the tool: the pack is opened once and held before the sweep, the ship and the first line of the run', () => {
      const tool = fs.readFileSync(path.join(repo, 'tools', 'master.mjs'), 'utf8')
      const render = tool.slice(tool.indexOf('async function render() {'), tool.indexOf('function printOutbox('))
      const hold = render.indexOf('if (!ctx.engine) ctx.openedPack = await openHeldPack(ctx)')
      expect(hold).toBeGreaterThan(-1)
      for (const later of ['stillToDo(', 'dropStaleFrames(', 'new Shipper(', 'identityProblem(', 'shipper.prepare()', 'say(', 'lazySource(', 'withWorkers(']) {
        expect(render.indexOf(later), later).toBeGreaterThan(hold)
      }
      // Opened in one place, which is the block that holds it; the source takes that pack and opens none.
      expect(tool.split('await openingPack(').length - 1).toBe(1)
      expect(tool.split('openHeldPack(').length - 1).toBe(2)
      const source = tool.slice(tool.indexOf('async function source(ctx, lock) {'), tool.indexOf('function lazySource('))
      expect(source).toContain('const pack = ctx.openedPack')
      expect(source).not.toContain('openingPack(')
      expect(source).not.toContain('holdPackTiming(')
      const block = tool.slice(tool.indexOf('async function openHeldPack(ctx) {'), tool.indexOf('async function source(ctx, lock) {'))
      for (const part of ['await openingPack(packDir)', 'pack.fps !== FPS', 'pack.width !== ctx.format.width', 'pack.frameCount !== ctx.total', 'await holdPackTiming(pack)']) expect(block, part).toContain(part)
    })
  })

  // Order 453, on the reviewer's words about order 446 (its SHOULD 3). The hold of the saved cut was left out of every
  // run of the master that named a stand-in or a worker, and the local render never held it. The leave was meant for
  // the drawing of frames, which a stand-in of the tests and a worker of a held run do; --encode and --hd lay the
  // film's sound under the picture and now hold the cut always. The case is the one of order 444 again: the saved
  // `opening.lastDone` alone, 714 made 720, in a tree with no index.
  const LATE = 'cut/CUTLIST.json is not the cut of this config: the last check mark of the build steps (opening.lastDone) is on frame 720 in the saved cut, and on frame 714 in the cut the config gives. Run npm run cut, then mix again. Nothing was read, drawn or written.'
  const late = (root: string): { file: string; good: Buffer } => {
    const file = path.join(root, 'cut', 'CUTLIST.json')
    const good = fs.readFileSync(file)
    const saved = JSON.parse(good.toString('utf8')) as { opening: { lastDone: number } }
    expect(saved.opening.lastDone).toBe(714)
    saved.opening.lastDone = 720
    fs.writeFileSync(file, JSON.stringify(saved))
    return { file, good }
  }

  it("the master's --encode and --hd with a stand-in or a worker named hold the saved cut all the same: an exit code of 1, the hold's one line, and no path of the tree changed (order 453)", () => {
    const root = tree('laid-under')
    const { file, good } = late(root)
    expect(fs.existsSync(path.join(root, INDEX))).toBe(false)
    const before = listing(root, true)
    expect(before.length).toBeGreaterThan(300)
    const lines: string[][] = [
      ['--encode', 'film-b', '--stand-in', path.join(root, 'stand-in')],
      ['--encode', 'film-a', '--worker', '1'],
      ['--hd', 'film-b', '--stand-in', path.join(root, 'stand-in')],
      ['--hd', 'film-a', '--worker', '1'],
    ]
    for (const typed of lines) {
      const r = run(root, [path.join('tools', 'master.mjs'), ...typed], { GIT_CEILING_DIRECTORIES: base })
      const said = [...r.out, ...r.err]
      expect(said.filter((l) => l.startsWith('master: ')), typed.join(' ')).toEqual([`master: ${LATE}`])
      expect(said.at(-1), typed.join(' ')).toBe(`master: ${LATE}`)
      expect(r.status, typed.join(' ')).toBe(1)
      expect(listing(root, true), typed.join(' ')).toEqual(before)
    }
    expect(fs.existsSync(path.join(root, INDEX))).toBe(false)
    // With the cut the source gives the same command lines go past the hold, and each stops on what it lacks here.
    fs.writeFileSync(file, good)
    for (const typed of lines) {
      const r = run(root, [path.join('tools', 'master.mjs'), ...typed], { GIT_CEILING_DIRECTORIES: base })
      const said = [...r.out, ...r.err]
      expect(said.some((l) => l.includes('is not the cut of this config')), typed.join(' ')).toBe(false)
      expect(said.join('\n'), typed.join(' ')).toMatch(typed[0] === '--hd' ? /is not here\. Encode it first/ : /cannot be encoded/)
      expect(r.status, typed.join(' ')).toBe(1)
    }
  }, 120_000)

  // The local render lays audio/final/film-b.wav or film-a.wav under the picture it joins, and the proof lays film B's.
  // A file stands here where the tool makes its work folder, so a run that goes past the hold stops at once and
  // loudly: the hold comes before the folder, before a browser and before a frame.
  it("the local render holds the saved cut before it makes its folder wherever a film's sound can be laid: an exit code of 1, the hold's one line, and no path of the tree changed (order 453)", () => {
    const root = tree('local-render')
    const { file, good } = late(root)
    fs.writeFileSync(path.join(root, 'out'), 'a file where the work folder would be made\n')
    expect(fs.existsSync(path.join(root, INDEX))).toBe(false)
    const before = listing(root, true)
    const tool = path.join('tools', 'render-local.mjs')
    for (const typed of [['--what', 'film-b', '--test', '--rehearse'], ['--what', 'film-a', '--test', '--rehearse'], ['--what', 'film-b', '--go', '--rehearse'], ['--what', 'film-a', '--go'], ['--proof']]) {
      const r = run(root, [tool, ...typed])
      expect(r.err, typed.join(' ')).toEqual([LATE])
      expect(r.out, typed.join(' ')).toEqual([])
      expect(r.status, typed.join(' ')).toBe(1)
      expect(listing(root, true), typed.join(' ')).toEqual(before)
    }
    expect(fs.existsSync(path.join(root, INDEX))).toBe(false)
    const past = (typed: string[]): void => {
      const r = run(root, [tool, ...typed])
      const said = [...r.out, ...r.err].join('\n')
      expect(said, typed.join(' ')).not.toContain('is not the cut of this config')
      expect(said, typed.join(' ')).toMatch(/ENOTDIR|EEXIST/)
      expect(r.status, typed.join(' ')).not.toBe(0)
    }
    // The card loop has no sound of the film under it: it is not held, and goes on to its folder with the late cut.
    past(['--what', 'loop', '--test', '--rehearse'])
    // And with the cut the source gives a film's run goes past the hold to its folder too.
    fs.writeFileSync(file, good)
    past(['--what', 'film-b', '--test', '--rehearse'])
  }, 120_000)

  // Order 370, ruling 6: the candidate mix writes its line of the ledger under the final mix's lock. Its command line
  // beside a lock that is held (the record names this process, which runs) stops before a sound is read.
  it("the candidate mix's command line under a held lock of the final mix exits 1 with one line, and no path of the tree changed", () => {
    const root = tree('candidate')
    const final = path.join(root, 'audio', 'final')
    fs.mkdirSync(final, { recursive: true })
    fs.writeFileSync(path.join(root, 'audio', 'RECORDS.json'), '{ "version": 1, "takes": [], "kept": [], "pack": null, "mixes": {} }\n')
    const since = '2026-11-29T00:00:00.000Z'
    fs.writeFileSync(path.join(final, 'final-mix.lock'), `${JSON.stringify({ pid: process.pid, start: null, host: os.hostname(), since })}\n`)
    const before = listing(root, true)
    const r = run(root, [path.join('tools', 'mix.mjs'), '--candidate', 'blockout'])
    expect(r.status).toBe(1)
    expect(r.out).toEqual([])
    expect(r.err).toEqual([`the mix is refused: another final mix holds audio/final/final-mix.lock (process ${process.pid} on this machine, since ${since}), so this run mixed and wrote nothing; if that run is gone, take that file away and run the mix again. Nothing in audio/mix/ and no record was replaced.`])
    expect(listing(root, true)).toEqual(before)
    expect(fs.existsSync(path.join(root, 'audio', 'mix'))).toBe(false)
  }, 120_000)
})
