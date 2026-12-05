#!/usr/bin/env node
// Builds one of the two review pages of Snow Globe Seasons.
//
//   node review/build.mjs --page b --out review/site
//   node review/build.mjs --page a --out <folder> --try-out <address> --film-a <file>
//
// Page B reads only files of this repository. Page A reads review/src/page-a/ as well, and one file more: its
// Full HD film, given by --film-a. Run twice, each build writes the same bytes. See review/README.md.

import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const src = path.join(here, 'src')

/** Page B's Full HD film: the Portfolio Video, byte for byte. Once it has left the newest tree it is read from this commit. */
const FILM_B = {
  path: 'film/snow-globe-seasons-1080p60.mp4',
  from: 'portfolio/Snow Globe Seasons - Portfolio Video - 1920x1080.mp4',
  commit: 'aa33b04b6042f802b33519d4979b43e7a71d7651',
  bytes: 100837941,
  sha256: 'e9a89538ee71e6299613fff63997278aa01f39db50aebca7fe2a421de3b4266e',
}

/** The 720p copy for phones, on both pages. It was made once (review/README.md) and is held to these bytes. */
const FILM_SMALL = {
  path: 'film/snow-globe-seasons-720p60.mp4',
  from: 'review/src/film/snow-globe-seasons-720p60.mp4',
  bytes: 41273846,
  sha256: '995aeb1042c756be4daaccd7f99f9a110cc2372c14f1f41f4918664096d292b4',
}

/** The tab's sign, on both pages: a PNG of 32 by 32 px. It is written into the page as the address of its icon, so that no
    request is made for it, and is held to these bytes. */
const SIGN = {
  from: 'review/src/sign.png',
  bytes: 931,
  sha256: '8c4143939194330f32d5f6913467e1d2634f17ac915bea2f8903f19883d25c4a',
}

const FONTS = ['jost-latin-wght-normal.woff2', 'OFL.txt']

/** How wide a picture stands in each place, for the browser's choice between its two widths. The cover's third
    entry says what page.css does to the column on a wide screen that is not tall (COLUMN below): there the cover is
    narrower than 1072 px, and a screen of 1280 by 720 px takes the narrower file. A browser that does not read that
    entry passes it over and reads the two after it, which are the whole list of before. */
const SIZES = {
  cover: '(max-width: 480px) calc(100vw - 28px), (max-width: 860px) calc(100vw - 48px), (min-height: 520px) and (max-height: 860px) min(calc(100vw - 48px), clamp(712px, calc((100vh - 236px) * 1.7778), 1072px)), (max-width: 1120px) calc(100vw - 48px), 1072px',
  step: '(max-width: 480px) calc(100vw - 56px), (max-width: 860px) calc(100vw - 76px), (max-width: 1120px) calc((100vw - 118px) * 0.5455), 547px',
  pair: '(max-width: 480px) calc(50vw - 31px), (max-width: 860px) calc(50vw - 41px), (max-width: 1120px) calc((100vw - 118px) * 0.2727 - 3px), 271px',
  early: '(max-width: 480px) calc(50vw - 19px), (max-width: 860px) calc(50vw - 29px), (max-width: 1120px) calc((100vw - 68px) / 3), 351px',
  finished: '(max-width: 480px) calc(100vw - 28px), (max-width: 860px) calc(100vw - 48px), (max-width: 1120px) calc((100vw - 68px) / 3), 351px',
  season: '(max-width: 480px) calc(100vw - 30px), (max-width: 860px) calc(100vw - 50px), (max-width: 1120px) calc(50vw - 34px), 526px',
}

/** The rule of page.css that the cover's third entry repeats, less the 24 px of the column on each side. The build
    holds page.css to it, so that the two do not part. */
const COLUMN = `@media (min-width: 861px) and (min-height: 520px) and (max-height: 860px) {
  :root {
    --column: clamp(760px, calc((100vh - 236px) * 1.7778 + 48px), 1120px);
  }
}`

/** The shape of the address page A's one link may have, held on the text as it is given. */
const PLAIN_HTTPS = /^https:\/\/[a-z0-9.-]+(:\d+)?(\/|$)/

function stop(message) {
  console.error(`build: ${message}`)
  process.exit(1)
}

