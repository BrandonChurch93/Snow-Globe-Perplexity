// @vitest-environment node
// The kickoff's commit is run on the PC in a folder that holds no node_modules: one commit fetched, nothing installed.
// So the channel's tool and the first doctor, and every file they reach, import node's own modules and nothing else.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterAll, describe, expect, it } from 'vitest'

const SPEC = /(?:^|\n)\s*(?:import|export)\s[^'"\n]*?from\s*['"]([^'"]+)['"]|(?:^|\n)\s*import\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]\s*\)/g

function reach(entry: string) {
  const seen = new Map<string, string[]>()
  const walk = (file: string) => {
    if (seen.has(file)) return
    const outside: string[] = []
    seen.set(file, outside)
    const text = fs.readFileSync(file, 'utf8')
    for (const m of text.matchAll(SPEC)) {
      const spec = m[1] ?? m[2] ?? m[3]
      if (spec.startsWith('.')) walk(path.resolve(path.dirname(file), spec))
      else if (!spec.startsWith('node:')) outside.push(spec)
    }
  }
  walk(path.resolve(entry))
  return seen
}

describe('what runs of the kickoff\'s commit needs no installed package', () => {
  const entries = ['tools/relay-doctor.mjs', 'tools/relay.mjs', 'tools/relay/stand-in.mjs'].filter((f) => fs.existsSync(f))

  it('finds the first doctor, and the channel\'s tool once it is there', () => {
    expect(entries).toContain('tools/relay-doctor.mjs')
  })

  it.each(entries)('%s and every file it reaches import node\'s own modules alone', (entry) => {
    const seen = reach(entry)
    expect(seen.size).toBeGreaterThan(0)
    const outside = [...seen].filter(([, specs]) => specs.length).map(([file, specs]) => `${path.relative('.', file)}: ${specs.join(', ')}`)
    expect(outside).toEqual([])
    const overLines = [...seen.keys()].filter((file) => /(?:^|\n)\s*(?:import|export)\s*\{[^}'"]*\n/.test(fs.readFileSync(file, 'utf8'))).map((file) => path.relative('.', file))
    expect(overLines, 'an import over several lines is not read by this test').toEqual([])
  })

  it.each(entries)('%s reaches no file outside tools, the one folder the PC fetches for the channel', (entry) => {
    const outside = [...reach(entry).keys()].map((file) => path.relative('.', file).split(path.sep).join('/')).filter((file) => !file.startsWith('tools/'))
    expect(outside).toEqual([])
  })

  it('reads the forms an import can take', () => {
    const text = [`import a from 'node:fs'`, `import { b } from "./b.mjs"`, `export { c } from './c.mjs'`, `import './d.mjs'`, `const e = await import('pkg')`, `// import x from 'not-a-line'`].join('\n')
    expect([...text.matchAll(SPEC)].map((m) => m[1] ?? m[2] ?? m[3])).toEqual(['node:fs', './b.mjs', './c.mjs', './d.mjs', 'pkg'])
  })
})

describe('the folder tools alone, as the PC holds it beside the channel', () => {
  const thin = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-thin-'))
  fs.cpSync('tools', path.join(thin, 'tools'), { recursive: true })
  afterAll(() => fs.rmSync(thin, { recursive: true, force: true }))
  const run = (args: string[]) => {
    const r = spawnSync(process.execPath, args, { cwd: os.tmpdir(), encoding: 'utf8', timeout: 120000 })
    const lines = `${r.stdout}`.split(/\r?\n/).filter(Boolean)
    return { code: r.status, lines, last: lines.at(-1) ?? '', err: `${r.stderr}` }
  }

  it('runs the channel\'s tool: one line for a switch that is missing, one FAIL line for a folder that is no clone', () => {
    const tool = path.join(thin, 'tools', 'relay.mjs')
    const missing = run([tool, 'pc-say', '--clone', path.join(thin, 'none')])
    expect([missing.code, missing.lines, missing.err]).toEqual([2, ['relay.mjs pc-say takes --clone <channel clone> --text <file> [--files <path,path>]; --text is missing'], ''])
    fs.writeFileSync(path.join(thin, 'entry.txt'), 'KICKOFF TAKEN.\n')
    const none = run([tool, 'pc-say', '--clone', path.join(thin, 'none'), '--text', path.join(thin, 'entry.txt')])
    expect([none.code, none.lines.length, none.err]).toEqual([1, 1, ''])
    expect(none.last).toMatch(/^FAIL: .*none is no clone of the channel: it holds no \.git$/)
    const wait = run([tool, 'wait', '--clone', path.join(thin, 'none'), '--after', '0', '--seconds', '1'])
    expect([wait.code, wait.last.slice(0, 6), wait.err]).toEqual([1, 'FAIL: ', ''])
  })

  it('runs the first doctor to its last line and its two notes', () => {
    const folder = path.join(thin, 'folder')
    const doctor = run([path.join(thin, 'tools', 'relay-doctor.mjs'), '--folder', folder, '--chrome', path.join(thin, 'no-chrome')])
    expect(doctor.err).toBe('')
    expect(doctor.lines[0]).toMatch(/^THE FIRST DOCTOR, /)
    expect(doctor.lines.join('\n')).not.toMatch(/the doctor itself broke|Cannot find|ERR_MODULE_NOT_FOUND/)
    expect(doctor.lines.filter((l) => l.startsWith('GRAPHICS: '))).toEqual([expect.stringMatching(/^GRAPHICS: not read: Google Chrome was not found\. Looked at: .*no-chrome$/)])
    expect([doctor.code, doctor.last.slice(0, 6)]).toEqual([1, 'FAIL: '])
    expect(fs.readdirSync(path.join(folder, 'notes')).sort()).toEqual(['doctor.json', 'doctor.txt'])
  })
})
