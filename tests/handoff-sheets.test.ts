import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, describe, expect, it } from 'vitest'
import * as F from '../tools/lib/handoff-film.mjs'
import * as Film from '../tools/lib/handoff-render.mjs'

// The sheets of the short test, held as pictures. A sheet is composed of raw tiles and of text, and what composes
// gives 4 bytes a pixel where the picture it began with had 3. Read as 3, such a sheet has the right name, the right
// size and a likely count of bytes, and is a damaged picture: grey, its tiles side by side three times, its lowest
// quarter gone. So every test here reads the file back and holds its pixels against what went in.

const roots: string[] = []
const temporary = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff sheets '))
  roots.push(root)
  return root
}
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true })
})

type Colour = (u: number, v: number) => number[]
// The reference of these tests: its red grows to the right and its green grows downward. What was drawn: its blue
// grows to the right and its green grows upward. So each side of a sheet, each edge of a tile and each corner can be
// told from every other, and a tile that is moved, stretched or laid thrice is no longer what went in.
const refAt: Colour = (u, v) => [60 + 180 * u, 60 + 180 * v, 40]
const hereAt: Colour = (u, v) => [40, 240 - 180 * v, 60 + 180 * u]
/** A picture as raw pixels, with 3 bytes a pixel or with 4. */
const picture = (w: number, h: number, at: Colour, channels = 3) => {
  const out = Buffer.alloc(w * h * channels, 255)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = at(x / (w - 1), y / (h - 1))
      const i = (y * w + x) * channels
      out[i] = Math.round(c[0])
      out[i + 1] = Math.round(c[1])
      out[i + 2] = Math.round(c[2])
    }
  }
  return out
}
const item = (i: number, w = 960, h = 540) => ({ label: `frame ${i}`, pairs: [{ ref: picture(w, h, refAt), here: picture(w, h, hereAt), w, h, label: 'the whole picture' }] })

const PAD = 12
const GROUND = 16
const read = async (file: string) => {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  expect(info.channels).toBe(3)
  expect(data.length).toBe(info.width * info.height * 3)
  const at = (x: number, y: number) => [data[(y * info.width + x) * 3], data[(y * info.width + x) * 3 + 1], data[(y * info.width + x) * 3 + 2]]
  return { width: info.width, height: info.height, at }
}

/**
 * A sheet as a picture: its tiles of tw x th stand where they belong and are what went in, the references at the
 * left and what was drawn at the right; its last row is the ground; all that is no tile is the ground with its text.
 */
const expectWhole = async (s: { file: string; width: number; height: number; pictures: number }, tw: number, th: number) => {
  const got = await read(s.file)
  expect([got.width, got.height], 'the size of the file is the size the tool names').toEqual([s.width, s.height])
  expect(got.width).toBe(PAD * 3 + tw * 2)

  // the rows of the tiles, found in the picture itself: in a column near the right edge of the references nothing
  // but a tile is light, since no line of text reaches that far
  const rows: [number, number][] = []
  for (let y = 0; y < got.height; y++) {
    const light = Math.max(...got.at(PAD + tw - 4, y)) > 100
    const last = rows[rows.length - 1]
    if (light && last && last[1] === y - 1) last[1] = y
    else if (light) rows.push([y, y])
  }
  expect(rows.map(([first, last]) => last - first + 1), 'the tiles lie one below the other, each of its full height').toEqual(Array(s.pictures).fill(th))

  // the tiles against what went in, pixel for pixel: the mean over a tile, the worst pixel inside it, and its four
  // corners. The 8 pixels at an edge are left out of the worst one, since there a JPEG rings against the dark ground.
  for (const [top] of rows) {
    for (const [side, left, colour] of [['the reference', PAD, refAt], ['what was drawn', PAD * 2 + tw, hereAt]] as [string, number, Colour][]) {
      let sum = 0
      let worst = 0
      for (let y = 0; y < th; y++) {
        for (let x = 0; x < tw; x++) {
          const want = colour(x / (tw - 1), y / (th - 1))
          const have = got.at(left + x, top + y)
          for (let c = 0; c < 3; c++) {
            const d = Math.abs(have[c] - want[c])
            sum += d
            if (d > worst && x >= 8 && y >= 8 && x < tw - 8 && y < th - 8) worst = d
          }
        }
      }
      expect(sum / (tw * th * 3), `${side} from row ${top} on, the mean distance of a tile from what went in`).toBeLessThan(5)
      expect(worst, `${side} from row ${top} on, the worst pixel inside the tile`).toBeLessThan(32)
      for (const [cx, cy] of [[4, 4], [tw - 12, 4], [4, th - 12], [tw - 12, th - 12]]) {
        const mean = [0, 0, 0]
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) got.at(left + cx + x, top + cy + y).forEach((v, c) => (mean[c] += v / 64))
        const want = colour((cx + 3.5) / (tw - 1), (cy + 3.5) / (th - 1))
        for (let c = 0; c < 3; c++) expect(Math.abs(mean[c] - want[c]), `${side} from row ${top} on, the colour of the corner at ${cx}, ${cy}`).toBeLessThan(10)
      }
    }
  }

  // the last row of the sheet is the ground, from its first pixel to its last
  let lastRow = 0
  for (let x = 0; x < got.width; x++) for (const v of got.at(x, got.height - 1)) lastRow = Math.max(lastRow, Math.abs(v - GROUND))
  expect(lastRow, 'the last row is the dark ground').toBeLessThan(8)

  // all that is no tile is the ground, with a few lines of light text on it
  let ground = 0
  let rest = 0
  for (let y = 0; y < got.height; y++) {
    const tiles = rows.some(([first, last]) => y >= first && y <= last)
    for (let x = 0; x < got.width; x++) {
      if (tiles && ((x >= PAD && x < PAD + tw) || (x >= PAD * 2 + tw && x < PAD * 2 + tw * 2))) continue
      rest++
      if (got.at(x, y).every((v) => Math.abs(v - GROUND) < 24)) ground++
    }
  }
  expect(ground / rest, 'the share of the ground in all that is no tile').toBeGreaterThan(0.9)
}