function readArgs(argv) {
  const known = ['--page', '--out', '--try-out', '--film-a']
  const args = {}
  for (let i = 0; i < argv.length; i += 2) {
    if (!known.includes(argv[i])) stop(`${argv[i]} is not known. The build takes ${known.join(', ')}.`)
    if (argv[i + 1] === undefined) stop(`${argv[i]} needs a value.`)
    args[argv[i]] = argv[i + 1]
  }
  if (args['--page'] !== 'a' && args['--page'] !== 'b') stop('--page is a or b.')
  if (!args['--out']) stop('--out names the folder the page is built into.')
  if (/[\u0000-\u001f\u007f]/.test(args['--out']) || /^\s|\s$/.test(path.basename(path.resolve(args['--out'])))) {
    stop(`--out names the folder the page is built into. ${JSON.stringify(args['--out'])} is not taken: a folder's name neither begins nor ends with a blank, and holds no character that is not printed.`)
  }
  if (args['--page'] === 'b') {
    if (args['--try-out'] || args['--film-a']) stop('Page B takes neither --try-out nor --film-a. It has no link, and its film comes from this repository.')
  } else {
    if (!args['--try-out']) stop("Page A needs --try-out, the address of its one link.")
    if (!args['--film-a']) stop('Page A needs --film-a, its Full HD film.')
    let address
    try {
      address = new URL(args['--try-out'])
    } catch {
      stop('--try-out is not an address.')
    }
    // The text given is held to this shape, and the page gets the address as the parser read it: the link in the page
    // is then the address that was tested, and not a text a browser might read in another way.
    if (!PLAIN_HTTPS.test(args['--try-out']) || address.protocol !== 'https:' || address.username || address.password || /[\s"'<>`\\]/.test(args['--try-out'])) {
      stop('--try-out is a plain https address: https://, a host in small letters, digits, dots and hyphens, a port if it has one, then a slash or nothing.')
    }
    args['--try-out'] = address.href
  }
  return { page: args['--page'], out: path.resolve(args['--out']), tryOut: args['--try-out'], filmA: args['--film-a'] }
}

function sha256Of(file) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    fs.createReadStream(file)
      .on('data', (part) => hash.update(part))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')))
  })
}

async function hold(file, film, what) {
  const stat = fs.statSync(file, { throwIfNoEntry: false })
  if (!stat) stop(`${what} is not there: ${file}`)
  if (!stat.isFile()) stop(`${what} is not a file: ${file}`)
  const bytes = stat.size
  if (bytes !== film.bytes) stop(`${what} has ${bytes} bytes. It is held to ${film.bytes}.`)
  const sha = await sha256Of(file)
  if (sha !== film.sha256) stop(`${what} has SHA-256 ${sha}. It is held to ${film.sha256}.`)
}

/** The bytes and the SHA-256 of a file as a commit holds it. Nothing is written. */
function sumInCommit(commit, file) {
  return new Promise((resolve, reject) => {
    const git = spawn('git', ['-C', root, 'cat-file', 'blob', `${commit}:${file}`], { stdio: ['ignore', 'pipe', 'pipe'] })
    const hash = createHash('sha256')
    let bytes = 0
    let said = ''
    git.stdout.on('data', (part) => {
      hash.update(part)
      bytes += part.length
    })
    git.stderr.on('data', (part) => (said += part))
    git.on('error', reject)
    git.on('close', (code) => (code === 0 ? resolve({ bytes, sha256: hash.digest('hex') }) : reject(new Error(said.trim() || `git ended with ${code}`))))
  })
}

async function holdInCommit(from, film, what) {
  let got
  try {
    got = await sumInCommit(from.commit, from.from)
  } catch (error) {
    stop(`${what} is not in the tree and is not read from commit ${from.commit}: ${error.message}`)
  }
  if (got.bytes !== film.bytes) stop(`${what} has ${got.bytes} bytes in commit ${from.commit}. It is held to ${film.bytes}.`)
  if (got.sha256 !== film.sha256) stop(`${what} has SHA-256 ${got.sha256} in commit ${from.commit}. It is held to ${film.sha256}.`)
}

function fromCommit(commit, file, to) {
  return new Promise((resolve, reject) => {
    const git = spawn('git', ['-C', root, 'cat-file', 'blob', `${commit}:${file}`], { stdio: ['ignore', 'pipe', 'pipe'] })
    let said = ''
    git.stderr.on('data', (part) => (said += part))
    const written = pipeline(git.stdout, fs.createWriteStream(to))
    git.on('error', reject)
    git.on('close', (code) => {
      written.then(() => (code === 0 ? resolve() : reject(new Error(said.trim() || `git ended with ${code}`))), reject)
    })
  })
}

