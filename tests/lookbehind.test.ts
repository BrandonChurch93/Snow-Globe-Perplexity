import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { copy } from '../src/copy'
import { LIGHT_FRAG_PARS, litRoom } from '../src/core/chunks/light'
import { ROOM_GLSL } from '../src/scene/room'
import { sentences } from '../src/ui/cannot'
import { engineHash } from '../tools/lib/hashes.mjs'
import { BEHIND, lookbehinds, namedScripts, scriptsOf, sentAsScript } from '../tools/loaderfit.mjs'

/**
 * NO LOOKBEHIND IN WHAT THE BROWSER GETS (Order 694, N5). An expression that looks behind itself is refused by an
 * engine that does not know it, and with it the whole script that holds it: a visitor with such a browser would get
 * neither the globe nor the line that says why. The page's source had two of them. Each is written another way, and
 * this file holds that the other way gives the same, letter for letter. The old expressions stay here, where no
 * browser reads them. A guard holds that no file of the page's source opens one again, and a row of the tool that
 * measures the built page (tools/loaderfit.mjs, the part scripts) holds the same for every script the page sends.
 */

/** The way the notice parted its words before: at every space behind a full stop, found by looking behind. */
const lookingBehind = (words: string): string[] => words.split(/(?<=\.) /)

/** Every text that src/copy.ts holds, whatever its place there. */
function texts(of: unknown): string[] {
  if (typeof of === 'string') return [of]
  if (Array.isArray(of)) return of.flatMap(texts)
  if (of !== null && typeof of === 'object') return Object.values(of).flatMap(texts)
  return []
}

/** Every text of at most `most` letters out of these letters. */
function everyText(letters: string[], most: number): string[] {
  let last = ['']
  const all = ['']
  for (let n = 1; n <= most; n++) {
    last = last.flatMap((t) => letters.map((l) => t + l))
    all.push(...last)
  }
  return all
}

describe('the notice parts its words into sentences without looking behind (Order 694, N5 a)', () => {
  it('parts both of its lines as before: each sentence with its full stop, the space between them gone', () => {
    for (const which of ['cannot', 'lost'] as const) {
      const parts = sentences(copy[which])
      expect(parts, which).toEqual(lookingBehind(copy[which]))
      expect(parts, which).toHaveLength(2)
      expect(parts.join(' '), which).toBe(copy[which])
      for (const part of parts) expect(part.endsWith('.') && !part.startsWith(' ') && !part.includes('. '), part).toBe(true)
    }
  })

  it('parts every text of src/copy.ts as before', () => {
    const all = texts(copy)
    expect(all).toContain(copy.cannot)
    expect(all).toContain(copy.lost)
    expect(all.length).toBeGreaterThan(20)
    for (const text of all) expect(sentences(text), text).toEqual(lookingBehind(text))
  })

  it('parts every short text of full stops, spaces and letters as before, wherever the full stops stand', () => {
    const all = everyText(['.', ' ', 'a', 'B'], 7)
    expect(all).toHaveLength(21845)
    const differing = all.filter((text) => JSON.stringify(sentences(text)) !== JSON.stringify(lookingBehind(text)))
    expect(differing).toEqual([])
    // And the list is no empty promise: most of these texts do part, some into many sentences.
    expect(all.filter((text) => sentences(text).length > 1).length).toBeGreaterThan(5000)
    expect(Math.max(...all.map((text) => sentences(text).length))).toBe(4)
  })
})

/**
 * The way the light made the room's names its own before: a name that stands behind no full stop and inside no longer
 * name gets the ending, found by looking behind.
 */
const litLookingBehind = (source: string, names: readonly string[]): string => names.reduce((src, name) => src.replace(new RegExp(`(?<![.\\w])${name}\\b`, 'g'), `${name}Lit`), source)

const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

describe('the light makes the room’s names its own without looking behind (Order 694, N5 b)', () => {
  it('makes the same text as before from the same source and the same names, byte for byte', () => {
    const before = Buffer.from(litLookingBehind(ROOM_GLSL, litRoom.names), 'utf8')
    const now = Buffer.from(litRoom.text, 'utf8')
    expect(now.length).toBe(before.length)
    expect(sha256(now)).toBe(sha256(before))
    expect(now.equals(before)).toBe(true)
  })

  it('is no empty promise: the names are many, each stands in the room’s text, and each got its ending', () => {
    expect(litRoom.names.length).toBeGreaterThan(20)
    for (const name of litRoom.names) {
      expect(new RegExp(`\\b${name}\\b`).test(ROOM_GLSL), name).toBe(true)
      expect(new RegExp(`\\b${name}Lit\\b`).test(litRoom.text), name).toBe(true)
    }
    // The text grew by the ending, three letters, at every place where a name stood.
    const grown = litRoom.text.length - ROOM_GLSL.length
    expect(grown % 3).toBe(0)
    expect(grown / 3).toBeGreaterThan(litRoom.names.length)
  })

  it('goes to the browser inside the light’s own shader text', () => {
    expect(LIGHT_FRAG_PARS.includes(litRoom.text)).toBe(true)
  })
})

