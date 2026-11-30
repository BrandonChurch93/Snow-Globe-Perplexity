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

/**
 * Order 422, point 2 (the reader's lines 30 and 54): a folder outside the clone, the Desktop, by its real path with
 * every parent resolved, read once by the caller, who goes by that path from then on. A link above the Desktop is
 * the owner's own and is resolved here, not refused. A folder that is not there yet is named under the real path
 * of the nearest folder above it that is there.
 */
export function realFolder(dir) {
  const full = path.resolve(dir)
  const rest = []
  for (let at = full; ; ) {
    try {
      return path.join(fs.realpathSync(at), ...rest)
    } catch (e) {
      const up = path.dirname(at)
      if (e?.code !== 'ENOENT' || up === at) return full
      rest.unshift(path.basename(at))
      at = up
    }
  }
}

/**
 * Order 422, point 2: looks at a place before the tool uses it. Where a folder on the way to it is not a real
 * folder, or what lies at the place is not a plain file, the error that says what lies there is thrown.
 */
export function lookAt(f) {
  const no = refusal(f)
  if (no) throw no
}

/**
 * Order 422, point 2 d: a folder that the tool makes new, for files that another program writes there (the
 * program that draws the frames of the short test). It is made exclusively: nothing lay in it before this call, so
 * no file in it can be a link or the second name of another file. Where anything lies at the name, a folder too,
 * it is in the way: it is not used, not emptied and not removed, and the error says what lies there.
 */
export function newFolder(dir) {
  const chain = chainWhy(dir)
  if (chain) throw Object.assign(new Error(chain.words), { code: 'EINTHEWAY', path: chain.path, place: dir, inTheWay: chain.words })
  makeFolder(path.dirname(dir))
  try {
    fs.mkdirSync(dir)
  } catch (e) {
    if (e?.code !== 'EEXIST') throw e
    const kind = whatLies(dir)
    const words = `${kind === 'folder' ? 'a folder lies at that path already' : (IN_THE_WAY[kind] ?? IN_THE_WAY.other)}, where this tool makes a folder new for what it draws`
    throw Object.assign(new Error(words), { code: 'EINTHEWAY', path: dir, place: dir, inTheWay: words })
  }
}

/**
 * Order 422, point 2 d: a file that another program writes (ffmpeg). The program is given a name in a folder that
 * the tool has just made new beside the place, where nothing lay, and what it wrote there is moved onto the place
 * by its name: a link at the place is not written through, and a second name of the file at the place keeps its
 * bytes. What lies at the place and is not a plain file is in the way: the program is not started, and the error
 * says what lies there. `make(fresh)` runs the program and says whether it ended well.
 * @param {string} f the place
 * @param {(fresh: string) => Promise<boolean> | boolean} make
 * @returns {Promise<boolean>} whether the place holds the new file
 */