const esc = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function walk(dir, base = dir) {
  const found = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) found.push(...walk(full, base))
    else found.push(path.relative(base, full).split(path.sep).join('/'))
  }
  return found
}

const args = readArgs(process.argv.slice(2))
const words = JSON.parse(fs.readFileSync(path.join(src, 'words.json'), 'utf8'))
const list = JSON.parse(fs.readFileSync(path.join(src, 'pictures.json'), 'utf8'))
const onlyA = args.page === 'a' ? JSON.parse(fs.readFileSync(path.join(src, 'page-a', 'page-a.json'), 'utf8')) : null
const pictures = new Map(list.pictures.map((picture) => [picture.no, picture]))
if (pictures.size !== 23) stop(`pictures.json lists ${pictures.size} pictures. The page has 23.`)
const film = args.page === 'a' ? onlyA.film : FILM_B
if (!film || typeof film !== 'object') stop('src/page-a/page-a.json names no film.')

// The shapes. The names of the pictures, their widths, and the films' paths and bytes go into the markup and into
// paths as they are. So each kind is held to a plain shape here, before anything is written, and a value of another
// shape stops the build and is named.
const shown = (value) => (value === undefined ? 'nothing' : typeof value === 'number' ? String(value) : JSON.stringify(value))
const names = new Set()
for (const picture of list.pictures) {
  if (typeof picture.name !== 'string' || !/^[a-z0-9-]+$/.test(picture.name)) stop(`Picture ${shown(picture.no)} has the name ${shown(picture.name)}. A picture's name is made of small letters, digits and hyphens.`)
  if (names.has(picture.name)) stop(`Two pictures have the name ${shown(picture.name)}.`)
  names.add(picture.name)
  if (!Array.isArray(picture.widths) || picture.widths.length === 0) stop(`Picture ${shown(picture.no)} is listed with the widths ${shown(picture.widths)}. They are a list of whole numbers.`)
  for (const wide of picture.widths) {
    if (!Number.isInteger(wide) || !/^[1-9][0-9]{0,3}$/.test(String(wide))) stop(`Picture ${shown(picture.no)} is listed with the width ${shown(wide)}. A width is a whole number from 1 to 9999.`)
  }
  if (new Set(picture.widths).size !== picture.widths.length) stop(`Picture ${shown(picture.no)} is listed with one width twice: ${shown(picture.widths)}.`)
}
for (const [what, one] of [['The 720p copy', FILM_SMALL], ["The page's Full HD film", film]]) {
  if (typeof one.path !== 'string' || !/^film\/[a-z0-9-]+\.mp4$/.test(one.path)) stop(`${what} has the path ${shown(one.path)}. A film's path is film/, a name of small letters, digits and hyphens, and .mp4.`)
  if (!Number.isSafeInteger(one.bytes) || one.bytes < 1) stop(`${what} is listed with ${shown(one.bytes)} bytes. That is a whole number above 0.`)
}
if (film.path === FILM_SMALL.path) stop(`The two films have the same path, ${shown(film.path)}.`)

// page.css lays the cover's widest file on the film of the noscript part and names it there. The name is the list's,
// so the two are held to each other here.
const cover = pictures.get(1)
if (!cover) stop('pictures.json lists no picture 1. Picture 1 is the cover.')
const laid = `url(img/${cover.name}-${Math.max(...cover.widths)}.webp)`
if (!fs.readFileSync(path.join(src, 'page.css'), 'utf8').includes(laid)) stop(`review/src/page.css does not name the cover's widest file as ${laid}. It lays that file on the film of the noscript part.`)
// Where that film's box is no wider than 960 px, page.css lays the cover's narrower file on it. Its rule counts on a
// file of 960 px and names it.
const narrower = Math.min(...cover.widths)
if (narrower !== 960) stop(`pictures.json gives the cover's narrower file ${narrower} px. review/src/page.css lays that file on the film of the noscript part where the film's box is no wider than 960 px, so the file has to be 960 px wide.`)
if (!fs.readFileSync(path.join(src, 'page.css'), 'utf8').includes(`url(img/${cover.name}-${narrower}.webp)`)) stop(`review/src/page.css does not name the cover's narrower file as url(img/${cover.name}-${narrower}.webp). It lays that file on the film of the noscript part where the film's box is no wider than 960 px.`)
// The cover's sizes word repeats the column's rule for a wide screen that is not tall. The two are held to each other here.
if (!fs.readFileSync(path.join(src, 'page.css'), 'utf8').includes(COLUMN)) stop(`review/src/page.css does not hold the column's rule for a wide screen that is not tall as the build knows it:\n${COLUMN}\nThe cover's sizes word repeats that rule.`)

