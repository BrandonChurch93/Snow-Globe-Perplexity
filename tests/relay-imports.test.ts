// @vitest-environment node
// The kickoff's commit is run on the PC in a folder that holds no node_modules: one commit fetched, nothing installed.
// So the channel's tool and the first doctor, and every file they reach, import node's own modules and nothing else.
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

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

  it('reads the forms an import can take', () => {
    const text = [`import a from 'node:fs'`, `import { b } from "./b.mjs"`, `export { c } from './c.mjs'`, `import './d.mjs'`, `const e = await import('pkg')`, `// import x from 'not-a-line'`].join('\n')
    expect([...text.matchAll(SPEC)].map((m) => m[1] ?? m[2] ?? m[3])).toEqual(['node:fs', './b.mjs', './c.mjs', './d.mjs', 'pkg'])
  })
})
