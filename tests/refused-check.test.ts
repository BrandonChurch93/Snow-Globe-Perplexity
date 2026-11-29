import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterAll, describe, expect, it } from 'vitest'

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
  const listing = (root: string): string[] => {
    const out: string[] = []
    const walk = (dir: string): void => {
      for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
        const at = path.join(dir, e.name)
        const full = path.join(root, at)
        if (e.isSymbolicLink()) out.push(`${at} -> ${fs.readlinkSync(full)}`)
        else if (e.isDirectory()) {
          out.push(`${at}/`)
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
  const run = (root: string, args: string[]): { status: number | null; out: string[]; err: string[] } => {
    const r = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8' })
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
})
