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
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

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

/** The error of a place that is in the way: its message is the words that say what lies there. */
function refusal(f) {
  const words = inTheWay(f)
  return words ? Object.assign(new Error(words), { code: 'EINTHEWAY', path: f, inTheWay: words }) : null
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

/** Adds to a plain file of the tool by its name. A link is not followed, and nothing is made where no file lies. */
export function addToPlain(f, text) {
  if (whatLies(f) !== 'file') throw refusal(f) ?? Object.assign(new Error('no file lies at that path'), { code: 'ENOENT', path: f })
  const fd = fs.openSync(f, fs.constants.O_WRONLY | fs.constants.O_APPEND | (fs.constants.O_NOFOLLOW ?? 0))
  try {
    fs.writeSync(fd, text)
  } finally {
    fs.closeSync(fd)
  }
}
