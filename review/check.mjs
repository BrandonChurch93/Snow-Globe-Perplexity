#!/usr/bin/env node
// Checks one built review page of Snow Globe Seasons: the six checks of gate 2.
//
//   node review/check.mjs --page b --dir review/site --refuse <word> --refuse <word>
//   node review/check.mjs --page a --dir <folder> --refuse <word> --refuse <word> --try-out <address>
//
// 1. Every file of the folder is listed in MANIFEST.sha256 with its SHA-256, and nothing listed is missing. The folder
//    holds the files a build writes, in the folders a build makes, and nothing else.
// 2. No address in the page leads outside the folder, apart from the one link on page A. The head names the page's
//    icon as an address that holds its own data, the tab's sign, held by the SHA-256 of that address, so that the
//    browser asks the root of the host for none. The films are named by the player alone. The head
//    holds the page's policy, once and before anything is fetched, and the one style element whose sum it names.
//    page.css, page.js, the typeface, its license and the 720p film are this repository's own files, each held by
//    its SHA-256. Every "<" of index.html begins a tag in the one form a build writes, so no tag goes unread. The
//    page holds one script element, which loads page.js and has no text, and no attribute that holds script.
// 3. On page B the refused words stand in no file's bytes. Page A is not held to this: what is found is printed.
// 4. No picture and no film carries a record of the tool that made it. Three stamps of the libraries that wrote the
//    two Full HD films are let pass in those two files alone, and each is printed with its file and its place.
// 5. No file is over 100 MiB. Page A's Full HD film is over it: it is the one file named there, and it is printed.
// 6. index.html stands at the top.
//
// The words that page B must not hold are given on the command line, so this file holds neither. Page B is held to
// two of them.

import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const MIB_100 = 100 * 1024 * 1024
const FOLDER_A = 500 * 1000 * 1000

/** Page B's Full HD film, the Portfolio Video byte for byte. Page A's is named in review/src/page-a/. */
const FULL_HD_B = 'e9a89538ee71e6299613fff63997278aa01f39db50aebca7fe2a421de3b4266e'

/** The two films of a page that are the same on both: where they stand in a built folder. Page A's Full HD film is named in review/src/page-a/. */
const FILM_SMALL = 'film/snow-globe-seasons-720p60.mp4'
const FILM_B = 'film/snow-globe-seasons-1080p60.mp4'

/** The folders a build makes. */
const FOLDERS = ['film', 'fonts', 'img']

/** The kinds of file a built page holds. Anything else fails check 4. */
const KINDS = [/^index\.html$/, /^page\.css$/, /^page\.js$/, /^MANIFEST\.sha256$/, /^fonts\/[\w.-]+\.woff2$/, /^fonts\/OFL\.txt$/, /^img\/[\w.-]+\.webp$/, /^film\/[\w.-]+\.mp4$/]
const TEXT = /\.(html|css|js|txt|sha256)$/

/** The files a build copies as they are, each with the file of this repository it is copied from. Check 2 holds each
    to that file by its SHA-256. The styles and the script of a built page are then the ones this commit holds, so what
    they do is read once, in review/src, and not anew in every built folder. */
const COPIED = [
  ['page.css', 'review/src/page.css'],
  ['page.js', 'review/src/page.js'],
  ['fonts/jost-latin-wght-normal.woff2', 'public/fonts/jost-latin-wght-normal.woff2'],
  ['fonts/OFL.txt', 'public/fonts/OFL.txt'],
  [FILM_SMALL, 'review/src/film/snow-globe-seasons-720p60.mp4'],
]

/** The icon line of the head. Its address holds its own data: the tab's sign, a PNG of 32 by 32 px and 931 bytes, as base64.
    Check 2 holds a page to exactly this line, and the address in it to its length and its SHA-256. The empty address
    that earlier builds wrote is named, and fails. */
const ICON_BEGINS = 'data:image/png;base64,'
const ICON_LENGTH = 1266
const ICON_SHA256 = '65e38f7c975c9ec99e68d0169618a9efdda8adbe97d447c2cad35aac2725a672'
const ICON_EMPTY = 'data:,'
const ICON_LINE = (address) => `<link rel="icon" href="${address}">`
const isTheIcon = (address) => address.length === ICON_LENGTH && address.startsWith(ICON_BEGINS) && createHash('sha256').update(address, 'utf8').digest('hex') === ICON_SHA256

/** The policy line of the head. Check 2 holds a page to exactly this line, right after the line of the character set and so
    before anything is fetched. Only the sum in it belongs to the page: the SHA-256 of the text of the one style element. */
const POLICY_LINE = (sum) => `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self' 'sha256-${sum}'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'">`
const CHARSET_LINE = '<meta charset="utf-8">'

/** The script line of the head. Check 2 holds a page to exactly this line and to no other script element: it loads page.js of the folder and has no text of its own. */
const SCRIPT_LINE = '<script src="page.js" defer fetchpriority="high"></script>'
const STYLES_LINE = '<link rel="stylesheet" href="page.css">'

/** The one rule of the one style element: the small copy of the cover as the ground of the poster's box and, where scripts are off, of the film of the noscript part. */
const SMALL_COPY = /^\.player \.poster,\.player noscript \.plain\{background-image:url\((data:image\/webp;base64,[A-Za-z0-9+/]+={0,2})\)\}$/

/** Names that tools leave in pictures and films. The short ones are held to their own case, so that a chance run of bytes does not read as one. */
const TOOLS_AS_WRITTEN = ['Lavf', 'Lavc', 'libav', 'x264', 'x265', 'GPAC', 'GIMP', 'Skia', 'Exif', 'c2pa', 'jumb', 'vips', 'sharp', 'XMP_', 'iTXt', 'tEXt']
const TOOLS_ANY_CASE = ['ffmpeg', 'libx26', 'videolan', 'handbrake', 'mp4box', 'bento4', 'l-smash', 'mainconcept', 'adobe', 'premiere', 'photoshop', 'davinci', 'quicktime', 'imagemagick', 'libvips', 'libwebp', 'inkscape', 'chrome', 'chromium', 'playwright', 'puppeteer', 'swiftshader', 'blender', 'three.js', 'webgl', 'jumbf', 'xpacket', 'xmpmeta', 'icc_profile', 'encoder', 'software', 'creator', 'copyright', 'copyleft']

/** The boxes a film of this page is made of. A box of another kind fails check 4. */
const BOXES = new Set(['ftyp', 'moov', 'mvhd', 'trak', 'tkhd', 'edts', 'elst', 'mdia', 'mdhd', 'hdlr', 'minf', 'vmhd', 'smhd', 'dinf', 'dref', 'url ', 'stbl', 'stsd', 'avc1', 'avcC', 'colr', 'pasp', 'btrt', 'mp4a', 'esds', 'stts', 'stss', 'ctts', 'stsc', 'stsz', 'stco', 'co64', 'sdtp', 'sgpd', 'sbgp', 'free', 'mdat', 'udta', 'meta', 'ilst'])
const INSIDE = new Set(['moov', 'trak', 'edts', 'mdia', 'minf', 'dinf', 'stbl', 'udta'])

function stop(message) {
  console.error(`check: ${message}`)
  process.exit(2)
}