export async function madeByAnother(f, make) {
  const no = refusal(f)
  if (no) throw no
  makeFolder(path.dirname(f))
  const dir = `${f}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.making`
  fs.mkdirSync(dir)
  try {
    const fresh = path.join(dir, path.basename(f))
    if (!(await make(fresh)) || whatLies(fresh) !== 'file') return false
    moveOnto(fresh, f)
    return true
  } finally {
    // the folder is this call's own: made new here, and only the program of this call wrote in it
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

/**
 * Order 422, point 2: puts a copy of a file at a place of the tool. The copy is made exclusively under a fresh
 * name in the same folder and renamed onto the place: never a copy into the file that lies there. What lies at the
 * place and is not a plain file is in the way: nothing is copied, and the error says what lies there.
 */
export function putCopy(from, f) {
  const no = refusal(f)
  if (no) throw no
  makeFolder(path.dirname(f))
  const tmp = freshName(f)
  let mine = false
  try {
    fs.copyFileSync(from, tmp, fs.constants.COPYFILE_EXCL)
    mine = true
    fs.renameSync(tmp, f)
  } catch (e) {
    // a copy that broke off is this call's own unless the name was taken, which the exclusive copy says by EEXIST
    if (mine || e?.code !== 'EEXIST') {
      try {
        fs.rmSync(tmp, { force: true })
      } catch {}
    }
    throw e
  }
}

/**
 * Order 422, point 5 (the reader's line 67): reads a plain file whole, through one opening. A link is not
 * followed, and a file that has a second name is not read: the opened file itself is asked whether it is a plain
 * file with one name, so that what is read is what was looked at. Where it is not, `data` is null and `why` holds
 * the words that say what lies there.
 * `mtime` is the time of change of the file that was read.
 * @returns {{ data: Buffer, mtime: Date, why: '' } | { data: null, why: string }}
 */
export function readPlain(f) {
  const kind = whatLies(f)
  if (kind !== 'file') return { data: null, why: kind === 'nothing' ? 'no file lies at that path' : IN_THE_WAY[kind] }
  let fd
  try {
    fd = fs.openSync(f, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
  } catch (e) {
    return { data: null, why: e?.code === 'ELOOP' ? IN_THE_WAY.link : `it could not be opened (${e?.code ?? 'no code'})` }
  }
  try {
    const s = fs.fstatSync(fd)
    if (!s.isFile()) return { data: null, why: IN_THE_WAY.other }
    if (s.nlink > 1) return { data: null, why: SECOND_NAME }
    return { data: fs.readFileSync(fd), mtime: s.mtime, why: '' }
  } finally {
    fs.closeSync(fd)
  }
}
/** The words for a plain file that has a second name (a hard link): the tool makes none, so it is not the tool's alone. */
export const SECOND_NAME = 'the file at that path has a second name'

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

// ---------------------------------------------------------------------------------------------------------------------
// Order 422 (the reader's line 65, the second sentence): a tree that the tool resets, moves or removes is the
// tool's by a sign that the tool itself left when it made the tree. The sign is a record that names it:
// trees.json in the tool's own folder (out/work/handoff, called the home here) holds the folders this tool made,
// or took for its work where nothing lay. A tree at a place of the tool without that sign is in the way: it is not
// reset, not moved and not removed, and the one who asks gets the words that say so.
// - In the home a folder is the tool's when the record names it (from the home), or names a folder that it lies in.
// - Elsewhere in the clone (out/master, out/deliver, out/work: the folders that the render fills) a folder is the
//   tool's when the record names it (from the clone) or a folder that it lies in. These three are taken by the
//   first line of the tool that finds nothing there (takeGrounds), before the render makes them.
// Every function takes the home first, as the one who calls holds it.

/** The name of the record of the tool's trees, in the home. */
export const TREES = 'trees.json'
/** The folders that the render fills: taken whole where nothing lies there, or (the last) where it holds nothing but the home. */
const GROUNDS = ['out/master', 'out/deliver', 'out/work']
const HOME_IN_CLONE = ['out', 'work', 'handoff']
const inside = (dir, p) => {
  const r = path.relative(path.resolve(dir), path.resolve(p))
  return !r || r.startsWith('..') || path.isAbsolute(r) ? '' : r.split(path.sep).join('/')
}
/** Where the record names a path: in the home (named from it), or in the clone (named from it), or nowhere. */
function treeName(home, p) {
  const here = inside(home, p)
  if (here) return { list: 'inHandoff', name: here }
  const clone = inside(roots[0], p)
  return clone ? { list: 'inClone', name: clone } : null
}
/** The trees the record names. Read only where a plain file lies at the record's place. */
export function ownTrees(home) {
  const none = { inHandoff: [], inClone: [] }
  try {
    const f = path.join(home, TREES)
    if (whatLies(f) !== 'file') return none
    const d = JSON.parse(fs.readFileSync(f, 'utf8'))
    const list = (l) => (Array.isArray(l) ? l.filter((t) => typeof t === 'string' && t) : [])
    return { inHandoff: list(d?.inHandoff), inClone: list(d?.inClone) }
  } catch {
    return none
  }
}
function writeTrees(home, trees) {
  putJson(path.join(home, TREES), {
    what: 'the folders this tool made, or took for its work where nothing lay. By this record the tool knows a tree as its own before it resets, moves or removes it. inHandoff: folders beside this record, named from here. inClone: folders of the clone that the render fills, named from the folder of the clone',
    inHandoff: [...new Set(trees.inHandoff)].sort(),
    inClone: [...new Set(trees.inClone)].sort(),
  })
}
const within = (name, tree) => name.startsWith(`${tree}/`)
const namedOwn = (at, trees) => !!at && trees[at.list].some((t) => t === at.name || within(at.name, t))

/** Whether the folder at a path is the tool's by the record of its trees. */
export function isOwnTree(home, p) {
  return namedOwn(treeName(home, p), ownTrees(home))
}

const TREE_IN_THE_WAY = {
  link: 'a link lies at that path',
  file: 'a file lies at that path, where a folder of this tool belongs',
  other: 'what lies at that path is not a folder',
  folder: 'a folder lies at that path that this tool has no record of having made',
}

/**
 * Why the tree at a place of the tool cannot be reset, moved or removed as it lies: a folder on the way to it is not
 * a real folder, or what lies at the place is not a folder, or it is a folder that the record of the tool's trees
 * does not name. Null where nothing lies there, or a folder of the tool's own.
 * @returns {{ path: string, words: string } | null}
 */
export function treeWhy(home, p) {
  const chain = chainWhy(p)
  if (chain) return chain
  const kind = whatLies(p)
  if (kind === 'nothing') return null
  if (kind === 'folder' && isOwnTree(home, p)) return null
  return { path: p, words: TREE_IN_THE_WAY[kind] }
}
const treeError = (p, why) => Object.assign(new Error(why.words), { code: 'EINTHEWAY', path: why.path, place: p, inTheWay: why.words })
function treeRefusal(home, p) {
  const why = treeWhy(home, p)
  return why ? treeError(p, why) : null
}

/**
 * Takes a place for a tree of the tool, before the tool or a tool it starts makes the folder: where nothing lies
 * there, the record names it from now on. A folder of the tool's own there stays as it is. Anything else at the
 * place is in the way and is thrown.
 */
export function claimTree(home, p) {
  const no = treeRefusal(home, p)
  if (no) throw no
  const at = treeName(home, p)
  const trees = ownTrees(home)
  if (!at || namedOwn(at, trees)) return
  trees[at.list].push(at.name)
  writeTrees(home, trees)
}

/** Makes a tree of the tool: the record names it first, then the folder is made, never through a link. */
export function makeTree(home, p) {
  claimTree(home, p)
  makeFolder(p)
}

/** Takes the name of a tree, and of every tree in it, out of the record: the tree is gone. */
export function forgetTree(home, p) {
  const at = treeName(home, p)
  if (!at) return
  const trees = ownTrees(home)
  const left = trees[at.list].filter((t) => t !== at.name && !within(t, at.name))
  if (left.length === trees[at.list].length) return
  trees[at.list] = left
  writeTrees(home, trees)
}

/**
 * Removes a tree of the tool, whole. A link inside it is taken away as a link: what it points at is not touched.
 * Where the folder at the place is not the tool's by its record, or what lies there is not a folder, or a folder on
 * the way to it is not a real folder, nothing is removed and the error says what lies there.
 * @returns {boolean} whether a tree was removed
 */
export function removeTree(home, p, options = {}) {
  const no = treeRefusal(home, p)
  if (no) throw no
  if (whatLies(p) === 'nothing') return false
  fs.rmSync(p, { recursive: true, force: true, ...options })
  if (whatLies(p) === 'nothing') forgetTree(home, p)
  return true
}

/** Makes a tree of the tool empty: its own folder there is removed whole, then the tree is made new. */
export function resetTree(home, p) {
  removeTree(home, p)
  makeTree(home, p)
}

/**
 * Moves a tree of the tool to another place of the tool where nothing lies. The record names the new place before
 * the move and forgets the old one after it. A tree that is not the tool's is not moved, and nothing is moved onto
 * a place where anything lies.
 */
export function moveTree(home, from, to) {
  const no = treeRefusal(home, from)
  if (no) throw no
  if (whatLies(from) !== 'folder') throw Object.assign(new Error('no folder lies at the path of the tree to move'), { code: 'ENOENT', path: from })
  if (whatLies(to) !== 'nothing') throw treeError(to, treeWhy(home, to) ?? { path: to, words: 'a folder of this tool lies at that path already, where a tree is to be moved to' })
  claimTree(home, to)
  makeFolder(path.dirname(to))
  fs.renameSync(from, to)
  forgetTree(home, from)
}

/**
 * Takes the folders that the render fills for the tool, each where nothing lies at its place: out/master,
 * out/deliver and out/work (this last also where it holds nothing but the home). A folder that lies there already
 * and is not named stays unnamed: the tool then resets, moves and removes nothing in it. Only the home of the
 * clone takes them: a home elsewhere (the tool's own tests make such) takes nothing of the clone.
 */
export function takeGrounds(home) {
  if (path.resolve(home) !== path.join(roots[0], ...HOME_IN_CLONE)) return
  const trees = ownTrees(home)
  const add = []
  for (const g of GROUNDS) {
    if (trees.inClone.includes(g)) continue
    const p = path.join(roots[0], ...g.split('/'))
    if (chainWhy(p)) continue
    const kind = whatLies(p)
    if (kind === 'nothing') add.push(g)
    else if (kind === 'folder' && g === 'out/work') {
      try {
        if (fs.readdirSync(p).every((n) => n === HOME_IN_CLONE[2])) add.push(g)
      } catch {}
    }
  }
  if (!add.length) return
  trees.inClone.push(...add)
  writeTrees(home, trees)
}
