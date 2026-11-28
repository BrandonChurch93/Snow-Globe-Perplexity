// Every place of the handoff that carries the opening's numbers, in one list (order 340).
// The truth is read, never typed: the frames of the opening from the pack that is drawn (render/opening-pack), the
// reference frame, the pack's commit and film A's sound from render/PLAN.json, the frames of film B from the stamp.
// `openingPlaces` says for each place what it holds and what the truth wants; `writeOpeningPlaces` mends the places
// that are words or pins. The stamp and the reference pictures are made by `node tools/handoff.mjs stamp`, never here.
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const comma = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const six = (n) => String(n).padStart(6, '0')
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')

/** The opening's numbers, each from the one place that decides it. */
export function openingTruth(root) {
  const at = (...p) => path.join(root, ...p)
  const pack = readJson(at('render', 'opening-pack', 'manifest.json'))
  const plan = readJson(at('render', 'PLAN.json'))
  const stamp = readJson(at('render', 'STAMP.json'))
  const ref = plan.frames.filter((f) => f.what === 'opening')
  if (ref.length !== 1) throw new Error(`render/PLAN.json names ${ref.length} reference frames of the opening, and one is wanted`)
  const frames = pack.frameCount
  const filmB = stamp.frames['film-b']
  return {
    frames, fps: pack.fps, width: pack.width, height: pack.height, filmB, filmA: filmB + frames, seconds: (filmB + frames) / pack.fps,
    chunks: Math.ceil(frames / 30), refFrame: ref[0].frame, cuts: ref[0].cuts.map((c) => c.name),
    branch: plan.opening.branch, commit: plan.opening.commit, soundA: plan.sound['film-a'],
    files: { 'opening.bin': sha256(at('render', 'opening-pack', 'opening.bin')), 'manifest.json': sha256(at('render', 'opening-pack', 'manifest.json')) },
  }
}

/**
 * The places that are words or pins: a file, a pattern whose groups are the numbers, and what the truth wants in each
 * group. `byHand` names what stands beside the numbers and cannot be read from the truth.
 */
export function wordPlaces(t) {
  return [
    { file: 'RENDER-ON-YOUR-PC.md', what: "film A's frames in the table of the files", re: /(the film with its opening, )([\d,]+)( frames, with sound)/, want: [comma(t.filmA)] },
    { file: 'tools/briefs/p6/master.md', what: "film A's frames", re: /(\(film A, )([\d,]+)( frames\))/, want: [comma(t.filmA)] },
    { file: 'tools/README.md', what: "the opening's frames beside the measures of the earlier pack", re: /(The opening, from the real 4K pack as it was before decision 330 \(867 frames, 29 chunks; the pack now has )(\d+)( frames, since ruling 335, and this was not measured again\))/, want: [String(t.frames)], byHand: 'the megabytes, the dB and the seconds after it are of the pack of 867 frames, and the line says so: they were not measured again' },
    { file: 'render/README.md', what: 'the reference frame in the stamp line', re: /(loop:0,opening:)(\d+)()/, want: [String(t.refFrame)] },
    { file: 'tools/lib/handoff.mjs', what: 'the reference frame in a comment', re: /("the opening frame )(\d+)(")/, want: [String(t.refFrame)] },
    { file: 'tests/handoff.test.ts', what: 'the pins of the tests', re: /(const OPENING_PIN = \{ frames: )(\d+)(, refFrame: )(\d+)(, commit: ')([0-9a-f]{40})(', soundA: ')([0-9a-f]{64})(' \})/, want: [String(t.frames), String(t.refFrame), t.commit, t.soundA] },
    { file: 'tests/master.test.ts', what: "the name of the opening's last chunk", re: /(chunkStem\('opening', )(\d+)(, )(\d+)(\)\)\.toBe\('opening-)(\d{6})(-)(\d{6})('\))/, want: [String(Math.floor((t.frames - 1) / 30) * 30), String(t.frames - 1), six(Math.floor((t.frames - 1) / 30) * 30), six(t.frames - 1)] },
    { file: 'tests/master.test.ts', what: "film A's seconds in a made up case", re: /(finalKbps\(\{ targetMb: 500, seconds: )([\d.]+)(, audioKbps: 320 \}\)\)\.toBeLessThan\(kbps\))/, want: [String(t.seconds)] },
    { file: 'tests/master.test.ts', what: "the opening's frames in a made up case", re: /(failing\(\{ opening: \{ wanted: )(\d+)(, found: )(\d+)( \} \}\))/, want: [String(t.frames), String(t.frames - 1)] },
  ]
}