function readArgs(argv) {
  const args = { refuse: [] }
  for (let i = 0; i < argv.length; i += 2) {
    const value = argv[i + 1]
    if (value === undefined) stop(`${argv[i]} needs a value.`)
    if (argv[i] === '--page') args.page = value
    else if (argv[i] === '--dir') args.dir = path.resolve(value)
    else if (argv[i] === '--refuse') args.refuse.push(value.toLowerCase())
    else if (argv[i] === '--try-out') args.tryOut = value
    else stop(`${argv[i]} is not known. The check takes --page, --dir, --refuse and --try-out.`)
  }
  if (args.page !== 'a' && args.page !== 'b') stop('--page is a or b.')
  if (!args.dir || !fs.existsSync(args.dir)) stop('--dir names the built folder.')
  if (!fs.statSync(args.dir).isDirectory()) stop('--dir names a file. It names the built folder.')
  if (args.refuse.length === 0) stop('--refuse gives a word the page must not hold. Give it once for each word.')
  for (const word of args.refuse) if (!/^[\x21-\x7e]{3,}$/.test(word)) stop('A refused word is three or more plain letters.')
  if (args.page === 'a' && !args.tryOut) stop("Page A needs --try-out, the address its one link must have.")
  if (args.page === 'b' && args.tryOut) stop('Page B has no link, so the check takes no --try-out for it.')
  if (args.page === 'b' && new Set(args.refuse).size < 2) stop('Page B is held to two words. Give --refuse twice, once for each.')
  if (args.page === 'a') {
    // The build holds the address to this shape and writes it as the parser read it. The check reads it the same way.
    let address
    try {
      address = new URL(args.tryOut)
    } catch {
      stop('--try-out is not an address.')
    }
    if (!/^https:\/\/[a-z0-9.-]+(:\d+)?(\/|$)/.test(args.tryOut) || address.username || address.password) stop('--try-out is a plain https address.')
    args.tryOut = address.href
  }
  return args
}

function walk(dir, base, found) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    const name = path.relative(base, full).split(path.sep).join('/')
    if (entry.isDirectory()) {
      found.folders.push(name)
      walk(full, base, found)
    } else if (entry.isFile()) found.files.push(name)
    else found.odd.push(name)
  }
  return found
}

// ---------------------------------------------------------------------------------------------------------------
// Searching bytes

const letter = (c) => c >= 97 && c <= 122

/** One pass over the bytes for many patterns. A pattern with `fold` is found in any case. */
function scanner(patterns) {
  const table = new Array(256).fill(null)
  for (const pattern of patterns) {
    const first = pattern.bytes[0]
    for (const c of pattern.fold && letter(first) ? [first, first - 32] : [first]) (table[c] ??= []).push(pattern)
  }
  return (buf) => {
    const hits = []
    const n = buf.length
    for (let i = 0; i < n; i++) {
      const list = table[buf[i]]
      if (list === null) continue
      for (const pattern of list) {
        const want = pattern.bytes
        const len = want.length
        if (i + len > n) continue
        let k = 1
        if (pattern.fold) {
          for (; k < len; k++) {
            let c = buf[i + k]
            if (c >= 65 && c <= 90) c += 32
            if (c !== want[k]) break
          }
        } else {
          for (; k < len; k++) if (buf[i + k] !== want[k]) break
        }
        if (k === len) hits.push({ pattern, at: i, length: len })
      }
    }
    return hits
  }
}

const printable = (c) => c >= 32 && c <= 126

/** The run of printable characters around a place, as text. */
function runAround(buf, at, length, most = 1200) {
  let from = at
  let to = at + length
  while (from > 0 && at - from < 64 && printable(buf[from - 1])) from--
  while (to < buf.length && to - at < most && printable(buf[to])) to++
  return { from, to, text: buf.latin1Slice(from, to) }
}

/** The bytes around a place: as hex, and as text with a dot for every byte that is no letter. */
function around(buf, at, length, reach = 20) {
  const from = Math.max(0, at - reach)
  const to = Math.min(buf.length, at + length + reach)
  const text = Array.from(buf.subarray(from, to), (c) => (printable(c) ? String.fromCharCode(c) : '.')).join('')
  return `bytes ${from} to ${to - 1}: ${buf.subarray(from, to).toString('hex')} |${text}|`
}

