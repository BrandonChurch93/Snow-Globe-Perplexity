import { existsSync, readFileSync, statSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { WORDS } from '../src/loader/look'
import { engineHash } from '../tools/lib/hashes.mjs'

/**
 * THE TAB (Order 694, T1): the title a visitor reads on the browser's tab.
 *
 * The title is the piece's whole name, the one the loader carries for a reader. It is written into the page itself, so
 * that the name of the configuration, which other things read, stays as it is.
 */

const read = (path: string): string => readFileSync(path, 'utf8')
const page = read('index.html')
/** The titles a page carries, each as its text. */
const titles = (text: string): string[] => [...text.matchAll(/<title>([^<]*)<\/title>/g)].map((m) => m[1])

const distPage = 'dist/index.html'
/** The workspace holds a page built of this source: the engine's stamp is today's, and the page is no older than its source. */
const built = existsSync(distPage) && existsSync('dist/build.json') && (JSON.parse(read('dist/build.json')) as { engineHash?: string }).engineHash === engineHash() && statSync(distPage).mtimeMs >= statSync('index.html').mtimeMs

describe('the tab’s title (Order 694, T1)', () => {
  it('reads Snow Globe Seasons, the name the loader carries for a reader, and is written into the page itself', () => {
    expect(titles(page)).toEqual(['Snow Globe Seasons'])
    expect(titles(page)).toEqual([WORDS.name])
    // No mark that the build fills: the title does not hang on the name of the configuration, which other things read.
    expect(titles(page)[0]).not.toContain('%')
  })

  it.skipIf(!built)('reads the same in the page that is built, where the workspace has one built of this source', () => {
    expect(titles(read(distPage))).toEqual([WORDS.name])
  })
})