// Nothing is written until every source is held and the page is composed, so a build that stops leaves nothing behind.
// The folder first: it is not there yet, or it is an empty folder.
let there
try {
  there = fs.statSync(args.out, { throwIfNoEntry: false })
  if (there && there.isDirectory() && fs.readdirSync(args.out).length > 0) stop(`${args.out} is not empty. The page is built into an empty folder.`)
} catch (error) {
  stop(`${args.out} ${error.code === 'ENOTDIR' ? 'lies under a file' : `is not read (${error.code})`}. --out names a folder that is empty or not yet there.`)
}
if (there && !there.isDirectory()) stop(`${args.out} is a file. --out names a folder that is empty or not yet there.`)

// The pictures: each source is there, is read as a picture, is 16 to 9 and is as wide as the widest file made of it.
for (const picture of list.pictures) {
  const file = path.join(root, picture.source)
  if (!fs.existsSync(file)) stop(`Picture ${picture.no} is not there: ${picture.source}`)
  let size
  try {
    size = await sharp(file).metadata()
  } catch {
    stop(`Picture ${picture.no} is not read as a picture: ${picture.source}`)
  }
  const { width, height } = size
  if (Math.abs(width * 9 - height * 16) > 16) stop(`Picture ${picture.no} is ${width} by ${height}. Every picture is 16 to 9.`)
  for (const wide of picture.widths) {
    if (wide > width) stop(`Picture ${picture.no} is ${width} wide and is not made wider (${wide}).`)
  }
}

// The typeface and its license are there.
for (const font of FONTS) {
  if (!fs.existsSync(path.join(root, 'public', 'fonts', font))) stop(`public/fonts/${font} is not there.`)
}

// The tab's sign has its bytes and its sum. The icon line of the head gets it as an address that holds its own data.
const signFrom = path.join(root, SIGN.from)
await hold(signFrom, SIGN, "The tab's sign in review/src")
const sign = fs.readFileSync(signFrom)
if (createHash('sha256').update(sign).digest('hex') !== SIGN.sha256) stop(`The tab's sign in review/src changed while it was read. It is held to ${SIGN.sha256}.`)
const icon = `data:image/png;base64,${sign.toString('base64')}`

// The films: each has its bytes and its sum in the place it is read from.
const smallFrom = path.join(root, FILM_SMALL.from)
const inTree = path.join(root, FILM_B.from)
await hold(smallFrom, FILM_SMALL, 'The 720p copy in review/src/film')
if (args.page === 'a') await hold(args.filmA, film, 'The film given by --film-a')
else if (fs.existsSync(inTree)) await hold(inTree, film, "Page B's Full HD film in portfolio/")
else await holdInCommit(FILM_B, film, "Page B's Full HD film")

// The cover once more, very small and inside the page itself: it stands in the player until the cover's picture has arrived.
// It is the one rule of the one style element in the head. The page's policy lets that element pass by the SHA-256
// of its text, which is computed here, and lets no other style written into the page pass. The rule names two boxes:
// the poster's, and the film of the noscript part, which is the first picture where scripts are off. That film has
// no poster of its own: page.css lays the cover on it whole.
const first = await sharp(path.join(root, cover.source)).resize({ width: 48, height: 27, fit: 'cover' }).webp({ quality: 60, effort: 6 }).toBuffer()
const smallCopy = `.player .poster,.player noscript .plain{background-image:url(data:image/webp;base64,${first.toString('base64')})}`
const sumOfSmallCopy = createHash('sha256').update(smallCopy, 'utf8').digest('base64')

// The page.
function img(no, sizes, more = '') {
  const picture = pictures.get(no)
  if (!picture) stop(`The words name picture ${no}, which pictures.json does not list.`)
  const widths = [...picture.widths].sort((a, b) => a - b)
  const widest = widths[widths.length - 1]
  const set = widths.map((wide) => `img/${picture.name}-${wide}.webp ${wide}w`).join(', ')
  return `<img${more} src="img/${picture.name}-${widest}.webp" srcset="${set}" sizes="${sizes}" width="${widest}" height="${Math.round((widest * 9) / 16)}" alt="${esc(picture.alt)}">`
}
const lazy = ' class="frame" loading="lazy" decoding="async"'