/** Runs of 20 or more characters of the kind sentences and labels are made of. Coded picture and sound data gives none by chance. */
const TEXTY = new Uint8Array(256)
for (const c of 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 .,:;/_+=()-') TEXTY[c.charCodeAt(0)] = 1
function textRuns(buf, least = 20) {
  const runs = []
  let length = 0
  for (let i = 0; i <= buf.length; i++) {
    if (i < buf.length && TEXTY[buf[i]]) length++
    else {
      if (length >= least) runs.push({ at: i - length, length })
      length = 0
    }
  }
  return runs
}

// ---------------------------------------------------------------------------------------------------------------
// Films

function boxesOf(buf, from, to, trail, list, wrong) {
  let at = from
  while (at < to) {
    if (at + 8 > to) {
      wrong.push(`${to - at} bytes at ${at} are no box`)
      break
    }
    let size = buf.readUInt32BE(at)
    const type = buf.latin1Slice(at + 4, at + 8)
    let head = 8
    if (size === 1) {
      size = Number(buf.readBigUInt64BE(at + 8))
      head = 16
    } else if (size === 0) size = to - at
    if (size < head || at + size > to) {
      wrong.push(`the box ${JSON.stringify(type)} at ${at} does not fit its place`)
      break
    }
    const box = { type, path: trail + type, at, size, head, end: at + size }
    list.push(box)
    const inside = (skip) => boxesOf(buf, at + head + skip, at + size, `${box.path}/`, list, wrong)
    if (INSIDE.has(type)) inside(0)
    else if (type === 'meta') inside(4)
    else if (type === 'dref' || type === 'stsd') inside(8)
    else if (type === 'avc1' && trail.endsWith('stsd/')) inside(78)
    else if (type === 'mp4a' && trail.endsWith('stsd/')) inside(28)
    else if (type === 'ilst') inside(0)
    else if (trail.endsWith('ilst/')) inside(0)
    at += size
  }
  return list
}

/** Where every sample of every track lies in the file. */
function tracksOf(buf, boxes) {
  const tracks = []
  for (const trak of boxes.filter((box) => box.type === 'trak')) {
    const own = boxes.filter((box) => box.at > trak.at && box.end <= trak.end)
    const one = (type) => own.find((box) => box.type === type)
    const hdlr = one('hdlr')
    const stsz = one('stsz')
    const stsc = one('stsc')
    const stco = one('stco') ?? one('co64')
    if (!hdlr || !stsz || !stsc || !stco) continue
    const kind = buf.latin1Slice(hdlr.at + 16, hdlr.at + 20)
    const avcC = one('avcC')
    const count = buf.readUInt32BE(stsz.at + 16)
    const fixed = buf.readUInt32BE(stsz.at + 12)
    const starts = new Float64Array(count)
    const sizes = new Uint32Array(count)
    const runs = []
    for (let i = 0, n = buf.readUInt32BE(stsc.at + 12); i < n; i++) runs.push([buf.readUInt32BE(stsc.at + 16 + i * 12), buf.readUInt32BE(stsc.at + 20 + i * 12)])
    const chunks = buf.readUInt32BE(stco.at + 12)
    let sample = 0
    for (let chunk = 1, run = 0; chunk <= chunks && sample < count; chunk++) {
      while (run + 1 < runs.length && runs[run + 1][0] <= chunk) run++
      let at = stco.type === 'stco' ? buf.readUInt32BE(stco.at + 16 + (chunk - 1) * 4) : Number(buf.readBigUInt64BE(stco.at + 16 + (chunk - 1) * 8))
      for (let k = 0; k < runs[run][1] && sample < count; k++, sample++) {
        sizes[sample] = fixed || buf.readUInt32BE(stsz.at + 20 + sample * 4)
        starts[sample] = at
        at += sizes[sample]
      }
    }
    tracks.push({ kind, count, starts, sizes, lengthBytes: avcC ? (buf[avcC.at + 12] & 3) + 1 : 0 })
  }
  return tracks
}

const NAL = { 1: 'a coded picture', 5: 'a coded key picture', 6: 'a note beside the picture (SEI)', 7: 'a sequence header', 8: 'a picture header', 9: 'a delimiter', 12: 'filler' }

function unitsOf(buf, track, sample) {
  const units = []
  const end = track.starts[sample] + track.sizes[sample]
  let at = track.starts[sample]
  while (at + track.lengthBytes < end) {
    const length = buf.readUIntBE(at, track.lengthBytes)
    const from = at + track.lengthBytes
    if (length === 0 || from + length > end) break
    units.push({ type: buf[from] & 31, from, to: from + length })
    at = from + length
  }
  return units
}

/** The notes of one SEI unit: [kind, text]. Kind 5 is free text of the encoder, after 16 bytes that name its writer. */
function notesOf(buf, unit) {
  const raw = []
  for (let i = unit.from + 1; i < unit.to; i++) {
    if (buf[i] === 3 && i >= unit.from + 3 && buf[i - 1] === 0 && buf[i - 2] === 0) continue
    raw.push(buf[i])
  }
  const notes = []
  let at = 0
  while (at + 2 < raw.length) {
    let kind = 0
    while (raw[at] === 255) kind += raw[at++]
    kind += raw[at++]
    let size = 0
    while (raw[at] === 255) size += raw[at++]
    size += raw[at++]
    notes.push([kind, kind === 5 ? Buffer.from(raw.slice(at + 16, at + size)).latin1Slice().replace(/\0+$/, '') : ''])
    at += size
  }
  return notes
}

/** Where a byte of a film stands. `coded` is set inside a coded picture: the data of the picture itself, which has no field for text. */
function whereIn(buf, film, at) {
  const box = film.boxes.filter((one) => one.at <= at && at < one.end).pop()
  if (!box) return { text: 'outside every box', coded: null }
  if (box.type !== 'mdat') return { text: `in the box ${box.path}`, coded: null }
  for (const track of film.tracks) {
    let low = 0
    let high = track.count - 1
    while (low < high) {
      const mid = (low + high + 1) >> 1
      if (track.starts[mid] <= at) low = mid
      else high = mid - 1
    }
    if (track.count === 0 || at < track.starts[low] || at >= track.starts[low] + track.sizes[low]) continue
    if (track.kind !== 'vide') return { text: `in mdat, in sound sample ${low + 1} of ${track.count}`, coded: null }
    const unit = unitsOf(buf, track, low).find((one) => one.from <= at && at < one.to)
    const coded = unit && (unit.type === 1 || unit.type === 5) ? { into: at - unit.from, of: unit.to - unit.from } : null
    return { text: `in mdat, in picture sample ${low + 1} of ${track.count}, ${unit ? `in a unit of type ${unit.type} (${NAL[unit.type] ?? 'another kind'})` : 'between its units'}`, coded }
  }
  return { text: 'in mdat, in no sample', coded: null }
}

const placeIn = (buf, film, at) => whereIn(buf, film, at).text

function readFilm(buf) {
  const wrong = []
  const boxes = boxesOf(buf, 0, buf.length, '', [], wrong)
  const film = { boxes, wrong, tracks: tracksOf(buf, boxes), items: [], units: {}, notes: {}, noteTexts: [] }
  for (const box of boxes) {
    if (!BOXES.has(box.type) && !box.path.includes('ilst/')) wrong.push(`a box of a kind this page's films do not have: ${box.path} at ${box.at}`)
    if (box.type === 'hdlr') film.items.push({ what: `handler name in ${box.path}`, at: box.at + 32, text: buf.latin1Slice(box.at + 32, box.end).replace(/\0+$/, '') })
    if (box.type === 'avc1' && box.path.endsWith('stsd/avc1')) film.items.push({ what: `compressor name in ${box.path}`, at: box.at + 51, text: buf.latin1Slice(box.at + 51, box.at + 51 + Math.min(31, buf[box.at + 50])) })
    if (box.type === 'data' && box.path.includes('ilst/')) film.items.push({ what: `tag ${JSON.stringify(box.path.split('/').at(-2))} in ${box.path}`, at: box.at + 16, text: buf.latin1Slice(box.at + 16, box.end) })
    if (box.type === 'url ' && box.size > 12) film.items.push({ what: `an address in ${box.path}`, at: box.at + 12, text: buf.latin1Slice(box.at + 12, box.end) })
    if (box.type === 'colr' && !['nclx', 'nclc'].includes(buf.latin1Slice(box.at + 8, box.at + 12))) wrong.push(`a colour profile in ${box.path} at ${box.at}`)
  }
  for (const track of film.tracks.filter((one) => one.kind === 'vide' && one.lengthBytes)) {
    for (let sample = 0; sample < track.count; sample++) {
      for (const unit of unitsOf(buf, track, sample)) {
        film.units[unit.type] = (film.units[unit.type] ?? 0) + 1
        if (unit.type !== 6) continue
        for (const [kind, text] of notesOf(buf, unit)) {
          film.notes[kind] = (film.notes[kind] ?? 0) + 1
          if (kind === 5) film.noteTexts.push(text)
        }
      }
    }
  }
  return film
}

// ---------------------------------------------------------------------------------------------------------------
// Pictures

/** The parts of a WebP file. A plain picture is one part of picture data, or a header with picture data and its alpha. */
function readWebp(buf) {
  const wrong = []
  if (buf.length < 20 || buf.latin1Slice(0, 4) !== 'RIFF' || buf.latin1Slice(8, 12) !== 'WEBP') return { parts: [], wrong: ['it is no WebP file'] }
  if (buf.readUInt32LE(4) + 8 !== buf.length) wrong.push('its length is not the one its head names')
  const parts = []
  let at = 12
  while (at + 8 <= buf.length) {
    const type = buf.latin1Slice(at, at + 4)
    const size = buf.readUInt32LE(at + 4)
    parts.push(type)
    if (!['VP8 ', 'VP8L', 'VP8X', 'ALPH'].includes(type)) wrong.push(`a part ${JSON.stringify(type)} of ${size} bytes at ${at}`)
    if (type === 'VP8X' && buf[at + 8] & 0b00101110) wrong.push('its header announces a colour profile, EXIF, XMP or movement')
    at += 8 + size + (size & 1)
  }
  if (at !== buf.length) wrong.push('bytes stand behind its last part')
  return { parts, wrong }
}

/** The parts of a PNG file that hold a picture and no text: the header, the colours, their transparency, the size of a pixel, the data, the end. */
const PNG_PARTS = ['IHDR', 'PLTE', 'tRNS', 'pHYs', 'IDAT', 'IEND']

function readPng(buf) {
  const wrong = []
  if (buf.length < 33 || !buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) || buf.readUInt32BE(8) !== 13 || buf.latin1Slice(12, 16) !== 'IHDR') return { parts: [], wrong: ['it is no PNG file'], width: 0, height: 0 }
  const parts = []
  let at = 8
  let ended = false
  while (at + 12 <= buf.length && !ended) {
    const size = buf.readUInt32BE(at)
    const type = buf.latin1Slice(at + 4, at + 8)
    parts.push(type)
    if (!PNG_PARTS.includes(type)) wrong.push(`a part ${JSON.stringify(type)} of ${size} bytes at ${at}`)
    if (at + 12 + size > buf.length) {
      wrong.push(`its part ${JSON.stringify(type)} at ${at} runs past its end`)
      break
    }
    ended = type === 'IEND'
    at += 12 + size
  }
  if (!ended) wrong.push('it has no end part')
  else if (at !== buf.length) wrong.push('bytes stand behind its last part')
  return { parts, wrong, width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) }
}

