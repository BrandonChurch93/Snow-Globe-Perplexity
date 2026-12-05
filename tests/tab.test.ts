import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { WORDS } from '../src/loader/look'
import { crc32 } from '../tools/lib/handoff-zip.mjs'
import { engineHash } from '../tools/lib/hashes.mjs'

/**
 * THE TAB (Order 694, T1 and T2): the title a visitor reads on the browser's tab, and the sign beside it.
 *
 * The title is the piece's whole name, the one the loader carries for a reader. The sign is one small PNG that the
 * page carries itself, as a data address in its one icon link, so the built folder gets no file for it: a dome on a
 * base with its two gold rims, no letters. It is drawn from `assets-src/tab/sign.svg` by `npm run make -- tab`, which
 * writes `assets-src/tab/sign.png` and sets the link.
 *
 * ONE NAME: the canvas carries the same name for a reader as the tab shows, written into the page as the title is.
 */

const read = (path: string): string => readFileSync(path, 'utf8')
const page = read('index.html')
/** The titles a page carries, each as its text. */
const titles = (text: string): string[] => [...text.matchAll(/<title>([^<]*)<\/title>/g)].map((m) => m[1])
/** The canvas of a page, the element with the id view, each as its opening tag. */
const views = (text: string): string[] => [...text.matchAll(/<canvas\b[^>]*\sid="view"[^>]*>/g)].map((m) => m[0])
/** What a tag says for one attribute; empty where it does not carry it. */
const said = (tag: string, name: string): string => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? ''
/** The names a page gives its canvas: what a reader hears for the picture. */
const labels = (text: string): string[] => views(text).map((tag) => said(tag, 'aria-label'))
/** The icon links a page carries, each as the address it names. */
const icons = (text: string): string[] => [...text.matchAll(/<link\b[^>]*\brel=["']?(?:shortcut\s+)?icon\b[^>]*>/gi)].map((m) => /\bhref="([^"]*)"/.exec(m[0])?.[1] ?? '')
/** The bytes a data address of a PNG carries, or none where the address is no such thing. */
function pngOf(address: string): Buffer {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(address)
  return m ? Buffer.from(m[1], 'base64') : Buffer.alloc(0)
}

/** The side of the sign, px: what its header must say. */
const SIDE = 32
/** The most the sign may weigh, bytes: the order's ceiling. */
const MOST = 2048
/** The eight bytes every PNG begins with. */
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** A PNG as its own bytes say it: each chunk with its name, its bytes and whether its sum holds, and what is left behind the last. */
function chunksOf(png: Buffer): { chunks: { type: string; data: Buffer; sound: boolean }[]; left: number } {
  const chunks: { type: string; data: Buffer; sound: boolean }[] = []
  let at = SIGNATURE.length
  while (at + 12 <= png.length) {
    const length = png.readUInt32BE(at)
    const end = at + 8 + length
    if (end + 4 > png.length) break
    chunks.push({ type: png.subarray(at + 4, at + 8).toString('latin1'), data: png.subarray(at + 8, end), sound: crc32(png.subarray(at + 4, end)) === png.readUInt32BE(end) })
    at = end + 4
  }
  return { chunks, left: png.length - at }
}

/** The relative luminance of a colour of 0 to 255 a channel (WCAG 2). */
function luminance([r, g, b]: number[]): number {
  const lin = (v: number): number => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
}

/**
 * The strips a tab lies on in a browser of today, STATED and not measured: the frame and the tab at the front, in a
 * light and in a dark window.
 */
const STRIPS = { light: [[222, 225, 230], [255, 255, 255]], dark: [[32, 33, 36], [53, 54, 58]] }

/** Every file under a folder, with its path from that folder. */
function filesUnder(dir: string, from = ''): string[] {
  return readdirSync(join(dir, from)).flatMap((name) => (statSync(join(dir, from, name)).isDirectory() ? filesUnder(dir, join(from, name)) : [join(from, name)]))
}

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

describe('the picture’s name (Order 694, one name): a reader hears for the picture what the tab says', () => {
  it('reads Snow Globe Seasons on the canvas, written into the page itself as the title is', () => {
    expect(labels(page)).toEqual(['Snow Globe Seasons'])
    expect(labels(page)).toEqual(titles(page))
    expect(labels(page)).toEqual([WORDS.name])
    // The label is the name of a picture: without that role a reader is told nothing of it.
    expect(views(page).map((tag) => said(tag, 'role'))).toEqual(['img'])
  })

  it('leaves the build no name to fill in: the page has no mark for one, and the build’s file fills none', () => {
    // The name of the configuration stays what it is, for what else reads it; the page does not hang on it.
    expect(labels(page)[0]).not.toContain('%')
    expect(page).not.toContain('%NAME%')
    expect(read('vite.config.ts')).not.toContain('%NAME%')
  })

  it.skipIf(!built)('reads the same in the page that is built, where the workspace has one built of this source', () => {
    expect(labels(read(distPage))).toEqual([WORDS.name])
    expect(read(distPage)).not.toContain('%NAME%')
  })
})

describe('the tab’s sign (Order 694, T2)', () => {
  const address = icons(page)[0] ?? ''
  const png = pngOf(address)

  it('is the page’s one icon link, and what it names is a PNG as a data address: no file is asked for', () => {
    expect(icons(page)).toHaveLength(1)
    expect(address.startsWith('data:image/png;base64,')).toBe(true)
    expect(png.length).toBeGreaterThan(0)
    // The address is the plain coding of those bytes, with nothing behind it.
    expect(address).toBe(`data:image/png;base64,${png.toString('base64')}`)
  })

  it('is a whole PNG of 32 by 32 px by its own header, and weighs no more than 2048 bytes', () => {
    expect(png.subarray(0, SIGNATURE.length).equals(SIGNATURE)).toBe(true)
    const { chunks, left } = chunksOf(png)
    // The header is the first chunk, 13 bytes: the width and the height stand in its first eight.
    expect(chunks[0]?.type).toBe('IHDR')
    expect(chunks[0]?.data.length).toBe(13)
    expect([chunks[0]?.data.readUInt32BE(0), chunks[0]?.data.readUInt32BE(4)]).toEqual([SIDE, SIDE])
    // Whole: every chunk's sum holds, the picture's data is there, the last chunk ends it and nothing stands behind it.
    expect(chunks.every((c) => c.sound)).toBe(true)
    expect(chunks.some((c) => c.type === 'IDAT')).toBe(true)
    expect(chunks[chunks.length - 1]?.type).toBe('IEND')
    expect(left).toBe(0)
    expect(png.length).toBeLessThanOrEqual(MOST)
  })

  it('is the file the recipe draws, byte for byte', () => {
    expect(png.equals(readFileSync('assets-src/tab/sign.png'))).toBe(true)
    const recipe = read('assets-src/tab/RECIPE.md')
    expect(recipe).toContain('## assets-src/tab/sign.png')
    expect(recipe).toContain('npm run make -- tab')
  })

  it('stands out on a light and on a dark strip, the dome and the base each, with no square behind it', async () => {
    const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    expect([info.width, info.height]).toEqual([SIDE, SIDE])
    const at = (x: number, y: number): number[] => [...data.subarray((y * SIDE + x) * 4, (y * SIDE + x) * 4 + 4)]
    // The outermost ring of the square is empty: a palette that gave the empty pixels a faint colour would lay a square
    // on a dark strip.
    let ring = 0
    for (let i = 0; i < SIDE; i++) ring += at(i, 0)[3] + at(i, SIDE - 1)[3] + at(0, i)[3] + at(SIDE - 1, i)[3]
    expect(ring).toBe(0)
    // The share of a part's pixels that stand at 3 to 1 or more against a strip: the dome is rows 2 to 21, the base
    // rows 22 to 29. On a light strip the night glass and the base's dark band carry the sign, on a dark strip the
    // glass's pale rim, the snow, the lit house and the two gold rims.
    const share = (strip: number[], from: number, to: number): number => {
      let seen = 0
      let clear = 0
      for (let y = from; y < to; y++) {
        for (let x = 0; x < SIDE; x++) {
          const [r, g, b, a] = at(x, y)
          if (a < 128) continue
          seen++
          const over = [r, g, b].map((v, i) => (v * a + strip[i] * (255 - a)) / 255)
          const [hi, lo] = [luminance(over), luminance(strip)].sort((p, q) => q - p)
          if ((hi + 0.05) / (lo + 0.05) >= 3) clear++
        }
      }
      return seen ? clear / seen : 0
    }
    for (const strip of [...STRIPS.light, ...STRIPS.dark]) {
      expect(share(strip, 2, 22), `the dome on ${strip.join(' ')}`).toBeGreaterThanOrEqual(1 / 3)
      expect(share(strip, 22, 30), `the base on ${strip.join(' ')}`).toBeGreaterThanOrEqual(1 / 3)
    }
  })

  it.skipIf(!built)('is carried the same way by the page that is built, and the built folder gets no file for it', () => {
    expect(icons(read(distPage))).toEqual([address])
    const files = filesUnder('dist')
    expect(files.filter((f) => /(^|[\\/])(favicon|sign)[^\\/]*$|\.ico$/i.test(f))).toEqual([])
    // Nothing of the sign beside the page: no file of the folder is the sign's bytes.
    expect(files.filter((f) => statSync(join('dist', f)).size === png.length && readFileSync(join('dist', f)).equals(png))).toEqual([])
  })
})
