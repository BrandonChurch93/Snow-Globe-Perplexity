// The tab's sign: the picture beside the page's title on a browser's tab (Order 694, T2).
//
//   npm run make -- tab
//
// It draws assets-src/tab/sign.svg at 32 by 32 px, writes it as assets-src/tab/sign.png, and sets that PNG as a data
// address in the one icon link of index.html, so the built folder gets no file for it. The sign is the piece's own:
// a dome on a base with its two gold rims, the lit house under snow in the night glass. No letters.
//
// The PNG keeps every colour of the drawing in a palette, 8 bits a pixel. A palette of 16 colours is a third of the
// bytes, but it gave the empty corners a faint colour (alpha 3 of 255), a square behind the sign on a dark tab strip:
// so the script holds the PNG against the drawing, pixel for pixel in colour and in alpha wherever a pixel is not
// empty and in alpha where it is, and stops where they differ.
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import sharp from 'sharp'
import { rel } from '../../tools/lib/paths.mjs'

/** The side of the sign, px: a tab shows it at 16 px, and at 32 px on a screen of twice the density. */
const SIDE = 32
/** The most the PNG may weigh, bytes (the order's ceiling). */
const MOST = 2048

const drawn = await sharp(fs.readFileSync(rel('assets-src', 'tab', 'sign.svg'))).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
if (drawn.info.width !== SIDE || drawn.info.height !== SIDE) throw new Error(`the drawing is ${drawn.info.width} by ${drawn.info.height} px, not ${SIDE} by ${SIDE}`)
const png = await sharp(drawn.data, { raw: drawn.info }).png({ palette: true, colours: 256, dither: 0, effort: 10, compressionLevel: 9 }).toBuffer()
/** A picture's bytes with the colour under every empty pixel set to nothing: no colour is seen where alpha is 0, and the palette keeps a colour of its own there. */
const seen = (raw) => {
  const out = Buffer.from(raw)
  for (let i = 0; i < out.length; i += 4) if (out[i + 3] === 0) out.fill(0, i, i + 3)
  return out
}
const back = await sharp(png).ensureAlpha().raw().toBuffer()
if (!seen(back).equals(seen(drawn.data))) throw new Error('the palette does not keep the drawing pixel for pixel')
if (png.length > MOST) throw new Error(`the PNG has ${png.length} bytes, over ${MOST}`)
fs.writeFileSync(rel('assets-src', 'tab', 'sign.png'), png)

const page = rel('index.html')
const before = fs.readFileSync(page, 'utf8')
const link = /<link rel="icon" href="[^"]*" \/>/g
const found = before.match(link) ?? []
if (found.length !== 1) throw new Error(`index.html has ${found.length} icon links of the form this script sets, not 1`)
const address = `data:image/png;base64,${png.toString('base64')}`
const after = before.replace(link, `<link rel="icon" href="${address}" />`)
if (after !== before) fs.writeFileSync(page, after)

console.log(`assets-src/tab/sign.png: ${SIDE} by ${SIDE} px, ${png.length} bytes, SHA-256 ${createHash('sha256').update(png).digest('hex')}`)
console.log(`index.html: the icon link carries it as a data address of ${address.length} characters${after === before ? ' (as it stood)' : ''}; the page has ${Buffer.byteLength(after)} bytes`)