/** Every place with what it holds and what is wanted. A place that agrees has `ok: true`. */
export function openingPlaces(root) {
  const t = openingTruth(root)
  const at = (...p) => path.join(root, ...p)
  const out = []
  for (const p of wordPlaces(t)) {
    const text = fs.readFileSync(at(p.file), 'utf8')
    const all = [...text.matchAll(new RegExp(p.re.source, 'g'))]
    const m = all[0]
    const has = m ? m.filter((_, i) => i > 0 && i % 2 === 0) : []
    const line = m ? text.slice(0, m.index).split('\n').length : 0
    out.push({ file: p.file, line, what: p.what, has: has.join(' '), want: p.want.join(' '), ok: all.length === 1 && has.join(' ') === p.want.join(' '), ...(all.length === 1 ? {} : { problem: `${all.length} places match, and one is wanted` }), ...(p.byHand ? { byHand: p.byHand } : {}) })
  }
  // what the stamp command makes: read, never written here
  const stamp = readJson(at('render', 'STAMP.json'))
  const made = (what, has, want) => out.push({ file: 'render/STAMP.json', line: 0, what, has: String(has), want: String(want), ok: String(has) === String(want), madeBy: 'node tools/handoff.mjs stamp' })
  made("the opening's frames", stamp.frames.opening, t.frames)
  made("film A's frames", stamp.frames['film-a'], t.filmA)
  made("the pack's frames", stamp.opening.frames, t.frames)
  made("the pack's commit", stamp.opening.commit, t.commit)
  made("the pack's branch", stamp.opening.branch, t.branch)
  for (const name of Object.keys(t.files)) made(`the sha256 of ${name}`, stamp.opening.files[name], t.files[name])
  made("film A's sound", stamp.sound['film-a'], t.soundA)
  const refs = stamp.references.filter((r) => r.what === 'opening')
  made("the opening's reference frames", refs.map((r) => r.frame).join(' '), t.refFrame)
  for (const r of refs) made(`the pack of reference frame ${r.frame}`, r.pack, t.files['opening.bin'])
  const stem = `opening-${six(t.refFrame)}`
  const wanted = [`${stem}.json`, `${stem}-half.webp`, ...t.cuts.map((c) => `${stem}-cut-${c}.webp`)].sort()
  const there = fs.readdirSync(at('render', 'refs')).filter((f) => f.startsWith('opening-')).sort()
  out.push({ file: 'render/refs', line: 0, what: "the files of the opening's reference", has: there.join(' '), want: wanted.join(' '), ok: there.join(' ') === wanted.join(' '), madeBy: 'node tools/handoff.mjs stamp' })
  return out
}

/** Mends the places that are words or pins, and says which files it wrote. The stamp's places are left to the stamp. */
export function writeOpeningPlaces(root) {
  const t = openingTruth(root)
  const wrote = []
  for (const p of wordPlaces(t)) {
    const file = path.join(root, p.file)
    const text = fs.readFileSync(file, 'utf8')
    if ([...text.matchAll(new RegExp(p.re.source, 'g'))].length !== 1) throw new Error(`${p.file}: ${p.what}: the place was not found once, and nothing of it is written`)
    const next = text.replace(p.re, (...m) => m.slice(1, -2).map((part, i) => (i % 2 === 1 ? p.want[(i - 1) / 2] : part)).join(''))
    if (next !== text) {
      fs.writeFileSync(file, next)
      wrote.push(`${p.file}: ${p.what}`)
    }
  }
  return wrote
}