// ---------------------------------------------------------------------------------------------------------------
// Addresses

const NAMES_OF_ADDRESSES = new Set(['href', 'src', 'poster', 'action', 'formaction', 'data', 'cite', 'background', 'manifest', 'ping', 'xlink:href', 'data-film', 'data-small'])
const unescapeHtml = (text) => text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (whole, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (whole, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&')

/** The markup of a built page has one plain form: `<!doctype html>` at the top, an end tag as `</name>`, a start tag
    as `<name attribute="value" attribute>`, the names of tags in small letters, every value in double quotes, and
    neither "<" nor ">" inside a value. The check reads that form and no other. So every "<" of index.html begins
    something read here, or it is counted as unread and fails check 2: a tag the check cannot read is a tag whose
    addresses it cannot see. */
const START_TAG = /<([a-z][a-z0-9]*)((?:\s+[a-zA-Z][a-zA-Z0-9:-]*(?:="[^"<>]*")?)*)\s*\/?>/y
const END_TAG = /<\/[a-z][a-z0-9]*>/y
const ATTRIBUTE = /\s+([a-zA-Z][a-zA-Z0-9:-]*)(?:="([^"<>]*)")?/g
const DOCTYPE = '<!doctype html>'

function readMarkup(html) {
  const markup = { tags: [], ends: 0, unread: [] }
  for (let at = html.indexOf('<'); at !== -1; at = html.indexOf('<', at + 1)) {
    if (at === 0 && html.startsWith(DOCTYPE)) continue
    END_TAG.lastIndex = at
    if (END_TAG.test(html)) {
      markup.ends++
      continue
    }
    START_TAG.lastIndex = at
    const tag = START_TAG.exec(html)
    if (tag === null) markup.unread.push(at)
    else markup.tags.push({ name: tag[1], text: tag[0], attributes: [...tag[2].matchAll(ATTRIBUTE)].map((one) => [one[1].toLowerCase(), one[2] ?? '']) })
  }
  return markup
}

/** Every address the markup, the styles and the script hold: [address, where]. */
function addressesOf(tags, html, css, js) {
  const found = []
  const styles = [[css, 'page.css']]
  for (const tag of tags) {
    for (const [name, asWritten] of tag.attributes) {
      const value = unescapeHtml(asWritten)
      const where = `index.html, ${name} of <${tag.name}>`
      if (NAMES_OF_ADDRESSES.has(name)) found.push([value, where])
      else if (name === 'srcset' || name === 'imagesrcset') for (const part of value.split(',')) found.push([part.trim().split(/\s+/)[0], where])
      else if (name === 'style') styles.push([value, where])
      else if (/^\s*(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value) && !/^[a-z-]+:\s*[\w#-]/i.test(value)) found.push([value.trim(), where])
      else if (/^\s*[a-z][a-z0-9+.-]*:\/\//i.test(value)) found.push([value.trim(), where])
    }
  }
  for (const block of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) styles.push([block[1], 'index.html, a <style>'])
  for (const [text, where] of styles) {
    for (const one of text.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi)) found.push([(one[1] ?? one[2] ?? one[3]).trim(), `${where}, url()`])
    for (const one of text.matchAll(/@import\s+(?:"([^"]*)"|'([^']*)')/gi)) found.push([one[1] ?? one[2], `${where}, @import`])
  }
  // Whatever else names a place on the net, in any of the three files.
  for (const [text, where] of [[html, 'index.html'], [css, 'page.css'], [js, 'page.js']]) {
    for (const one of text.matchAll(/\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`<>)\\]+/gi)) if (!found.some(([address]) => address === one[0])) found.push([one[0], `${where}, in its text`])
    for (const one of text.matchAll(/["'`(=]\s*(\/\/[a-z0-9][^\s"'`<>)\\]*)/gi)) if (!found.some(([address]) => address === one[1])) found.push([one[1], `${where}, in its text`])
  }
  return found
}

// ---------------------------------------------------------------------------------------------------------------
// The run

const args = readArgs(process.argv.slice(2))
const found = walk(args.dir, args.dir, { files: [], folders: [], odd: [] })
if (found.files.length === 0) stop('--dir names a folder that holds no file. It names the built folder.')
found.files.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
found.folders.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
const pageA = args.page === 'a' ? JSON.parse(fs.readFileSync(path.join(here, 'src', 'page-a', 'page-a.json'), 'utf8')) : null
const fullHd = args.page === 'b' ? FULL_HD_B : pageA.film.sha256

/** What a build of this page writes: the names of its files, from the lists the build itself reads. */
const written = new Set(['index.html', 'page.css', 'page.js', 'MANIFEST.sha256', ...COPIED.map(([file]) => file), args.page === 'b' ? FILM_B : pageA.film.path])
for (const picture of JSON.parse(fs.readFileSync(path.join(here, 'src', 'pictures.json'), 'utf8')).pictures) for (const wide of picture.widths) written.add(`img/${picture.name}-${wide}.webp`)

const words = []
args.refuse.forEach((word, index) => {
  const bytes = Buffer.from(word, 'latin1')
  words.push({ word: index + 1, form: 'plain letters', bytes, fold: true })
  words.push({ word: index + 1, form: 'UTF-16', bytes: Buffer.from(Array.from(bytes).flatMap((c, i) => (i ? [0, c] : [c]))), fold: true })
})
const findWords = scanner(words)
const findTools = scanner([...TOOLS_AS_WRITTEN.map((name) => ({ name, bytes: Buffer.from(name, 'latin1'), fold: false })), ...TOOLS_ANY_CASE.map((name) => ({ name, bytes: Buffer.from(name, 'latin1'), fold: true }))])

const failed = new Set()
const lines = { 1: [], 2: [], 3: [], 4: [], 5: [], 6: [] }
const say = (no, line) => lines[no].push(`   ${line}`)
const miss = (no, line) => {
  failed.add(no)
  lines[no].push(`   FAILS: ${line}`)
}

// One pass over the files: each is read once.
const facts = new Map()
let wordHits = 0
let total = 0
const stamps = []
const chance = []
const count4 = { pictures: 0, films: 0, items: 0 }
/** The shortest line that counts as a tool's record where it stands inside a coded picture. The stamps found in these films have 12 characters and more. */
const RECORD = 12

function searchWords(buf, name, film) {
  for (const hit of findWords(buf)) {
    wordHits++
    const line = `word ${hit.pattern.word} as ${hit.pattern.form} in ${name} at byte ${hit.at}${film ? `, ${placeIn(buf, film, hit.at)}` : ''}. ${around(buf, hit.at, hit.length)}`
    if (args.page === 'b') miss(3, line)
    else say(3, `found, not held: ${line}`)
  }
}

/** Check 4 for the bytes of one picture or film: names of tools, and runs that read as text. */
function searchRecords(buf, name, film, mayStamp) {
  const spans = []
  const hits = findTools(buf)
  for (const hit of hits) {
    const run = runAround(buf, hit.at, hit.length)
    const rest = buf.latin1Slice(hit.at, run.to)
    const stamp = /^x264 - core \d+/.exec(rest) ? rest : (/^Lavf\d+\.\d+\.\d+/.exec(rest) ?? /^Lavc\d+\.\d+\.\d+(?: libx264)?/.exec(rest) ?? [null])[0]
    if (!stamp || spans.some((span) => span.from <= hit.at && hit.at < span.to)) continue
    spans.push({ from: hit.at, to: hit.at + stamp.length })
    const place = film ? placeIn(buf, film, hit.at) : 'in its bytes'
    if (mayStamp) stamps.push({ file: name, at: hit.at, place, text: stamp })
    else miss(4, `${name} carries a stamp at byte ${hit.at}, ${place}: ${JSON.stringify(stamp.slice(0, 80))}`)
  }
  for (const hit of hits) {
    if (spans.some((span) => span.from <= hit.at && hit.at < span.to)) continue
    const where = film ? whereIn(buf, film, hit.at) : null
    const run = runAround(buf, hit.at, hit.length)
    if (where?.coded && !hit.pattern.fold && run.to - run.from < RECORD) {
      // Inside the coded data of a picture, and no line of text: letters that came up by chance. Printed, so that it is seen.
      chance.push({ file: name, bytes: buf.length })
      say(4, `found, and no record: the ${hit.length} letters ${JSON.stringify(hit.pattern.name)} in ${name} at byte ${hit.at}, ${where.text}, ${where.coded.into} bytes into its ${where.coded.of}. ${around(buf, hit.at, hit.length)}`)
      say(4, `  They stand inside the coded data of a picture, which has no field for text, and the letters around them make a run of ${run.to - run.from} (${JSON.stringify(run.text)}). A tool's record is a line of ${RECORD} characters or more, and it stands in a box, in a note beside a picture or in a sound sample: there it fails.`)
      continue
    }
    miss(4, `${name} names a tool at byte ${hit.at}${where ? `, ${where.text}` : ''}: ${JSON.stringify(hit.pattern.name)}. ${around(buf, hit.at, hit.length)}`)
  }
  for (const run of textRuns(buf)) {
    if (spans.some((span) => span.from <= run.at && run.at < span.to)) continue
    miss(4, `${name} holds a run of ${run.length} characters that reads as text at byte ${run.at}${film ? `, ${placeIn(buf, film, run.at)}` : ''}: ${JSON.stringify(buf.latin1Slice(run.at, run.at + Math.min(run.length, 80)))}`)
  }
  return spans
}

function checkPicture(buf, name, kind = 'webp') {
  count4.pictures++
  const picture = kind === 'png' ? readPng(buf) : readWebp(buf)
  for (const line of picture.wrong) miss(4, `${name}: ${line}`)
  searchRecords(buf, name, null, false)
  return picture.parts.join('+') + (kind === 'png' ? `, ${picture.width} by ${picture.height} px` : '')
}

let index = null
for (const file of found.files) {
  const buf = fs.readFileSync(path.join(args.dir, file))
  const fact = { bytes: buf.length, sha256: createHash('sha256').update(buf).digest('hex') }
  facts.set(file, fact)
  total += buf.length
  if (file === 'index.html') index = buf.toString('utf8')

  const film = file.endsWith('.mp4') ? readFilm(buf) : null

  // Check 3: the name of the file, its bytes, and in text also what stands behind signs.
  searchWords(Buffer.from(file, 'utf8'), `the name ${file}`, null)
  searchWords(buf, file, film)
  if (TEXT.test(file)) {
    const text = buf.toString('utf8')
    const plain = text
      .replace(/&#x([0-9a-f]+);?/gi, (whole, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)))
      .replace(/&#(\d+);?/g, (whole, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
      .replace(/%([0-9a-f]{2})/gi, (whole, n) => String.fromCharCode(parseInt(n, 16)))
      .replace(/\\u\{([0-9a-f]{1,6})\}/gi, (whole, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)))
      .replace(/\\u([0-9a-f]{4})/gi, (whole, n) => String.fromCharCode(parseInt(n, 16)))
      .replace(/\\x([0-9a-f]{2})/gi, (whole, n) => String.fromCharCode(parseInt(n, 16)))
      .replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '')
    if (plain !== text) searchWords(Buffer.from(plain, 'utf8'), `${file}, with what stands behind its signs written out`, null)
    let n = 0
    for (const one of text.matchAll(/data:([^,;"'()\s]*)(?:;[^,"'()\s]*)?;base64,([A-Za-z0-9+/=]+)/g)) {
      const inner = Buffer.from(one[2], 'base64')
      n++
      searchWords(inner, `${file}, picture ${n} written into it, unpacked`, null)
      fact.inner = (fact.inner ?? []).concat(`${inner.length} bytes, ${checkPicture(inner, `${file}, picture ${n} written into it`, one[1] === 'image/png' ? 'png' : 'webp')}`)
    }
  }

  // Check 4.
  if (!KINDS.some((kind) => kind.test(file))) miss(4, `${file} is of a kind a built page does not hold.`)
  if (file.endsWith('.webp')) fact.parts = checkPicture(buf, file)
  if (film) {
    count4.films++
    const isFullHd = fact.sha256 === fullHd
    fact.film = film
    fact.fullHd = isFullHd
    for (const line of film.wrong) miss(4, `${file}: ${line}`)
    const spans = searchRecords(buf, file, film, isFullHd)
    for (const item of film.items) {
      count4.items++
      const stamped = spans.some((span) => span.from >= item.at && span.from < item.at + Math.max(1, item.text.length))
      const label = /^(VideoHandler|SoundHandler|)$/.test(item.text)
      if (!stamped && !label) miss(4, `${file}: ${item.what} at byte ${item.at} reads ${JSON.stringify(item.text.slice(0, 80))}`)
      fact.items = (fact.items ?? []).concat(`${item.what}: ${item.text === '' ? 'empty' : JSON.stringify(item.text)}${stamped ? ' (a stamp, below)' : ''}`)
    }
    for (const kind of Object.keys(film.notes)) if (!['0', '1', '5', '6'].includes(kind)) miss(4, `${file}: ${film.notes[kind]} notes of kind ${kind} beside its pictures`)
    for (const text of film.noteTexts) if (!(isFullHd && /^x264 - core \d+/.test(text))) miss(4, `${file}: free text beside a picture: ${JSON.stringify(text.slice(0, 80))}`)
  }
}

const listOf = (object) => Object.entries(object).map(([key, n]) => `${key}: ${n}`).join(', ') || 'none'

// 1
{
  const listed = new Map()
  const manifest = path.join(args.dir, 'MANIFEST.sha256')
  if (!facts.has('MANIFEST.sha256')) miss(1, 'MANIFEST.sha256 is not there.')
  else {
    const rows = fs.readFileSync(manifest, 'utf8').split('\n')
    if (rows.pop() !== '') miss(1, 'MANIFEST.sha256 does not end with the end of a line.')
    let before = null
    for (const row of rows) {
      const parts = /^([0-9a-f]{64}) {2}(\S.*)$/.exec(row)
      if (!parts) {
        miss(1, `A line of the list is not "<SHA-256>  <path>": ${JSON.stringify(row.slice(0, 90))}`)
        continue
      }
      if (listed.has(parts[2])) miss(1, `${parts[2]} is listed twice.`)
      if (before !== null && !(before < parts[2])) miss(1, `${parts[2]} stands out of the order of the paths.`)
      before = parts[2]
      listed.set(parts[2], parts[1])
    }
  }
  const beside = found.files.filter((file) => file !== 'MANIFEST.sha256')
  let truthful = 0
  for (const file of beside) {
    if (!listed.has(file)) miss(1, `${file} is in the folder and not in the list.`)
    else if (listed.get(file) !== facts.get(file).sha256) miss(1, `${file} has SHA-256 ${facts.get(file).sha256}, the list says ${listed.get(file)}.`)
    else truthful++
  }
  for (const file of listed.keys()) if (!facts.has(file)) miss(1, `${file} is in the list and not in the folder.`)
  for (const name of found.odd) miss(1, `${name} is neither a file nor a folder.`)
  say(1, `${beside.length} files stand in the folder beside the list, ${listed.size} are listed, ${truthful} have the SHA-256 the list names.`)
  // What a build writes, and nothing else: a file or a folder beyond it fails, also where the list names it.
  let known = 0
  for (const file of found.files) {
    if (written.has(file)) known++
    else miss(1, `${file} is not a file that a build of page ${args.page.toUpperCase()} writes.`)
  }
  for (const file of written) if (!facts.has(file)) miss(1, `${file} is a file that a build of page ${args.page.toUpperCase()} writes, and it is not in the folder.`)
  for (const folder of found.folders) if (!FOLDERS.includes(folder)) miss(1, `${folder}/ is not a folder that a build makes.`)
  say(1, `A build of page ${args.page.toUpperCase()} writes ${written.size} files into the folder and its ${FOLDERS.length} folders ${FOLDERS.join(', ')}. ${known} of them are there, with ${found.files.length - known} other files and ${found.folders.filter((folder) => !FOLDERS.includes(folder)).length} other folders.`)
  if (facts.has('MANIFEST.sha256')) say(1, `MANIFEST.sha256 itself: ${facts.get('MANIFEST.sha256').bytes} bytes, SHA-256 ${facts.get('MANIFEST.sha256').sha256}`)
}

// 2
{
  // The files the build copies as they are: each is the file of this repository, byte for byte.
  let copied = 0
  for (const [file, from] of COPIED) {
    const source = path.join(root, from)
    if (!facts.has(file)) miss(2, `${file} is not in the folder.`)
    else if (!fs.existsSync(source)) miss(2, `${from} is not in this repository, so ${file} is held to nothing.`)
    else {
      const sum = createHash('sha256').update(fs.readFileSync(source)).digest('hex')
      if (sum === facts.get(file).sha256) copied++
      else miss(2, `${file} is not ${from} of this repository. It has SHA-256 ${facts.get(file).sha256}, and that file has ${sum}.`)
    }
  }
  say(2, `${copied} of the ${COPIED.length} files a build copies as they are have the SHA-256 of their source in this repository: page.css, page.js and the 720p film of review/src, the typeface and its license of public/fonts.`)
  const read = (file) => (facts.has(file) ? fs.readFileSync(path.join(args.dir, file), 'utf8') : '')
  const html = read('index.html')
  const js = read('page.js')
  // The markup, read in the one form a build writes. What does not have that form is not read, and fails.
  const markup = readMarkup(html)
  for (const at of markup.unread) miss(2, `index.html holds a "<" that does not begin a tag as a build writes it, at character ${at}: ${JSON.stringify(html.slice(at, at + 70))}. A tag the check cannot read is a tag whose addresses it cannot see.`)
  say(2, `index.html holds ${html.split('<').length - 1} times "<": ${html.startsWith(DOCTYPE) ? 1 : 0} for ${DOCTYPE} at the top, ${markup.tags.length} for start tags and ${markup.ends} for end tags, each in the one form a build writes, and ${markup.unread.length} that the check cannot read.`)
  const all = addressesOf(markup.tags, html, read('page.css'), js)
  let inside = 0
  let inner = 0
  let icons = 0
  const outside = []
  const distinct = new Set()
  // The one style element and its one rule. Its text is what the policy's sum is taken of.
  const styleElements = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi)]
  const styleOpened = html.split(/<style\b/i).length - 1
  const styleText = styleElements.length === 1 && styleOpened === 1 ? styleElements[0][1] : null
  const smallCopy = styleText === null ? null : (SMALL_COPY.exec(styleText)?.[1] ?? null)
  let smalls = 0
  for (const [address, where] of all) {
    if (/^data:/i.test(address)) {
      inner++
      if (isTheIcon(address) && where === 'index.html, href of <link>') icons++
      else if (smallCopy !== null && address === smallCopy && where === 'index.html, a <style>, url()') smalls++
      else miss(2, `An address that holds its own data, other than the cover's small picture in the style element and the head's icon, which is held by its SHA-256: ${where}: ${address.slice(0, 60)}`)
      continue
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(address) || address.startsWith('//')) {
      outside.push([address, where])
      continue
    }
    const file = address.replace(/[?#].*$/, '')
    const whole = path.posix.normalize(file)
    if (file === '' || address.startsWith('/') || address.includes('\\') || whole.startsWith('..') || whole !== file) miss(2, `An address that is not a plain path inside the folder: ${where}: ${JSON.stringify(address)}`)
    else if (!facts.has(whole)) miss(2, `An address that names no file of the folder: ${where}: ${address}`)
    else {
      inside++
      distinct.add(whole)
    }
  }
  say(2, `${all.length} addresses stand in index.html, page.css and page.js. ${inside} are paths inside the folder and name ${distinct.size} of its files, all there. ${inner} hold their own data: the cover's small picture in the style element and the head's icon.`)
  // The icon. A page that names none lets the browser ask the root of its host for /favicon.ico by itself, and that
  // request leaves the folder. So the head names one that holds its own data, the tab's sign: one line, once, and the
  // address in it is held by its length and its SHA-256. The empty address of earlier builds fails.
  const head = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html)?.[1] ?? ''
  const iconTags = markup.tags.filter((tag) => tag.name === 'link' && tag.attributes.some(([name, value]) => name === 'rel' && /icon/i.test(value)))
  const iconAddress = iconTags.length === 1 ? (iconTags[0].attributes.find(([name]) => name === 'href')?.[1] ?? null) : null
  const shownIcon = ICON_LINE(`${ICON_BEGINS}...`)
  const iconHeld = iconAddress !== null && isTheIcon(iconAddress)
  if (iconTags.length === 0) miss(2, `The head lacks the icon line ${shownIcon}. Without it a browser asks the root of the host for /favicon.ico, and that request leaves the folder.`)
  else if (iconAddress === ICON_EMPTY) miss(2, `The icon line holds the empty address ${ICON_EMPTY} of an earlier build. It is to hold the tab's sign: ${ICON_LENGTH} characters with the SHA-256 ${ICON_SHA256}.`)
  else if (iconAddress !== null && !iconHeld) miss(2, `The icon line holds an address of ${iconAddress.length} characters with the SHA-256 ${createHash('sha256').update(iconAddress, 'utf8').digest('hex')}. It is to hold the tab's sign: ${ICON_LENGTH} characters with the SHA-256 ${ICON_SHA256}.`)
  if (iconTags.length !== 1 || !iconHeld || iconTags[0].text !== ICON_LINE(iconAddress) || !head.includes(iconTags[0].text) || icons !== 1) miss(2, `The page names its icon ${iconTags.length} times and holds the sign's address ${icons} times in a <link>. It is to stand once, in the head, as ${shownIcon}.`)
  else say(2, `The head names the page's icon itself, once, as ${shownIcon}: an address of ${ICON_LENGTH} characters that holds its own data, the tab's sign, and has the SHA-256 it is held to, ${ICON_SHA256}. No request for an icon leaves the folder.`)
  // The policy. One line of the head says what the page may load: its own files, the picture data written into it, the
  // film from memory, and of the styles written into the page the one element whose text has the SHA-256 the line names.
  // It stands right after the line of the character set, so nothing is fetched before it is read.
  {
    const said = html.split(/http-equiv/i).length - 1
    const lineSeen = /<meta\b[^>]*\bhttp-equiv\b[^>]*>/i.exec(html)?.[0] ?? null
    const styled = markup.tags.filter((tag) => tag.attributes.some(([name]) => name === 'style')).length
    const styledAsText = html.split(/\sstyle\s*=/i).length - 1
    if (styleOpened !== 1 || styleElements.length !== 1) miss(2, `The page holds ${styleOpened} style elements. It holds one, with the small copy of the cover.`)
    else {
      if (styleElements[0][0] !== `<style>${styleText}</style>`) miss(2, `The style element is not written as <style>, its text and </style> alone: ${styleElements[0][0].slice(0, 60)}`)
      if (smallCopy === null) miss(2, `The style element holds something other than the one rule of the small copy: ${styleText.slice(0, 80)}`)
      if (!head.includes(`${STYLES_LINE}\n${styleElements[0][0]}\n`)) miss(2, `The style element does not stand in the head, on the line after ${STYLES_LINE}.`)
    }
    if (smalls !== 1) miss(2, `The small copy of the cover stands ${smalls} times as the picture of the style element's rule. It stands there once.`)
    if (styled || styledAsText) miss(2, `The markup holds ${Math.max(styled, styledAsText)} style attributes. A built page holds none: the policy would refuse each.`)
    const sum = styleText === null ? null : createHash('sha256').update(styleText, 'utf8').digest('base64')
    if (said !== 1 || lineSeen === null) {
      miss(2, `The page says http-equiv ${said} times. It says it once, in the policy line.`)
      // Of all http-equiv lines only the policy line passes. Another one can send the visitor elsewhere or change how the page is read.
      for (const tag of markup.tags) if (tag.attributes.some(([name]) => name === 'http-equiv') && (sum === null || tag.text !== POLICY_LINE(sum))) miss(2, `An http-equiv line that is not the policy line: ${tag.text.slice(0, 160)}`)
    } else if (sum !== null) {
      const sumSeen = /'sha256-([^']*)'/.exec(lineSeen)?.[1] ?? null
      if (sumSeen !== null && sumSeen !== sum && lineSeen === POLICY_LINE(sumSeen)) miss(2, `The policy names the sum ${sumSeen}. The text of the style element has the SHA-256 ${sum}, so the browser would refuse it.`)
      else if (lineSeen !== POLICY_LINE(sum)) miss(2, `The policy line is not the page's, letter for letter: ${lineSeen}`)
      if (!html.includes(`<head>\n${CHARSET_LINE}\n${lineSeen}\n`)) miss(2, `The policy line does not stand right after ${CHARSET_LINE} at the top of the head. Whatever stands before it is fetched before the policy is read.`)
    }
    say(2, `The head holds the policy line once, right after ${CHARSET_LINE} and before anything is fetched: ${sum === null ? 'no sum' : POLICY_LINE(sum)}`)
    say(2, `The page holds ${styleOpened} style element, on the line after the one that loads page.css. Its text is the one rule of the cover's small copy (${styleText === null ? 0 : Buffer.byteLength(styleText)} bytes), and its SHA-256 is the sum the policy names. The markup holds ${Math.max(styled, styledAsText)} style attributes.`)
  }
  // Script. The page holds one script element, the line of the head that loads page.js, and that line has no text of
  // its own. No attribute holds script, and no attribute holds a page.
  {
    const scripts = markup.tags.filter((tag) => tag.name === 'script').length
    const scriptsAsText = html.split(/<script/i).length - 1
    const handlers = markup.tags.flatMap((tag) => tag.attributes.filter(([name]) => name.startsWith('on')).map(([name]) => `${name} of <${tag.name}>`))
    const pages = markup.tags.flatMap((tag) => tag.attributes.filter(([name]) => name === 'srcdoc').map(([name]) => `${name} of <${tag.name}>`))
    if (scripts !== 1 || scriptsAsText !== 1) miss(2, `The page holds ${Math.max(scripts, scriptsAsText)} script elements. It holds one: ${SCRIPT_LINE}`)
    if (!head.includes(`\n${SCRIPT_LINE}\n`)) miss(2, `The head lacks the script line, letter for letter and with no text inside: ${SCRIPT_LINE}`)
    for (const one of handlers) miss(2, `An attribute that holds script: ${one}. A built page holds none.`)
    for (const one of pages) miss(2, `An attribute that holds a page: ${one}. A built page holds none.`)
    say(2, `The page holds ${Math.max(scripts, scriptsAsText)} script element, in the head: ${SCRIPT_LINE}. It loads page.js of the folder and has no text of its own. ${handlers.length} attributes begin with "on", ${pages.length} are srcdoc.`)
  }
  const links = markup.tags.filter((tag) => tag.name === 'a').map((tag) => tag.text)
  if (args.page === 'b') {
    for (const [address, where] of outside) miss(2, `An address that leads outside: ${where}: ${address}`)
    if (links.length) miss(2, `Page B has no link, and its markup holds ${links.length}.`)
    say(2, `${outside.length} addresses lead outside the folder. The markup holds ${links.length} links.`)
  } else {
    for (const [address, where] of outside) if (address !== args.tryOut || !/href of <a>/.test(where)) miss(2, `An address that leads outside and is not the one link: ${where}: ${address}`)
    const right = outside.filter(([address, where]) => address === args.tryOut && /href of <a>/.test(where)).length
    if (right !== 1 || links.length !== 1) miss(2, `Page A has one link, to the address given. The markup holds ${links.length} links, ${right} of them to it.`)
    else if (!/\starget="_blank"/.test(links[0]) || !/\srel="[^"]*\bnoopener\b[^"]*"/.test(links[0]) || !/\srel="[^"]*\bnoreferrer\b[^"]*"/.test(links[0])) miss(2, 'The one link does not open a tab of its own, or passes on where it came from.')
    say(2, `${outside.length} address leads outside the folder: the one link, once, to the address given. It opens a tab of its own and passes nothing on.`)
  }
  // The film in the markup. The page plays it without its script too, so the markup names the two films itself.
  // Each of those names is held to the player's own two, and no video element fetches or starts before a press.
  const own = ['data-film', 'data-small'].map((name) => all.find(([, where]) => where === `index.html, ${name} of <div>`)?.[0])
  const sources = all.filter(([, where]) => where === 'index.html, src of <source>')
  const videos = markup.tags.filter((tag) => tag.name === 'video').map((tag) => tag.text)
  if (own.includes(undefined) || own[0] === own[1]) miss(2, 'The player does not name its two films.')
  for (const [address] of sources) if (!own.includes(address)) miss(2, `A <source> names a file that is not one of the player's two films: ${address}`)
  for (const tag of videos) {
    if (!/\spreload="none"/.test(tag)) miss(2, `A video element does not say preload="none": ${tag}`)
    if (/\s(?:src|autoplay)\b/i.test(tag)) miss(2, `A video element names a film itself or starts by itself: ${tag}`)
  }
  for (const [address, where] of all) if (/\.mp4(?:[?#]|$)/i.test(address) && !/^index\.html, (?:data-film of <div>|data-small of <div>|src of <source>)$/.test(where)) miss(2, `A film is named where the check does not expect it: ${where}: ${address}`)
  say(2, `The markup names the film in ${own.length + sources.length} places: the player's two attributes and ${sources.length} <source> lines, for a page whose script has not come and for a browser with scripts off. Each names one of the player's two films. ${videos.length} video elements, each with preload="none"; none names a film itself or starts by itself.`)
  for (const call of ['import(', 'importScripts', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'new Worker', 'document.cookie', 'localStorage', 'sessionStorage', 'indexedDB']) if (js.includes(call)) miss(2, `page.js holds ${call}, which the player has no use for.`)
  say(2, `page.js asks the host in ${js.split('fetch(').length - 1} place, for the film the player's own attributes name.`)
}

// 3
{
  const what = `${args.refuse.length} words, in any case, as plain letters and as UTF-16, in the names and in every byte of ${found.files.length} files (${total} bytes), and in the text files also behind character references, percent signs and backslashes`
  if (args.page === 'b') say(3, `${wordHits} matches of ${what}.`)
  else say(3, `Page A is not held to this point. ${wordHits} matches of ${what}.`)
}

// 4
{
  say(4, `${count4.pictures} pictures, each made of picture data alone${facts.get('index.html')?.inner ? ` (${facts.get('index.html').inner.length} of them are written into index.html: ${facts.get('index.html').inner.join('; ')})` : ''}; no EXIF, no XMP, no colour profile, no name of a tool, no run that reads as text.`)
  for (const [file, fact] of facts) {
    if (!fact.film) continue
    const kinds = new Map()
    for (const box of fact.film.boxes) kinds.set(box.type, (kinds.get(box.type) ?? 0) + 1)
    say(4, `${file}${fact.fullHd ? ", the page's Full HD film as held by its SHA-256" : ''}: ${fact.film.boxes.length} boxes (${[...kinds].map(([type, n]) => (n > 1 ? `${type.trim()} x${n}` : type.trim())).join(' ')}).`)
    say(4, `  tracks: ${fact.film.tracks.map((track) => `${track.kind} with ${track.count} samples`).join(', ')}. Units in the picture samples by type: ${listOf(fact.film.units)}. Notes beside the pictures by kind: ${listOf(fact.film.notes)}.`)
    for (const item of fact.items ?? []) say(4, `  ${item}`)
    const own = stamps.filter((stamp) => stamp.file === file)
    if (!own.length) say(4, '  stamps of tools: none.')
    const texts = new Map()
    for (const stamp of own) texts.set(stamp.text, (texts.get(stamp.text) ?? []).concat(stamp))
    for (const [text, places] of texts) {
      say(4, `  stamp let pass, ${places.length} ${places.length === 1 ? 'time' : 'times'}: ${text}`)
      for (const stamp of places) say(4, `    at byte ${stamp.at}, ${stamp.place}`)
      const address = /https?:\/\/[^\s]+/.exec(text)
      if (address) say(4, `    it carries its makers' address ${address[0]}: it stands in film data, where no browser follows it.`)
    }
  }
  if (count4.films !== 2) miss(4, `A built page holds two films, this folder holds ${count4.films}.`)
  if (![...facts.values()].some((fact) => fact.fullHd)) miss(4, "None of the films is the page's Full HD film by its SHA-256.")
  say(4, `${count4.films} films, ${count4.items} text fields in their boxes, ${stamps.length} stamps let pass, all in the page's Full HD film.`)
  if (chance.length) {
    const short = TOOLS_AS_WRITTEN.filter((name) => name.length === 4).length
    const bytes = [...new Map(chance.map((one) => [one.file, one.bytes])).values()].reduce((sum, n) => sum + n, 0)
    say(4, `${chance.length} ${chance.length === 1 ? 'run of letters' : 'runs of letters'} inside coded pictures printed above as no record. By arithmetic: ${short} names of four letters, each held to its own case, come up by chance about ${((short * bytes) / 2 ** 32).toFixed(2)} times in ${bytes} bytes.`)
  }
}

// 5
{
  const over = [...facts].filter(([, fact]) => fact.bytes > MIB_100)
  const largest = [...facts].sort((a, b) => b[1].bytes - a[1].bytes)[0]
  if (args.page === 'b') {
    for (const [file, fact] of over) miss(5, `${file} has ${fact.bytes} bytes, which is over 100 MiB (${MIB_100}).`)
    say(5, `${over.length} of ${found.files.length} files are over 100 MiB (${MIB_100} bytes). The largest is ${largest[0]} with ${largest[1].bytes} bytes, ${MIB_100 - largest[1].bytes} under it. The folder holds ${total} bytes.`)
  } else {
    for (const [file, fact] of over) {
      if (fact.fullHd) say(5, `Over 100 MiB, and named: ${file} with ${fact.bytes} bytes, page A's Full HD film as held by its SHA-256.`)
      else miss(5, `${file} has ${fact.bytes} bytes, which is over 100 MiB (${MIB_100}).`)
    }
    if (total > FOLDER_A) miss(5, `The folder holds ${total} bytes, which is over the ${FOLDER_A} a site on page A's host may have.`)
    say(5, `${over.length} of ${found.files.length} files is over 100 MiB. The folder holds ${total} bytes, ${FOLDER_A - total} under the ${FOLDER_A} of page A's host.`)
  }
}

// 6
{
  if (index === null) miss(6, 'index.html does not stand at the top of the folder.')
  else if (!/^<!doctype html>/i.test(index)) miss(6, 'index.html does not begin as a page.')
  else say(6, `index.html stands at the top: ${facts.get('index.html').bytes} bytes. ${found.files.filter((file) => file.endsWith('.html')).length} page in the folder.`)
}

const titles = {
  1: 'Every file is listed in MANIFEST.sha256 with its SHA-256, nothing listed is missing, and the folder holds what a build writes and nothing else',
  2: args.page === 'a' ? 'No address leads outside the folder, apart from the one link' : 'No address leads outside the folder',
  3: args.page === 'a' ? 'The refused words (page A is not held to them)' : "The refused words stand in no file's bytes",
  4: 'No picture and no film carries a record of the tool that made it',
  5: args.page === 'a' ? "No file is over 100 MiB, apart from page A's Full HD film" : 'No file is over 100 MiB',
  6: 'index.html stands at the top',
}
console.log(`check: page ${args.page.toUpperCase()} in ${args.dir}`)
for (const no of [1, 2, 3, 4, 5, 6]) {
  console.log(`${no}. ${failed.has(no) ? 'FAILS' : 'passes'}: ${titles[no]}`)
  for (const line of lines[no]) console.log(line)
}
console.log(`check: ${6 - failed.size} of 6 checks pass${failed.size ? `. Failing: ${[...failed].sort().join(', ')}` : ''}.`)
process.exit(failed.size ? 1 : 0)