/** Every file under a folder, each with its path from the workspace. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? filesUnder(join(dir, name)) : [join(dir, name)]))
}

describe('no file of the page’s source opens an expression that looks behind itself (Order 694, N5 c)', () => {
  /** What the page is made of: every file under src, and the page itself. */
  const source = [...filesUnder('src'), 'index.html']

  it('holds for every file under src and for index.html, each place named by its file and its line', () => {
    const places = source.flatMap((file) => lookbehinds(readFileSync(file, 'utf8')).map((b) => `${file} line ${b.line}: ${b.open}`))
    expect(places).toEqual([])
  })

  it('is no empty promise: the two files that held one are read, and the finder finds both kinds where they stand', () => {
    expect(source.length).toBeGreaterThan(150)
    expect(source).toContain(join('src', 'ui', 'cannot.ts'))
    expect(source).toContain(join('src', 'core', 'chunks', 'light.ts'))
    expect(source).toContain('index.html')
    // This file keeps both old expressions, and the finder names both kinds in it.
    const here = lookbehinds(readFileSync(join('tests', 'lookbehind.test.ts'), 'utf8'))
    expect(new Set(here.map((b) => b.open))).toEqual(new Set(BEHIND))
    // Line and column are counted from 1, and two on one line are two places.
    const text = ['const a = /x/', 'words.split(/(?<=\\.) /)', '', 'a(?<!b)c(?<=d)'].join('\n')
    expect(lookbehinds(text).map((b) => [b.line, b.column, b.open])).toEqual([
      [2, 14, '(?<='],
      [4, 2, '(?<!'],
      [4, 9, '(?<='],
    ])
    // An expression that looks ahead, or that names what it finds, opens with other characters and is none.
    expect(lookbehinds('a(?=b) a(?!b) (?<name>a) (?:a) a?<=b')).toEqual([])
  })
})

describe('no script that the built page sends opens one (tools/loaderfit.mjs, the part scripts; Order 694, N5 d)', () => {
  const page =
    '<!doctype html><html><head><script type="module" crossorigin src="./assets/main-1.js"></script><link rel="modulepreload" crossorigin href="./assets/copy-2.js"><link rel="stylesheet" href="./assets/main-3.css"></head><body><script>var a = 1</script></body></html>'
  const clean = [
    { file: 'index.html', text: page },
    { file: 'assets/main-1.js', text: 'const a = /(?=b)/\nexport { a }\n' },
    { file: 'assets/copy-2.js', text: 'export const b = 2\n' },
  ]

  it('reads the scripts and the pages of a folder, and no other file', () => {
    expect(['index.html', 'assets/main-1.js', 'assets/worker-2.mjs', 'old/x.cjs', 'a/b.htm'].every((file) => sentAsScript(file))).toBe(true)
    expect(['assets/main-3.css', 'build.json', 'assets/a.webp', 'fonts/a.woff2', 'a.js.map', 'js'].some((file) => sentAsScript(file))).toBe(false)
  })

  it('finds the scripts a page names: those it asks for and those it has fetched ahead', () => {
    expect(namedScripts(page)).toEqual(['./assets/main-1.js', './assets/copy-2.js'])
  })

  it('counts nothing against a folder whose scripts open none', () => {
    const got = scriptsOf(clean)
    expect(got.faults).toEqual([])
    expect(got.rows.map((row: { file: string; bytes: number; behind: unknown[] }) => [row.file, row.bytes, row.behind.length])).toEqual([
      ['index.html', page.length, 0],
      ['assets/main-1.js', 31, 0],
      ['assets/copy-2.js', 19, 0],
    ])
    expect(got.named).toHaveLength(2)
    expect(got.unread).toEqual([])
  })

  it('names a script that opens one by file, line and column, and a page whose own script opens one', () => {
    const inScript = scriptsOf([clean[0]!, { file: 'assets/main-1.js', text: 'const a = 1\nconst b = s.split(/(?<=\\.) /)\n' }, clean[2]!])
    expect(inScript.faults).toHaveLength(1)
    expect(inScript.faults[0]).toContain('assets/main-1.js line 2 column 20 opens (?<= in: ')
    const inPage = scriptsOf([{ file: 'index.html', text: page.replace('var a = 1', 'var a = /(?<!x)y/') }, clean[1]!, clean[2]!])
    expect(inPage.faults).toHaveLength(1)
    // The page is one line; the expression opens at the tenth character of its own script, and columns are counted from 1.
    expect(inPage.faults[0]).toContain(`index.html line 1 column ${page.indexOf('var a = 1') + 10} opens (?<! in: `)
  })

  it('counts a script the page names that was not read: one from elsewhere, and one the folder does not have', () => {
    const elsewhere = scriptsOf([{ file: 'index.html', text: page.replace('./assets/copy-2.js', 'https://elsewhere.example/copy-2.js') }, clean[1]!, clean[2]!])
    expect(elsewhere.faults).toEqual(['index.html names a script that was not read: https://elsewhere.example/copy-2.js'])
    const missing = scriptsOf([clean[0]!, clean[1]!])
    expect(missing.faults).toEqual(['index.html names a script that was not read: ./assets/copy-2.js'])
  })

  it('counts a folder without a page or without a script: that is no built page', () => {
    expect(scriptsOf([clean[1]!, clean[2]!]).faults).toEqual(['the folder has no page'])
    expect(scriptsOf([{ file: 'index.html', text: '<!doctype html><title>a</title>' }]).faults).toEqual(['the folder has no script'])
    expect(scriptsOf([]).faults).toEqual(['the folder has no page', 'the folder has no script'])
  })

  /** The workspace has a page built of this source: the engine's stamp is today's, and the page is no older than its source. */
  const built = existsSync('dist/index.html') && existsSync('dist/build.json') && (JSON.parse(readFileSync('dist/build.json', 'utf8')) as { engineHash?: string }).engineHash === engineHash() && statSync('dist/index.html').mtimeMs >= statSync('index.html').mtimeMs

  it.skipIf(!built)('holds on the page that is built, where the workspace has one built of this source', () => {
    const files = filesUnder('dist')
      .filter((file) => sentAsScript(file))
      .map((file) => ({ file: relative('dist', file), text: readFileSync(file, 'utf8') }))
    const got = scriptsOf(files)
    expect(got.faults).toEqual([])
    expect(got.rows.length).toBeGreaterThan(5)
    expect(got.named.length).toBeGreaterThan(0)
  })
})
