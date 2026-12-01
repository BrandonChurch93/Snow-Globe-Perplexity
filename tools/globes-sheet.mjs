import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { parseArgs, readJson } from './lib/paths.mjs'

// Sheets for the trial of several globes (order 450). Captions stand under the pictures, never on them.
//   node tools/globes-sheet.mjs --out sheet.jpg --columns 2 --title "..." a.png "caption a" b.png "caption b"
//   node tools/globes-sheet.mjs --joins picture.png --out joins.jpg [--times 3] [--cuts dir]
// --joins reads the record beside a picture of tools/globes.mjs and shows every place where two globes' parts meet, enlarged
// by whole pixels, beside the same place of each globe's own share. --cuts writes the same places at their own size as png.

const args = parseArgs(process.argv.slice(2))
const MAX = 3840
const PAD = 24
const INK = '#d8d8d8'
const PAPER = { r: 16, g: 16, b: 18 }
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function wrap(text, perLine) {
  const lines = []
  for (const para of String(text).split('\n')) {
    let line = ''
    for (const word of para.split(' ')) {
      if (line && (line + ' ' + word).length > perLine) {
        lines.push(line)
        line = word
      } else line = line ? `${line} ${word}` : word
    }
    lines.push(line)
  }
  return lines
}

function label(text, width, size = 26, weight = 400) {
  const lines = wrap(text, Math.max(12, Math.floor(width / (size * 0.52))))
  const height = Math.round(lines.length * size * 1.34 + size * 0.6)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${lines.map((l, i) => `<text x="0" y="${Math.round(size * 1.1 + i * size * 1.34)}" font-family="Lato, DejaVu Sans, sans-serif" font-size="${size}" font-weight="${weight}" fill="${INK}">${esc(l)}</text>`).join('')}</svg>`
  return { input: Buffer.from(svg), height }
}

async function sheet({ title, cells, columns, out, quality = 92 }) {
  const cellWidth = Math.floor((MAX - PAD * (columns + 1)) / columns)
  const placed = []
  for (const c of cells) {
    const meta = await sharp(c.input).metadata()
    const scale = c.own ? Math.min(1, cellWidth / meta.width) : cellWidth / meta.width
    const w = Math.round(meta.width * scale)
    const h = Math.round(meta.height * scale)
    const picture = scale === 1 ? await sharp(c.input).png().toBuffer() : await sharp(c.input).resize(w, h, { kernel: c.nearest ? 'nearest' : 'lanczos3' }).png().toBuffer()
    placed.push({ picture, w, h, text: label(c.caption, cellWidth) })
  }
  const head = title ? label(title, MAX - 2 * PAD, 34, 700) : null
  const rows = []
  for (let i = 0; i < placed.length; i += columns) rows.push(placed.slice(i, i + columns))
  let y = PAD + (head ? head.height + PAD / 2 : 0)
  const parts = head ? [{ input: head.input, left: PAD, top: PAD }] : []
  for (const row of rows) {
    const tall = Math.max(...row.map((c) => c.h))
    const text = Math.max(...row.map((c) => c.text.height))
    row.forEach((c, i) => {
      const left = PAD + i * (cellWidth + PAD)
      parts.push({ input: c.picture, left, top: y })
      parts.push({ input: c.text.input, left, top: y + tall + 6 })
    })
    y += tall + text + PAD
  }
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true })
  await sharp({ create: { width: MAX, height: y, channels: 3, background: PAPER } }).composite(parts).jpeg({ quality, chromaSubsampling: '4:4:4' }).toFile(out)
  const bytes = fs.statSync(out).size
  console.log(`${out}: ${MAX} x ${y}, ${(bytes / 1048576).toFixed(1)} MiB`)
}

if (args.joins && args.joins !== true) {
  const file = path.resolve(String(args.joins))
  const record = readJson(`${file}.json`)
  const times = Number(args.times ?? 3)
  const meta = await sharp(file).metadata()
  const figures = record.figures
  const pairs = []
  for (let a = 0; a < figures.length; a++) {
    for (let b = a + 1; b < figures.length; b++) {
      const fa = figures[a]
      const fb = figures[b]
      const gap = Math.hypot(fa.foot[0] - fb.foot[0], fa.foot[1] - fb.foot[1])
      const nearest = figures.every((f, k) => k === a || k === b || Math.hypot((fa.foot[0] + fb.foot[0]) / 2 - f.foot[0], (fa.foot[1] + fb.foot[1]) / 2 - f.foot[1]) > gap / 2)
      if (nearest) pairs.push([a, b])
    }
  }
  const season = (k) => record.globes[k].season
  const cells = []
  const cutDir = args.cuts && args.cuts !== true ? path.resolve(String(args.cuts)) : null
  if (cutDir) fs.mkdirSync(cutDir, { recursive: true })
  const cellWidth = Math.floor((MAX - PAD * 3) / 2)
  for (const [a, b] of pairs) {
    const fa = figures[a]
    const fb = figures[b]
    const w = Math.floor(cellWidth / times)
    const h = Math.round(w * 0.62)
    // The place where the two parts meet: between the two feet, with the table under them and the room over them.
    for (const [name, dy] of [['at the table', 0.1], ['over the globes, on the wall', -0.62]]) {
      const cx = (fa.foot[0] + fb.foot[0]) / 2
      const cy = (fa.foot[1] + fb.foot[1]) / 2 + dy * h * (dy < 0 ? 1.4 : 1)
      const left = Math.round(Math.min(meta.width - w, Math.max(0, cx - w / 2)))
      const top = Math.round(Math.min(meta.height - h, Math.max(0, cy - h / 2)))
      const cut = await sharp(file).extract({ left, top, width: w, height: h }).png().toBuffer()
      if (cutDir) fs.writeFileSync(path.join(cutDir, `${path.basename(file, '.png')}-join-${season(a)}-${season(b)}-${dy < 0 ? 'wall' : 'table'}.png`), cut)
      const big = await sharp(cut).resize(w * times, h * times, { kernel: 'nearest' }).png().toBuffer()
      const shareA = await sharp(file.replace(/\.png$/, `-share-${a}.png`)).extract({ left, top, width: w, height: h }).resize(w * times, h * times, { kernel: 'nearest' }).png().toBuffer()
      cells.push({ input: big, own: true, caption: `${season(a)} meets ${season(b)} ${name}: the picture from x ${left}, y ${top}, ${w} x ${h} pixels, each pixel shown ${times} x ${times}.` })
      cells.push({ input: shareA, own: true, caption: `The same place: the share of the ${season(a)} globe's picture in each pixel (white all of it, black none). The rest is its neighbours'.` })
    }
  }
  await sheet({ title: args.title && args.title !== true ? String(args.title) : `${record.id}, ${record.format}, ${record.tier}: where the globes' parts meet, enlarged`, cells, columns: 2, out: String(args.out) })
} else {
  const cells = []
  for (let i = 0; i + 1 < args._.length; i += 2) cells.push({ input: path.resolve(args._[i]), caption: args._[i + 1], own: args.own === true })
  if (!cells.length) throw new Error('nothing to show: give pictures and captions in pairs')
  await sheet({ title: args.title && args.title !== true ? String(args.title) : '', cells, columns: Number(args.columns ?? 2), out: String(args.out) })
}