describe('the sheets of the short test as pictures', () => {
  it('each sheet holds every reference at the left and what was drawn beside it, as it went in, down to the last row', async () => {
    const dir = temporary()
    const sheets = await Film.testSheets([0, 1, 2, 3, 4].map((i) => item(i)), dir, 'a test of the sheets', 1e9)
    expect(sheets.map((s: any) => [path.basename(s.file), s.pictures, s.quality, s.scale])).toEqual([1, 2, 3].map((n) => [F.testSheetName(n), n < 3 ? 2 : 1, 82, 1]))
    for (const s of sheets) await expectWhole(s, 960, 540)
  }, 120000)

  it('tiles of another size are fitted into their places, and a sheet without a picture is the ground with its text', async () => {
    const dir = temporary()
    const sheets = await Film.testSheets([0, 1].map((i) => item(i, 480, 270)), dir, 'a test of the sheets', 1e9)
    expect(sheets.map((s: any) => s.pictures)).toEqual([1, 1, 0])
    for (const s of sheets) await expectWhole(s, 960, 540)
  }, 120000)

  it('the smallest sheet, which is given where none fits, is whole as well', async () => {
    const dir = temporary()
    const sheets = await Film.testSheets([0, 1, 2].map((i) => item(i)), dir, 'a test of the sheets', 1)
    expect(sheets.map((s: any) => [s.pictures, s.quality, s.scale])).toEqual([[1, 34, 0.5], [1, 34, 0.5], [1, 34, 0.5]])
    for (const s of sheets) await expectWhole(s, 480, 270)
  }, 120000)

  it('pixels whose count of bytes is not that of their size are an error with words, and no sheet is made of them', async () => {
    const one = (ref: Buffer, here: Buffer, w: number, h: number) => [{ label: 'frame 7', pairs: [{ ref, here, w, h, label: 'the whole picture' }] }]
    const cases: [ReturnType<typeof one>, string][] = [
      // 4 bytes a pixel where 3 are named: what reads raw pixels takes them without a word
      [one(picture(960, 540, refAt), picture(960, 540, hereAt, 4), 960, 540), 'what was drawn here of frame 7 (the whole picture): 2073600 bytes of raw pixels, and 960 x 540 with 3 channels are 1555200'],
      // the same on the way through the fitting of a tile
      [one(picture(480, 270, refAt, 4), picture(480, 270, hereAt), 480, 270), 'the reference of frame 7 (the whole picture): 518400 bytes of raw pixels, and 480 x 270 with 3 channels are 388800'],
      // one byte short
      [one(picture(960, 540, refAt).subarray(1), picture(960, 540, hereAt), 960, 540), 'the reference of frame 7 (the whole picture): 1555199 bytes of raw pixels, and 960 x 540 with 3 channels are 1555200'],
      // a size that is none
      [one(picture(960, 540, refAt), picture(960, 540, hereAt), 0, 540), 'the reference of frame 7 (the whole picture): its width is 0, and that is no count'],
    ]
    for (const [items, line] of cases) {
      const dir = temporary()
      await expect(Film.testSheets(items, dir, 'a test of the sheets', 1e9)).rejects.toThrow(line)
      expect(fs.readdirSync(dir), 'no sheet is written of such pixels').toEqual([])
    }
  }, 120000)

  it('the count of bytes is held against width x height x channels, and the same bytes are handed on', () => {
    const three = picture(4, 2, refAt)
    expect(Film.rawPixels(three, 4, 2, 3, 'a picture')).toBe(three)
    const four = picture(4, 2, refAt, 4)
    expect(Film.rawPixels(four, 4, 2, 4, 'a picture')).toBe(four)
    expect(() => Film.rawPixels(four, 4, 2, 3, 'a picture')).toThrow('a picture: 32 bytes of raw pixels, and 4 x 2 with 3 channels are 24')
    expect(() => Film.rawPixels(three, 4, 2, 4, 'a picture')).toThrow('a picture: 24 bytes of raw pixels, and 4 x 2 with 4 channels are 32')
    expect(() => Film.rawPixels(null as unknown as Buffer, 4, 2, 3, 'a picture')).toThrow('a picture: no bytes of raw pixels, and 4 x 2 with 3 channels are 24')
    expect(() => Film.rawPixels(three, 4.5, 2, 3, 'a picture')).toThrow('a picture: its width is 4.5, and that is no count')
    expect(() => Film.rawPixels(three, 4, Number.NaN, 3, 'a picture')).toThrow('a picture: its height is NaN, and that is no count')
    expect(() => Film.rawPixels(three, 4, 2, 0, 'a picture')).toThrow('a picture: its count of channels is 0, and that is no count')
  })
})
