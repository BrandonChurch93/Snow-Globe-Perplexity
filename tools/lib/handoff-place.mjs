// Order 419, the rule of a place of the tool. The tool never writes through a link, and never empties a file in
// its place.
// - What lies at a place of the tool and is not a plain file (a link, a folder, anything else) is in the way: it is
//   not followed, not written, not emptied and not removed. The one who asks gets the words that say what lies there.
// - A plain file of the tool at its place is replaced by a new file and not emptied, so that a second name of the
//   same file (a hard link) keeps its bytes too.
// How: every look is made with lstat, which sees a link as a link. A whole file is made new under a fresh name in
// the same folder, exclusively, and renamed onto its place. A file that is written line by line is made new and
// exclusively at its place, after the tool's own old plain file there is taken away, and is written through the
// handle of that making and never through its name. So what comes between the look and the write is not followed
// either: the making itself refuses it.
//
// Order 422 (the reader's line 65): between a root of the tool and a file of the tool every folder is a real
// folder. A link or anything else in that chain is in the way and is named, by the same rule: the tool makes no
// folder through it and writes no file beyond it. The root is the clone, taken once when this file is loaded.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { ROOT } from './paths.mjs'

/**
 * What lies at a path, asked with lstat so that a link is seen as a link and is not followed.
 * @returns {'nothing' | 'file' | 'link' | 'folder' | 'other'}
 */
export function whatLies(f) {
  let s
  try {
    s = fs.lstatSync(f, { throwIfNoEntry: false })
  } catch {
    return 'other'
  }
  if (!s) return 'nothing'
  if (s.isSymbolicLink()) return 'link'
  if (s.isFile()) return 'file'
  if (s.isDirectory()) return 'folder'
  return 'other'
}

/** The words for what is in the way at a path. */
export const IN_THE_WAY = { link: 'a link lies at that path', folder: 'a folder lies at that path', other: 'what lies at that path is not a plain file' }

/** '' where nothing or a plain file lies at the path, else the words that say what lies there. */
export function inTheWay(f) {
  const kind = whatLies(f)
  return kind === 'nothing' || kind === 'file' ? '' : IN_THE_WAY[kind]
}

/** The roots of the tool: the clone, as this file finds it when it is loaded, and what a line adds (addRoot). */
const roots = [path.resolve(ROOT)]
/** Adds a root of the tool for this line: a folder that was resolved and looked at once, under which every folder must be a real folder. */
export function addRoot(dir) {
  const full = path.resolve(dir)
  if (!roots.includes(full)) roots.push(full)
  return full
}
/** The names between a root and a path under it, or null where the path lies under no root of the tool. */
function below(full) {
  for (const root of roots) {
    const r = path.relative(root, full)
    if (r === '') return { root, names: [] }
    if (!r.startsWith('..') && !path.isAbsolute(r)) return { root, names: r.split(path.sep).filter(Boolean) }
  }
  return null
}
const ON_THE_WAY = { link: 'a link lies', file: 'a file lies', other: 'something that is not a folder lies' }

/**
 * The folders between a root of the tool and a path, each asked with lstat. Null where every one of them is a real
 * folder or is not there yet, else the first that is not: its path, and the words that say what lies there.
 * A path under no root of the tool is not asked.
 * @returns {{ path: string, words: string } | null}
 */
export function chainWhy(f) {
  const full = path.resolve(f)
  const found = below(path.dirname(full))
  if (!found) return null
  let at = found.root
  for (const name of found.names) {
    at = path.join(at, name)
    const kind = whatLies(at)
    if (kind === 'nothing') return null
    if (kind !== 'folder') return { path: at, words: `${ON_THE_WAY[kind]} at ${at}, where a folder of this tool belongs on the way to that path` }
  }
  return null
}

/**
 * Why a place of the tool cannot be used as it lies: a folder on the way to it is not a real folder, or what lies
 * at the place itself is not a plain file. Null where nothing is in the way.
 * @returns {{ path: string, words: string } | null}
 */
export function placeWhy(f) {
  const chain = chainWhy(f)
  if (chain) return chain
  const words = inTheWay(f)
  return words ? { path: f, words } : null
}

/** The error of a place that is in the way: its message is the words that say what lies there. */
function refusal(f) {
  const why = placeWhy(f)
  return why ? Object.assign(new Error(why.words), { code: 'EINTHEWAY', path: why.path, place: f, inTheWay: why.words }) : null
}

/** Whether an error says that a place of the tool is in the way. */
export const isInTheWay = (e) => e?.code === 'EINTHEWAY'

/**
 * Makes the folders down to `dir`, one by one and never through a link: under a root of the tool every folder on
 * the way is a real folder or is made new here. A link or anything else in the chain is in the way and is thrown.
 */