// The player. Its ground works with no script at all: the cover is the summary of a details element, and a press on it
// shows the film that stands next to it, with the browser's own controls. That film is laid out from the start and
// only kept out of sight, so that it stands ready the moment it shows. Where page.js runs, it takes the ground away
// and puts the button in its place.
const mark = '<span class="mark" aria-hidden="true"><svg viewBox="0 0 28 28" focusable="false"><path d="M8 4.6v18.8L23.4 14z"/></svg></span>'
const plain = (more = '') => `<video class="plain" controls playsinline preload="none" controlslist="nodownload"${more}><source src="${FILM_SMALL.path}" type="video/mp4" media="(max-width: 480px)"><source src="${film.path}" type="video/mp4"></video>`

const player = `  <div class="player" id="player" data-state="cover" data-film="${film.path}" data-film-bytes="${film.bytes}" data-small="${FILM_SMALL.path}" data-small-bytes="${FILM_SMALL.bytes}" data-cover="${esc(words.player.cover)}" data-loading="${esc(words.player.loading)}" data-failed="${esc(words.player.failed)}">
    <video id="film" playsinline preload="none" controlslist="nodownload" aria-hidden="true" tabindex="-1"></video>
    <div class="poster">${img(1, SIZES.cover, ' id="poster" fetchpriority="high" decoding="async"')}</div>
    <details class="ground" id="ground">
      <summary class="cover">
        ${mark}
        <span class="status">${esc(words.player.cover)}</span>
      </summary>
    </details>
    ${plain(' id="plain"')}
    <button class="cover" id="cover" type="button" hidden>
      ${mark}
      <span class="status" id="status">${esc(words.player.cover)}</span>
      <span class="pill again">${esc(words.player.again)}</span>
      <span class="bar" id="bar"></span>
    </button>
    <noscript>${plain()}</noscript>
  </div>
  <span class="hidden" id="say" role="status"></span>`

const facts = `  <ul class="facts">
${words.facts.map((fact) => `    <li><b>${esc(fact.value)}</b><span>${esc(fact.label)}</span></li>`).join('\n')}
  </ul>`

const link = onlyA
  ? `\n    <p class="out"><a class="pill" href="${esc(args.tryOut)}" target="_blank" rel="noopener noreferrer">${esc(onlyA.link.label)}</a></p>`
  : ''
const what = `<section class="wrap what">
  <div class="narrow">
    <p class="name">${esc(words.what.name)}</p>
    <h2>${esc(words.what.headline)}</h2>
${words.what.paragraphs.map((paragraph) => `    <p>${esc(paragraph)}</p>`).join('\n')}${link}
  </div>
</section>`

function step(one) {
  const pair = one.pictures.length === 2
  const shown = pair
    ? `<div class="pair">${one.pictures.map((no) => img(no, SIZES.pair, lazy)).join('')}</div>`
    : img(one.pictures[0], SIZES.step, lazy)
  const pic = one.caption
    ? `<figure class="pic">${shown}<figcaption>${esc(one.caption)}</figcaption></figure>`
    : `<div class="pic">${shown}</div>`
  return `    <li class="step">
      ${pic}
      <div><h3>${esc(one.heading)}</h3><p>${esc(one.paragraph)}</p></div>
    </li>`
}
const process_ = `<section class="wrap">
  <p class="name">${esc(words.process.name)}</p>
  <h2>${esc(words.process.headline)}</h2>
  <ol class="steps">
${words.process.steps.map(step).join('\n')}
  </ol>
</section>`

const iterations = `<section class="wrap">
  <p class="name">${esc(words.iterations.name)}</p>
  <h2>${esc(words.iterations.headline)}</h2>
  <p class="narrow">${esc(words.iterations.line)}</p>
  <div class="rows">
${words.iterations.rows
  .map(
    (row) => `    <div class="row">
      <h3>${esc(row.name)}</h3>
      <div class="three">
${row.pictures.map((no, at) => `        <figure>${img(no, at === 2 ? SIZES.finished : SIZES.early, lazy)}<figcaption>${esc(words.iterations.captions[at])}</figcaption></figure>`).join('\n')}
      </div>
    </div>`,
  )
  .join('\n')}
  </div>
</section>`

const reasoning = `<section class="wrap">
  <p class="name">${esc(words.reasoning.name)}</p>
  <h2>${esc(words.reasoning.headline)}</h2>
  <ul class="why">
${words.reasoning.cards.map((card) => `    <li><h3>${esc(card.heading)}</h3><p>${esc(card.text)}</p></li>`).join('\n')}
  </ul>
</section>`

const system = `<section class="wrap">
  <p class="name">${esc(words.system.name)}</p>
  <h2>${esc(words.system.headline)}</h2>
  <p class="narrow">${esc(words.system.line)}</p>
  <div class="seasons">
${words.system.seasons.map((season) => `    <div class="season">${img(season.picture, SIZES.season, lazy)}<div><h3 class="tag">${esc(season.tag)}</h3><p>${esc(season.line)}</p></div></div>`).join('\n')}
  </div>
  <div class="rules">
${words.system.rules.map((rule) => `    <div><h3>${esc(rule.heading)}</h3><p>${esc(rule.text)}</p></div>`).join('\n')}
  </div>
</section>`

const foot = `<footer class="wrap foot">
  <p>${esc(words.footer)}</p>${onlyA ? `\n  <p>${esc(onlyA.footLine)}</p>` : ''}
</footer>`

const slots = {
  language: esc(words.language),
  title: esc(words.title),
  description: esc(words.description),
  lineAboveHeadline: esc(words.lineAboveHeadline),
  headline: esc(words.headline),
  lede: esc(words.lede),
  sumOfSmallCopy,
  icon,
  smallCopy,
  player,
  facts,
  what,
  process: process_,
  iterations,
  reasoning,
  system,
  foot,
}
const frame = fs.readFileSync(path.join(src, 'page.html'), 'utf8')
const html = frame.replace(/\{\{(\w+)\}\}/g, (whole, name) => {
  if (!(name in slots)) stop(`page.html names {{${name}}}, which the build does not fill.`)
  return slots[name]
})
// Now the folder is written.
try {
  for (const dir of ['', 'img', 'fonts', 'film']) fs.mkdirSync(path.join(args.out, dir), { recursive: true })
} catch (error) {
  stop(error.code === 'ENOTDIR' ? `${args.out} is not made: a part of its path is a file.` : `${args.out} is not made (${error.code}).`)
}

// The pictures: each source written anew as WebP in its two widths, 16 to 9, with nothing of the source's metadata.
const webp = { quality: 84, effort: 6, smartSubsample: true }
for (const picture of list.pictures) {
  for (const wide of picture.widths) {
    await sharp(path.join(root, picture.source))
      .resize({ width: wide, height: Math.round((wide * 9) / 16), fit: 'cover' })
      .webp(webp)
      .toFile(path.join(args.out, 'img', `${picture.name}-${wide}.webp`))
  }
}

// The typeface and its license.
for (const font of FONTS) fs.copyFileSync(path.join(root, 'public', 'fonts', font), path.join(args.out, 'fonts', font))

// The films, and each copy held once more.
const small = path.join(args.out, FILM_SMALL.path)
fs.copyFileSync(smallFrom, small)
await hold(small, FILM_SMALL, 'The 720p copy')
if (args.page === 'a') fs.copyFileSync(args.filmA, path.join(args.out, film.path))
else if (fs.existsSync(inTree)) fs.copyFileSync(inTree, path.join(args.out, film.path))
else await fromCommit(FILM_B.commit, FILM_B.from, path.join(args.out, film.path))
await hold(path.join(args.out, film.path), film, "The page's Full HD film")

fs.writeFileSync(path.join(args.out, 'index.html'), html)
fs.copyFileSync(path.join(src, 'page.css'), path.join(args.out, 'page.css'))
fs.copyFileSync(path.join(src, 'page.js'), path.join(args.out, 'page.js'))

// The list of checksums: every file of the folder with its SHA-256, in the order of the paths.
const files = walk(args.out).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
let manifest = ''
let total = 0
for (const file of files) {
  manifest += `${await sha256Of(path.join(args.out, file))}  ${file}\n`
  total += fs.statSync(path.join(args.out, file)).size
}
fs.writeFileSync(path.join(args.out, 'MANIFEST.sha256'), manifest)
total += Buffer.byteLength(manifest)

console.log(`build: page ${args.page.toUpperCase()} in ${args.out}`)
console.log(`build: ${files.length + 1} files, ${total} bytes, ${list.pictures.length} pictures, Full HD film ${film.path} (${film.bytes} bytes)`)
console.log(`build: MANIFEST.sha256 ${createHash('sha256').update(manifest).digest('hex')}`)