export function makeFolder(dir) {
  const full = path.resolve(dir)
  const found = below(full)
  if (!found) {
    fs.mkdirSync(full, { recursive: true })
    return
  }
  let at = found.root
  for (const name of found.names) {
    at = path.join(at, name)
    let kind = whatLies(at)
    if (kind === 'nothing') {
      try {
        fs.mkdirSync(at)
      } catch (e) {
        if (e?.code !== 'EEXIST') throw e
      }
      kind = whatLies(at)
    }
    if (kind !== 'folder') {
      const words = `${ON_THE_WAY[kind] ?? ON_THE_WAY.other} at ${at}, where a folder of this tool belongs`
      throw Object.assign(new Error(words), { code: 'EINTHEWAY', path: at, place: full, inTheWay: words })
    }
  }
}

/** A name that nothing has yet, beside the place, in the same folder. */
const freshName = (f) => `${f}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`

/**
 * Puts a whole file at its place. It is made new under a fresh name in the same folder, exclusively, and renamed
 * onto the place. Where a link, a folder or anything that is not a plain file lies at the place, nothing is
 * written and the error says what lies there.
 * @param {string} f
 * @param {string | Uint8Array} data
 */
export function putFile(f, data) {
  const no = refusal(f)
  if (no) throw no
  makeFolder(path.dirname(f))
  const tmp = freshName(f)
  let made = false
  try {
    fs.writeFileSync(tmp, data, { flag: 'wx' })
    made = true
    fs.renameSync(tmp, f)
  } catch (e) {
    if (made) {
      try {
        fs.rmSync(tmp, { force: true })
      } catch {}
    }
    throw e
  }
}

/** Puts a record of the tool at its place, whole, by the road of putFile. This is the handoff's own writer of records. */
export function putJson(f, value) {
  putFile(f, `${JSON.stringify(value, null, 2)}\n`)
}

/**
 * Takes a plain file of the tool away from its place, by its name alone: a second name of the same file keeps its
 * bytes. Where a link, a folder or anything that is not a plain file lies there it is in the way: it is not removed
 * and the error says what lies there.
 * @returns {boolean} whether a file was taken away
 */
export function takeAway(f) {
  const kind = whatLies(f)
  if (kind === 'nothing') return false
  const no = refusal(f)
  if (no) throw no
  fs.rmSync(f)
  return true
}

/**
 * Moves a plain file of the tool onto its place. Where a link, a folder or anything that is not a plain file lies
 * at the place, or the file to move is not a plain file, nothing is moved and the error says what lies there.
 */
export function moveOnto(from, to) {
  const no = refusal(to)
  if (no) throw no
  if (whatLies(from) !== 'file') throw Object.assign(new Error('the file to move is not a plain file'), { code: 'EINTHEWAY', path: from })
  fs.renameSync(from, to)
}

/**
 * Makes the file of a place new, for lines that are written as they come. The tool's own old plain file at the
 * place is taken away first (its name alone: a second name of the same file keeps its bytes), then the file is
 * made exclusively, so that whatever lies there by then is refused and not followed.
 * @returns {number} the handle of the new file, open for adding to
 */
export function freshSlot(f) {
  const no = refusal(f)
  if (no) throw no
  if (whatLies(f) === 'file') fs.rmSync(f, { force: true })
  return fs.openSync(f, 'ax')
}

/**
 * Order 422, point 2: adds lines to a running file of the tool (a log) by its name, and never through a link.
 * Where nothing lies at the place, the file is made new and exclusively. A plain file there is added to; where it
 * has a second name, its bytes are first put into a new file at the place, so that the file under the other name
 * keeps the bytes it had and gains no line, and the log at its place still holds what it held. Where a link, a
 * folder or anything that is not a plain file lies at the place, or on the way to it, nothing is written and the
 * error says what lies there.
 */
export function addLines(f, text) {
  const no = refusal(f)
  if (no) throw no
  const s = fs.lstatSync(f, { throwIfNoEntry: false })
  let fd
  if (!s) {
    makeFolder(path.dirname(f))
    fd = fs.openSync(f, 'ax')
  } else {
    if (s.nlink > 1) putFile(f, fs.readFileSync(f))
    fd = fs.openSync(f, fs.constants.O_WRONLY | fs.constants.O_APPEND | (fs.constants.O_NOFOLLOW ?? 0))
  }
  try {
    fs.writeSync(fd, text)
  } finally {
    fs.closeSync(fd)
  }
}

/**
 * Adds to a plain file of the tool by its name. A link is not followed, and nothing is made where no file lies.
 * Order 422, point 2: where the file has a second name, its bytes are first put into a new file at the place, so
 * that the file under the other name keeps the bytes it had and gains none.
 */
export function addToPlain(f, text) {
  if (whatLies(f) !== 'file') throw refusal(f) ?? Object.assign(new Error('no file lies at that path'), { code: 'ENOENT', path: f })
  if (fs.lstatSync(f).nlink > 1) putFile(f, fs.readFileSync(f))
  const fd = fs.openSync(f, fs.constants.O_WRONLY | fs.constants.O_APPEND | (fs.constants.O_NOFOLLOW ?? 0))
  try {
    fs.writeSync(fd, text)
  } finally {
    fs.closeSync(fd)
  }
}
