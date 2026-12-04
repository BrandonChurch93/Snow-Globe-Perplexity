// FILM PARTS: a finished film goes from one machine to another through a branch of the repository, cut into parts
// small enough that no size blocks. The command is tools/film-parts.mjs; this file is all of its work.
// Node's built ins only and no import from the repository, so that the two files also run from a bare copy.
//
// GitHub's own numbers, read on December 2, 2026:
//   "If you attempt to add or update a file that is larger than 50 MiB, you will receive a warning from Git."
//   "GitHub blocks files larger than 100 MiB."  Repositories: "ideally less than 1 GB, and less than 5 GB is strongly recommended."
//     https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github
//   "Push size: This limit is enforced at 2GB."  "On-disk size: 10 GB" (recommended most).  "Push rate: The recommended
//   maximum limit is 6 pushes per minute per repository."  "Directory width: 3,000" entries (recommended most).
//   "Single object size: The recommended maximum limit is 1MB. This is enforced at 100 MB."
//     https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits
//   "GitHub has a maximum 2 GiB limit for a single push."
//     https://docs.github.com/en/get-started/using-git/troubleshooting-the-2-gb-push-limit
// What follows from them here: a part is 45 MiB (47,185,920 bytes: under 50,000,000 and under the warning at 50 MiB);
// one push carries at most 400,000,000 bytes of parts (8 parts, a fifth of the limit); pushes start at least ten
// seconds apart. Git LFS is not used: it is billed.
// What is NOT kept, said plainly: the recommendation of 1 MB for one object. A part here has 45 MiB. Parts of
// 1 MB would make 8,192 files and 8,192 fetches for 8 GiB; the number that blocks is 100 MB, and the order names parts
// under 50 MB. The same page recommends at most 10 GB on the disk for a repository: films of several GB on a branch
// count against that. Neither number blocks a push; both are the owner's to weigh.
//
// THE BRANCH (an orphan branch that holds nothing else):
//   .gitattributes          no path is ever changed by git (no line ends, no filter)
//   vercel.json             {"git":{"deploymentEnabled":false}}
//   parts/manifest.json     the files, their sizes and SHA-256, and every part: number, name, size, SHA-256
//   parts/<nn>-<name>/<nnnnn>.part
//   parts/done.json         the finished mark, pushed last; it names the manifest's SHA-256
// The first commit holds the first two files alone. Every later commit is one push.
//
// HOW NOTHING IS SENT TWICE: every call asks origin where the branch stands and reads the tree of that commit. What
// stands there under the same manifest is kept; only what is missing is cut and pushed. No local note decides it.
//
// HOW THE OTHER END NEEDS NO MORE ROOM THAN THE FILE AND ONE PART: it fetches the branch's last commit without its
// files (--depth 1 --filter=blob:none), then each part alone by its git name into a folder that is removed after it.
// Exactly: what is joined so far, the part in hand, and about 12,000 bytes that git writes beside a part (MEASURED
// against GitHub: 145,636,286 bytes at the most for a file of 120,000,000 whose last part has 25,628,160). A file
// whose last part is a whole one therefore stands about 12,000 bytes above "the file and one part"; the room is
// asked for with 64 MiB beside.
// No word here clones a repository, and nothing is fetched into the repository the command is called from. The
// folder of the branch's head keeps neither origin's address nor git's promise to fetch a missing file by itself.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'

export const NAME = 'film-parts'
export const VERSION = '1.4.7'
export const FORMAT = 'film-parts/1'
export const MIB = 1024 * 1024
/** A part: 45 MiB. Under 50,000,000 bytes (the order) and under GitHub's warning at 50 MiB. */
export const PART_BYTES = 45 * MIB
/** No part may be this big: "under 50 MB", read as the smaller of the two meanings. */
export const PART_LIMIT = 50_000_000
/** The parts of one push: at most 400,000,000 bytes. GitHub ends a push at 2 GiB. */
export const PUSH_BYTES = 400_000_000
/** A push of more than this is refused by this tool, well under GitHub's 2 GiB. */
export const PUSH_LIMIT = 1_500_000_000
/** A push is tried this often by itself, with waits of WAIT_SECONDS, three times that, nine times that. */
export const TRIES = 4
export const WAIT_SECONDS = 10
/** Pushes start at least this far apart: GitHub recommends at most 6 pushes a minute for a repository. */
export const GAP_SECONDS = 10
/** A push or a fetch that gives no sign for this long is ended and counts as failed. */
export const STALL_SECONDS = 600
/** The room that must stay free beside what is written. */
export const ROOM_MARGIN = 64 * MIB
// WHAT IS FETCHED AND READ BEFORE A MANIFEST IS KNOWN HAS BOUNDS OF ITS OWN. A manifest says how large a part is, and
// the room is looked at by that. But the manifest is itself fetched, and before it the head of the branch: what a
// far end sends there is not known beforehand, and a check of the manifest after it was fetched and read is no
// bound on the disk or on the memory. So each of these has a number of its own, far above anything that a sending
// of this tool holds (a manifest of 16 MiB would name some 80,000 parts) and far below harm, and ROOM_MARGIN is
// looked for before the first of them is fetched: within their bounds they stand in it all together.
// A BOUND ON A FETCH IS WHERE THE FETCH IS ENDED, NOT THE LAST BYTE THAT ARRIVES. git cannot be told a bound for
// what it fetches, so the folder is watched and git is ended when the folder has grown past its number (see
// grownPast). What the far end sends until that end has taken hold comes on top, and is removed with the rest.
// MEASURED at the bound of 16,777,216 bytes for a head, with the far end in a folder of the same disk, which
// sends as fast as a disk reads: the folder held 16,846,142 to 17,363,145 bytes on Linux (six fetches), where one
// signal ends git's whole group, and 17,099,687 to 24,044,277 bytes on a hosted Windows machine (24 fetches in
// run 47047696849, see grownPast), where a tree is ended by taskkill, which has to be started first. Before the
// watch had an upper end to its wait, 24 fetches of the same kind in that run gave up to 32,495,712 bytes, and
// the tests of this tool on such a machine up to 57,325,926. Over a line it is what the line brings in that
// time. So the room that was looked for holds what stays within its bound for certain, and what is on the way
// beyond a bound as far as the margin reaches.
/** The most that the head of a branch may bring into the folder it is fetched to (its last commit and its lists of names), and the most of those lists that is read. */
export const TIP_MOST = 16 * MIB
/** The most that a small file of a sending may have: the manifest, the finished mark, vercel.json. */
export const SMALL_MOST = 16 * MIB
/** The most of git's record of what a far end says of itself that may be written. */
export const ASK_MOST = 8 * MIB
/** What the fetch of one file may bring beside its bytes: git's own files around them. */
export const FETCH_BESIDE = MIB
/** The most of a program's output that is held in memory where no smaller bound is named. */
export const OUT_MOST = 64 * MIB
/**
 * DEEP FOLDERS ON WINDOWS. Measured on a hosted Windows machine (git 2.56.1.windows.1, long paths switched on for
 * the system, core.longpaths handed to git on every call): git works with a git folder of 203 characters and fails
 * at 237 ("'$GIT_DIR' too big", "Filename too long"); and no program can be started in a folder of 305
 * characters, which the pin check needs. There this tool says so in a line of its own, before it calls git or
 * starts the check, at bounds on the safe side of what was measured. Files of any depth are read and written by
 * node itself, which knows no such bound: --out may lie as deep as it likes.
 */
export const WIN_GIT_MOST = 200
export const WIN_START_MOST = 240
/** A call of send ends by itself after about this many minutes and answers RUNNING; the same line goes on. 0: no end. */
export const MINUTES = 8

export const VERCEL_JSON = '{"git":{"deploymentEnabled":false}}\n'
export const GITATTRIBUTES = '* -text -eol -filter -ident -working-tree-encoding -diff -merge -delta\n'
export const MANIFEST_PATH = 'parts/manifest.json'
export const DONE_PATH = 'parts/done.json'

/** The exit codes. Each failure has a code of its own. */
export const CODE = {
  DONE: 0,
  ERROR: 1,
  USAGE: 2,
  RUNNING: 3,
  PIN: 10,
  CHECK: 11,
  SUMS: 12,
  ROOM: 13,
  CHANGED: 14,
  TIME: 15,
  ACCESS: 20,
  PUSH: 21,
  REFUSED: 22,
  MOVED: 23,
  FOREIGN: 24,
  MANIFEST: 30,
  UNFINISHED: 31,
  MISSING: 32,
  EXTRA: 33,
  PART: 34,
  WHOLE: 35,
  EXISTS: 36,
  NAME: 37,
  BRANCH: 38,
  BUSY: 39,
  GIT: 40,
  FETCH: 41,
  DISK: 42,
  NO_FILTER: 43,
}

/**
 * THE WAY ON AS ONE WORD OUT OF A CLOSED LIST (from version 1.4.4 on): the field `way` of the last line of JSON,
 * at every end of send, join, sums and plan, so that a caller that is a program never has to read words.
 *   done         the work of this line is whole; nothing more is called for it
 *   again        the same line again now, as it stands; it goes on from where it stands (also a send that
 *                answers RUNNING, code 3: its next call sends at once)
 *   wait         another call of this tool is at work on the same thing, or the sending end has not finished:
 *                the same line again later, as it stands
 *   new-clone    the line again with another folder for --clone, one that is not there yet, on a disk that gives
 *                a file a second name (NTFS on Windows); the old folder stays as it is
 *   new-out      the line again with another file for --out, one that is not there yet; the join begins there
 *                with the first part, and what stands beside the old name stays as it is
 *   new-scratch  the line again with another place for --scratch, one that is not there yet; the old place stays
 *   stop         nothing more is called by itself: the words in `error` say what must be set right first
 * Every code has one of them (WAY_OF_CODE); a refusal whose way on is another one names it itself (see fail).
 * What is not certain gets no `wait`: a mark that a hard end left, one whose call cannot be told from a living
 * one, one of another machine, an empty file at a mark's name end with the way that needs no hand.
 * THE WAY MATCHES THE REMEDY (from version 1.4.5 on). `again` stands only where the unchanged line can pass by
 * itself, with nothing changed by a person and nothing changed on the disk between the two calls. Where the words
 * say that something must be changed first (a path, a right, a disk, a setting), the way is `stop` and the words
 * name it. An error of the tool itself (code 1) stops too: whether the same line would end otherwise is not known.
 * For new-out and new-scratch the last line of JSON carries the new value as a field of its own, newOut or
 * newScratch (see NEW_VALUE), and the words of join and sums give the next line whole for one shell, which they
 * name (see withNextLine). The new place lies inside the folder that the caller chose and is tried before it is
 * offered; where none passes the try, the way is `stop`.
 * A call without a word is a refusal: code 2, the last line of JSON, way stop. help and --version, asked for by
 * name, are answers: they print their page and no line of JSON. A call that is ended hard prints nothing. A call
 * that a signal ends which it can take says in its last line what it leaves behind (see leftBySignal).
 */
export const WAY = Object.freeze({ DONE: 'done', AGAIN: 'again', WAIT: 'wait', NEW_CLONE: 'new-clone', NEW_OUT: 'new-out', NEW_SCRATCH: 'new-scratch', STOP: 'stop' })
export const WAY_LIST = Object.freeze(Object.values(WAY))
export const WAY_OF_CODE = Object.freeze({
  [CODE.DONE]: WAY.DONE,
  [CODE.ERROR]: WAY.STOP,
  [CODE.USAGE]: WAY.STOP,
  [CODE.RUNNING]: WAY.AGAIN,
  [CODE.PIN]: WAY.STOP,
  [CODE.CHECK]: WAY.STOP,
  [CODE.SUMS]: WAY.STOP,
  [CODE.ROOM]: WAY.STOP,
  [CODE.CHANGED]: WAY.STOP,
  [CODE.TIME]: WAY.AGAIN,
  [CODE.ACCESS]: WAY.STOP,
  [CODE.PUSH]: WAY.AGAIN,
  [CODE.REFUSED]: WAY.STOP,
  [CODE.MOVED]: WAY.WAIT,
  [CODE.FOREIGN]: WAY.STOP,
  [CODE.MANIFEST]: WAY.STOP,
  [CODE.UNFINISHED]: WAY.WAIT,
  [CODE.MISSING]: WAY.STOP,
  [CODE.EXTRA]: WAY.STOP,
  [CODE.PART]: WAY.STOP,
  [CODE.WHOLE]: WAY.STOP,
  [CODE.EXISTS]: WAY.NEW_OUT,
  [CODE.NAME]: WAY.STOP,
  [CODE.BRANCH]: WAY.STOP,
  [CODE.BUSY]: WAY.WAIT,
  [CODE.GIT]: WAY.STOP,
  [CODE.FETCH]: WAY.AGAIN,
  [CODE.DISK]: WAY.STOP,
  [CODE.NO_FILTER]: WAY.STOP,
})
/**
 * The way on of an answer that is no refusal. A send that answers RUNNING goes on with the same line at once; a
 * sending that is under way, seen from the joining end, is waited for; anything else is done.
 */
export const wayOfAnswer = (r) => (r?.state === 'RUNNING' ? WAY.AGAIN : r?.state === 'UNDER WAY' ? WAY.WAIT : WAY.DONE)
/** What the caller does next, one line for each value of `way`. The help prints these word for word. */
export const WAY_SAYS = Object.freeze({
  [WAY.DONE]: 'The work of this line is whole. Call nothing more for it.',
  [WAY.AGAIN]: 'Call the same line again now, as it stands, with nothing changed. It goes on from where it stands.',
  [WAY.WAIT]: 'Another call of this tool is at work on the same thing, or the sending end has not finished. Call the same line again later, as it stands.',
  [WAY.NEW_CLONE]: 'Call the line again with another folder for --clone: one that is not there yet, on a disk that gives a file a second name (NTFS on Windows). The old folder stays as it is.',
  [WAY.NEW_OUT]: 'Call the line again with another file for --out: the one in the field newOut, which is not there yet and was tried. The join begins there with the first part. What stands beside the old name stays as it is.',
  [WAY.NEW_SCRATCH]: 'Call the line again with another place for --scratch: the one in the field newScratch, which is not there yet and was tried. The old place stays as it is.',
  [WAY.STOP]: "Call nothing more by itself. The words in error say what must be changed first: the line, the pin, the room, the access, a path, a right, a disk, a setting, another's file.",
})
/** The way on where a line names another place by a switch: --clone, --out, --scratch. */
const wayFor = (other) => (other === '--clone' ? WAY.NEW_CLONE : other === '--out' ? WAY.NEW_OUT : WAY.NEW_SCRATCH)
/**
 * The way on where the system did not let a call make its place. For a parts folder a path, a right or a disk must
 * be changed first, and no folder beside it is known to be better: stop. For a scratch place of join and sums a
 * place inside the one that was named is tried, and the way is stop where it does not pass (see withNextLine).
 */
const newPlaceOr = (other) => (other === '--clone' ? WAY.STOP : wayFor(other))

export class PartsError extends Error {
  /** @param {number} code @param {string} line @param {any} [more] @param {string} [way] the way on, where it is not the one of the code */
  constructor(code, line, more = {}, way = undefined) {
    super(oneLine(redact(line)))
    this.name = 'PartsError'
    this.code = code
    this.more = more
    // (a code that the table does not know stops: nothing is called again by itself on a guess)
    this.way = WAY_LIST.includes(way) ? way : (WAY_OF_CODE[code] ?? WAY.STOP)
  }
}
/** @returns {never} */
const fail = (code, line, more, way) => {
  throw new PartsError(code, line, more, way)
}

/** How long a step on the disk waits before it is tried again when the system refuses it for a moment, in ms. */
export const PATIENCE_MS = [50, 100, 200, 400, 800, 1600]
const SHORT = new Set(['EPERM', 'EBUSY', 'EACCES'])
/**
 * A step on the disk that the system may refuse for a moment: Windows answers EPERM, EBUSY or EACCES while another
 * program (a scanner, an indexer) holds the file. It is tried again after short waits. A refusal that lasts is
 * thrown on, with the number of tries it was given.
 * @template T @param {() => T} step @param {number[]} [waits] @returns {T}
 */
function patient(step, waits = PATIENCE_MS) {
  for (let i = 0; ; i++) {
    try {
      return step()
    } catch (e) {
      if (!SHORT.has(e?.code) || i >= waits.length) {
        if (e && typeof e === 'object') e.tries = i + 1
        throw e
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waits[i])
    }
  }
}
/** What the system says where it is short of something for the moment, or where another program holds a file: that passes by itself. */
const PASSES = new Set(['EBUSY', 'EAGAIN', 'EINTR', 'EMFILE', 'ENFILE'])
/** What must be changed before the same line can pass, in plain words, by what the system said. */
const MUST_CHANGE = Object.freeze({
  EACCES: 'the right of this user to read and write there',
  EPERM: 'the right of this user to read and write there',
  EROFS: 'the disk, which takes no writing,',
  EIO: 'the disk, which could not be read or written,',
  ENODEV: 'the disk, which is not there,',
  ENXIO: 'the disk, which is not there,',
  EMLINK: 'the disk, which gives that file no further name,',
  ENOENT: 'the path, of which a part is not there,',
  ENOTDIR: 'the path, of which a part is a file and no folder,',
  EISDIR: 'the path, at which a folder stands where a file is wanted,',
  EEXIST: 'the path, at which something stands already,',
  ENOTEMPTY: 'the path, at which a folder is not empty,',
  ENAMETOOLONG: 'the path, which is too long for this disk,',
  ELOOP: 'the path, whose links lead in a circle,',
  EINVAL: 'the path, which this disk does not take as it is written,',
})
/**
 * A refusal of the system (a full disk, a file that another program holds, a folder that cannot be made) as one
 * line with a code of its own, not as an error of the tool. Anything else is handed on as it is.
 * Its way on is `again` only for what passes by itself (see PASSES). Everything else stops, and the words name
 * what must be changed first: after the short waits that a step is given (see patient), a refusal that lasts is
 * not taken for one that passes.
 */
export function asRefusal(e) {
  if (e instanceof PartsError || !e || typeof e.code !== 'string' || typeof e.syscall !== 'string') return e
  const at = `${e.code} at ${e.syscall}${typeof e.path === 'string' ? ` ${e.path}` : ''}`
  if (e.code === 'ENOSPC') return new PartsError(CODE.ROOM, `the disk is full (${at}). Make room and call the same line again: it goes on from where it stands`)
  // THE WAY MATCHES THE REMEDY (from version 1.4.5 on): what passes by itself is called again, what does not stops
  if (PASSES.has(e.code)) return new PartsError(CODE.DISK, `the system refused a step of the work for the moment (${at}): it was short of something, or another program held the file. Nothing that was proven is lost. Nothing has to be changed: call the same line again`, undefined, WAY.AGAIN)
  return new PartsError(CODE.DISK, `the system refused a step of the work (${at}). Nothing that was proven is lost. This does not pass by itself, and the same line as it stands would end here again: ${MUST_CHANGE[e.code] ?? 'what the system names there (the path, the right to write there, or the disk)'} must be changed first. After that the same line goes on from where it stands`, undefined, WAY.STOP)
}

/** An address or a line of git without the name and password that may stand in it. */
export function redact(text) {
  return String(text).replace(/([a-z][a-z0-9+.-]*:\/\/)[^/@\s]*@/gi, '$1')
}
/**
 * AN ADDRESS CARRIES NO WORD OF ACCESS. A name with a password inside an address would be handed to git, written
 * into the settings of the parts folder and could stand in a line that git prints. Such an address is refused
 * before git sees it, and it is shown only without what it held. The sign in is the machine's own (see signIn).
 * A folder of this machine and the short form of ssh (name@host:path) can hold none; ssh's own name is no secret.
 */
function plainAddress(address, from) {
  let u = null
  try {
    u = /^[a-z][a-z0-9+.-]*:\/\//i.test(address) ? new URL(address) : null
  } catch {
    u = null
  }
  if (u && (u.password || (/^https?:$/.test(u.protocol) && u.username))) fail(CODE.USAGE, `${from} holds a name or a word of access inside the address (${redact(address)}, shown here without it). This tool takes none in an address and writes none down: the sign in is the machine's own. Give the address without it`)
  return address
}
/** The words of the refusal of such a value, by the name of its switch (the command says the same of a value that it cuts apart itself). */
export const notShown = (name, what = 'path or a name') => `--${name} reads as an address with a name inside it, where a ${what} is wanted. The value is not shown, and nothing was done: name one that holds no such address`
/**
 * NO OTHER VALUE OF A CALL CARRIES A WORD OF ACCESS EITHER (from version 1.4.5 on). A value that is wanted as a
 * path or as a name and reads as an address with a name inside it (scheme://name:word@host/...) would stand in
 * the words of a refusal, in the line of the way on and in the fields of the last line of JSON (the mark, the
 * unfinished file, newOut, newScratch). Such a call ends before anything else, with code 2, and the value is not
 * shown. So is --repo where it names a folder of this machine by such a path. What --repo may hold as an address
 * is plainAddress's to say.
 * @param {any} o the call
 */
function plainValues(o) {
  const refuse = (k) => fail(CODE.USAGE, notShown({ manifestSha256: 'manifest-sha256' }[k] ?? k, k === 'repo' ? 'folder of this machine' : undefined))
  // (the names stand in one line of words, since no word of git that fetches a whole repository stands in this file as a word of its own)
  for (const k of 'film clone branch name out scratch manifestSha256 pin author trailer'.split(' ')) {
    if (typeof o?.[k] === 'string' && redact(o[k]) !== o[k]) refuse(k)
  }
  for (const n of Array.isArray(o?.names) ? o.names : []) if (typeof n === 'string' && redact(n) !== n) refuse('names')
  let folder = false
  try {
    folder = typeof o?.repo === 'string' && redact(o.repo) !== o.repo && fs.existsSync(o.repo)
  } catch {
    folder = false
  }
  if (folder) refuse('repo')
}
/**
 * THE WAYS TO ORIGIN. This tool reaches origin over https or ssh, or in a folder of this machine, and by no other
 * way: not in the clear (http, git, ftp), and not through a helper that an address can name (ext::, fd::), which
 * starts a program. An address of another way is refused before git is called; and git itself is told the same
 * list on every call (GIT_ALLOW_PROTOCOL, see gitEnv), so that a setting of the machine that turns an address into
 * another one (url.<base>.insteadOf) reaches nothing either.
 */
export const WAYS = ['file', 'https', 'ssh']
/** The way an address goes, as git reads it. */
export function wayOf(address) {
  const text = String(address)
  const url = /^([a-z][a-z0-9+.-]*):\/\//i.exec(text)
  if (url) return url[1].toLowerCase()
  const helper = /^([a-z][a-z0-9+.-]*)::/i.exec(text)
  if (helper) return helper[1].toLowerCase()
  // host:path is ssh, unless it is a drive of Windows or a slash stands before the colon
  if (/^[^/\\]*:/.test(text) && !/^[a-z]:/i.test(text)) return 'ssh'
  return 'file'
}
function allowedWay(address, from, ways = WAYS) {
  const way = wayOf(address)
  if (!ways.includes(way)) fail(CODE.USAGE, `${from} goes by "${way}" (${redact(address).slice(0, 200)}). This tool reaches origin over https or ssh, or in a folder of this machine, and by no other way`)
  return address
}
const NO_WAY = /transport '([^'\r\n]*)' not allowed/i
/** git was kept from a way this tool does not use: a setting of the machine had turned the address into it. */
function wayKept(r, shown) {
  const way = NO_WAY.exec(r?.stderr ?? '')?.[1]
  if (way !== undefined) fail(CODE.GIT, `git on this machine turns ${shown} into the way "${way}", which this tool does not use: a setting of git there rewrites the address (url.<base>.insteadOf). Nothing was sent or fetched that way. Take the setting away, or name the address it does not touch`)
}
/**
 * An address as the place it names, for one question alone: whether two addresses name the same place. The way and
 * the host are written small, the usual port and slashes at the end are left off. Over ssh the name before the
 * host is part of the place and stays; elsewhere it picks a sign in and no place, so it is left out. Nothing else
 * is worked over and nothing is guessed: a ".git" more or less, another way to the same host, a path written
 * otherwise is another place.
 * @param {string} address
 */
export function placeOf(address) {
  const text = String(address).trim()
  const m = /^([a-z][a-z0-9+.-]*):\/\/(?:([^/]*)@)?(\[[^\]/]*\]|[^/:@]*)(?::([0-9]*))?(\/.*)?$/is.exec(text)
  if (m) {
    const way = m[1].toLowerCase()
    const name = way === 'ssh' && m[2] !== undefined ? `${m[2].replace(/:.*$/s, '')}@` : ''
    const usual = { https: '443', http: '80', ssh: '22' }[way]
    const port = m[4] && m[4] !== usual ? `:${m[4]}` : ''
    return `${way}://${name}${m[3].toLowerCase()}${port}${(m[5] ?? '').replace(/\/+$/, '')}`
  }
  if (wayOf(text) === 'ssh') {
    const cut = text.indexOf(':')
    const at = text.lastIndexOf('@', cut)
    return `${text.slice(0, at + 1)}${text.slice(at + 1, cut).toLowerCase()}:${text.slice(cut + 1).replace(/\/+$/, '')}`
  }
  // a folder of this machine: as it is written (the tool itself hands git the whole path, and git gives it back so)
  const folder = text.replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? folder.replace(/\\/g, '/').toLowerCase() : folder
}
const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim()
const hex = (n) => new RegExp(`^[0-9a-f]{${n}}$`)
const isCount = (n) => Number.isSafeInteger(n) && n >= 0
const sha256 = (data) => createHash('sha256').update(data).digest('hex')
/** The name git gives to a blob of these bytes. */
export const blobId = (data) => createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex')
const two = (n) => String(n).padStart(2, '0')

/** The name of part n: five digits, so that names sort as numbers. */
export const partName = (n) => `${String(n).padStart(5, '0')}.part`
/** The folder of file number i (from 1) on the branch: plain ASCII, lower case, no space. */
export function dirName(i, name) {
  const slug = String(name)
    .normalize('NFKD')
    .replace(/[^\x20-\x7e]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '')
  return `${two(i)}-${slug || 'file'}`
}
export const partPath = (file, part) => `parts/${file.dir}/${part.name}`

function checkSizes(partBytes, pushBytes) {
  if (!Number.isSafeInteger(partBytes) || partBytes < 1) fail(CODE.USAGE, `--part-bytes wants a whole number above 0, not ${partBytes}`)
  if (partBytes >= PART_LIMIT) fail(CODE.USAGE, `--part-bytes ${partBytes} is not under ${PART_LIMIT} bytes (50 MB)`)
  if (!Number.isSafeInteger(pushBytes) || pushBytes < 1) fail(CODE.USAGE, `--push-bytes wants a whole number above 0, not ${pushBytes}`)
  if (pushBytes > PUSH_LIMIT) fail(CODE.USAGE, `--push-bytes ${pushBytes} is over ${PUSH_LIMIT} bytes; GitHub ends a push at 2 GiB`)
}
function checkBranch(branch) {
  const ok = typeof branch === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/.test(branch) && !branch.includes('..') && !/\.lock(\/|$)/.test(branch) && !branch.endsWith('.')
  // (what is no name of a branch is not said again: see read, in the command)
  if (!ok) fail(CODE.USAGE, '--branch wants a branch name in plain ASCII without spaces; what stood there is not shown')
}

/** How a file of this size is cut: the count of parts and the size of the last one. */
export function cutPlan(bytes, partBytes = PART_BYTES) {
  if (!isCount(bytes) || bytes < 1) fail(CODE.USAGE, `a size wants a whole number of bytes above 0, not ${bytes}`)
  const parts = Math.ceil(bytes / partBytes)
  if (parts > 99999) fail(CODE.USAGE, `${bytes} bytes are ${parts} parts of ${partBytes}; the names hold five digits`)
  return { bytes, partBytes, parts, lastBytes: bytes - (parts - 1) * partBytes }
}

/** The pushes for a list of parts ({ bytes }): each as many parts in a row as fit into pushBytes, never fewer than one. */
export function pushPlan(parts, pushBytes = PUSH_BYTES, mostParts = Infinity) {
  const pushes = []
  let now = []
  let sum = 0
  for (const p of parts) {
    if (now.length && (sum + p.bytes > pushBytes || now.length >= mostParts)) {
      pushes.push(now)
      now = []
      sum = 0
    }
    now.push(p)
    sum += p.bytes
  }
  if (now.length) pushes.push(now)
  return pushes
}

/** The plan for sizes alone: no file is read or made. */
export function plan(o) {
  const partBytes = o.partBytes ?? PART_BYTES
  const pushBytes = o.pushBytes ?? PUSH_BYTES
  checkSizes(partBytes, pushBytes)
  const sizes = o.bytes
  if (!Array.isArray(sizes) || !sizes.length) fail(CODE.USAGE, 'plan wants --bytes <size>, or several sizes with commas between them')
  const files = sizes.map((bytes, i) => ({ file: i + 1, ...cutPlan(bytes, partBytes) }))
  const all = files.flatMap((f) => Array.from({ length: f.parts }, (_, k) => ({ file: f.file, n: k + 1, bytes: k + 1 === f.parts ? f.lastBytes : partBytes })))
  const groups = pushPlan(all, pushBytes)
  const total = sizes.reduce((a, b) => a + b, 0)
  const pushes = [
    { push: 1, what: 'the branch base and the manifest', parts: 0, bytes: 0 },
    ...groups.map((g, i) => ({ push: i + 2, what: g.length === 1 ? `file ${g[0].file} part ${g[0].n}` : `file ${g[0].file} part ${g[0].n} to file ${g.at(-1).file} part ${g.at(-1).n}`, parts: g.length, bytes: g.reduce((a, p) => a + p.bytes, 0) })),
    { push: groups.length + 2, what: 'the finished mark', parts: 0, bytes: 0 },
  ]
  const largest = Math.max(...pushes.map((p) => p.bytes))
  return {
    tool: NAME,
    version: VERSION,
    word: 'plan',
    ok: true,
    bytes: total,
    partBytes,
    pushBytes,
    files,
    parts: all.length,
    pushes,
    largestPushBytes: largest,
    // the sending end holds the parts of one push at a time; the joining end the file and one part
    roomSendBytes: largest + ROOM_MARGIN,
    roomJoinBytes: Math.max(...sizes) + partBytes + ROOM_MARGIN,
    github: { fileWarningBytes: 50 * MIB, fileBlockedBytes: 100 * MIB, pushLimitBytes: 2048 * MIB },
  }
}

// ---------------------------------------------------------------------------------------------------------------
// git, called so that it can never ask: no terminal, no window, no helper that asks.

const GIT_FIXED = [
  ['core.autocrlf', 'false'],
  ['core.safecrlf', 'false'],
  ['core.compression', '0'],
  ['pack.compression', '0'],
  ['core.bigFileThreshold', '1m'],
  ['pack.window', '0'],
  ['pack.depth', '0'],
  ['gc.auto', '0'],
  ['maintenance.auto', 'false'],
  ['protocol.version', '2'],
  ['fetch.unpackLimit', '1'],
  ['core.askPass', ''],
  ['credential.interactive', 'false'],
  ['commit.gpgSign', 'false'],
  ['push.gpgSign', 'false'],
  ['core.longpaths', 'true'],
].flatMap(([k, v]) => ['-c', `${k}=${v}`])

/**
 * NO HOOK RUNS IN A GIT FOLDER OF THIS TOOL. git starts programs of the machine at certain steps (hooks): it
 * looks for them in the hooks folder of the git folder, or in the folder that a setting of the user or of the
 * machine names (core.hooksPath). Every call of this tool makes an empty folder of its own, in the folder that
 * is the call's alone (see makeScratch), and names it to git by its whole path on every call of git from then on
 * (`-c core.hooksPath=<that folder>`, which outranks every setting in a file). So git looks for hooks there and
 * nowhere else, and nothing lies there: the tool made the folder a moment before, under a name that was free, in
 * a folder that no other user may write in, and it lays nothing into it. The folder goes with the folder of the
 * call. No setting of the user or of the machine is read for this or changed by it.
 * Before version 1.4.1 the folder was named without a path (.film-parts-no-hooks): git then looked for it where
 * the tool was called from, and a folder of that name there would have had its hooks run.
 * Two readings of send come before the call has a folder (the commit of the checkout the tool lies in, and the
 * origin of the render checkout when --repo is not given). They name no folder of hooks, and need none: they
 * read one value each, and git has no hook for a reading.
 */
const NO_HOOKS = `${NAME}-no-hooks`
/** The empty folder of a call that git is told to look for hooks in: made here, new, in the call's own folder. */
function emptyHooks(dir, w) {
  const hooks = path.join(path.resolve(dir), NO_HOOKS)
  try {
    fs.mkdirSync(hooks, { mode: 0o700 })
  } catch (e) {
    if (e?.code === 'ENOSPC') fail(CODE.ROOM, `${w.place} is full (ENOSPC): the empty folder that git is told to look for hooks in could not be made in ${dir}. Nothing was ${w.done}. Free room there or name another with ${w.other}`)
    fail(CODE.DISK, `the empty folder that git is told to look for hooks in could not be made in ${dir}: the system says ${e?.code ?? 'no'}. Nothing was ${w.done}. Name another place with ${w.other}`, undefined, newPlaceOr(w.other))
  }
  return hooks
}

/**
 * NOR A HOOK THAT A SETTING DEFINES BY ITSELF. From version 2.54 on git also starts a program that a setting
 * names for a step (hook.<name>.command with hook.<name>.event), whatever folder it is told to look for hooks
 * in. MEASURED on git 2.56.1.windows.1, under both of its entry points: such a hook ran under the empty folder
 * above, and under /dev/null as the folder too. git's own switch against it is hook.<event>.enabled=false, one
 * for each step ("When set to false, no hooks fire for that event": git-config). Every call of git carries it
 * for every step that git documents (githooks, git 2.54). MEASURED there: with the folder and these switches no
 * hook ran at a name that was written, at a push or at a fetch; the switches alone did not stop a hook that
 * lies in a folder, so both stand. A git that knows no such hooks (before 2.54) reads past these words.
 * What stays open: a step that a later git adds is not in this list.
 */
const HOOK_EVENTS = ['applypatch-msg', 'pre-applypatch', 'post-applypatch', 'pre-commit', 'pre-merge-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit', 'pre-rebase', 'post-checkout', 'post-merge', 'pre-push', 'pre-receive', 'update', 'proc-receive', 'post-receive', 'post-update', 'reference-transaction', 'push-to-checkout', 'pre-auto-gc', 'post-rewrite', 'sendemail-validate', 'fsmonitor-watchman', 'p4-changelist', 'p4-prepare-changelist', 'p4-post-changelist', 'p4-pre-submit', 'post-index-change']
const NO_DEFINED_HOOKS = HOOK_EVENTS.flatMap((e) => ['-c', `hook.${e}.enabled=false`])

// THE SIGN IN. This tool never asks, and nothing it starts may ask in its place. A sign in helper of the machine can
// open a window and wait there for ever. So git is handed an empty list of helpers and, behind it, only those of the
// machine's own that answer from what is stored: Git Credential Manager (told never to ask by GCM_INTERACTIVE and
// credential.interactive), GitHub's gh, and git's own store and cache. Any other is left out for the call, counted,
// and never named by what it is: such a setting can hold a word of access.
const NO_SHELL = '[^"\';|&$`<>(){}\\r\\n]'
const NO_SHELL_NO_SPACE = '[^\\s"\';|&$`<>(){}]'
const ASKED = [
  /^manager(-core)?$/,
  new RegExp(`^${NO_SHELL}*[\\\\/]git-credential-manager(-core)?(\\.exe)?$`),
  new RegExp(`^"${NO_SHELL}*[\\\\/]git-credential-manager(-core)?(\\.exe)?"$`),
  new RegExp(`^(store|cache)(\\s+--[a-z-]+(=| +)?("${NO_SHELL}*"|${NO_SHELL_NO_SPACE}*))*$`),
  new RegExp(`^!\\s*(gh|"${NO_SHELL}*[\\\\/]gh(\\.exe)?"|'${NO_SHELL}*[\\\\/]gh(\\.exe)?'|${NO_SHELL_NO_SPACE}*[\\\\/]gh(\\.exe)?)\\s+auth\\s+git-credential$`),
]
/** Whether a sign in helper, as a setting of git names it, answers from what is stored and can open no window. */
export const asksNothing = (value) => ASKED.some((shape) => shape.test(String(value).trim()))
/**
 * The line for ssh: what the machine set for it, with the switch that forbids it to ask (OpenSSH: BatchMode; plink:
 * -batch). A program that is neither is not started: OpenSSH's ssh takes its place.
 */
export function sshLine(set) {
  const line = String(set ?? '').trim()
  const program = /^(?:"([^"]+)"|'([^']+)'|(\S+))/.exec(line)
  const name = (program?.[1] ?? program?.[2] ?? program?.[3] ?? '').replace(/\\/g, '/').split('/').at(-1).toLowerCase().replace(/\.exe$/, '')
  if (name === 'ssh') return `${line} -oBatchMode=yes`
  if (name === 'plink' || name === 'tortoiseplink') return `${line} -batch`
  return 'ssh -oBatchMode=yes'
}
/** What git is handed about the sign in. Set once a call by `signIn`; until then no helper at all is asked. */
let HELPERS = ['-c', 'credential.helper=']
let LEFT_OUT = 0
let SSH_SET = ''
const webBase = (address) => {
  try {
    const u = new URL(address)
    return /^https?:$/.test(u.protocol) ? { origin: `${u.protocol}//${u.host}`.toLowerCase(), path: u.pathname.replace(/\/+$/, '') } : null
  } catch {
    return null
  }
}
/**
 * Reads what this machine has set for the sign in at an address and keeps of it what cannot ask. The settings are
 * read into memory alone; no value of them is printed or written anywhere.
 */
async function signIn(git, address) {
  LEFT_OUT = 0
  SSH_SET = ''
  // this one call reads settings and reaches no server; it carries no list of its own, which it would read back
  HELPERS = []
  let r
  try {
    r = await git(['config', '-z', '--get-regexp', '^(credential\\..*helper|core\\.sshcommand)$'])
  } finally {
    HELPERS = ['-c', 'credential.helper=']
  }
  const web = webBase(address)
  for (const entry of r.stdout.toString('utf8').split('\0')) {
    if (!entry) continue
    const cut = entry.indexOf('\n')
    const key = cut < 0 ? entry : entry.slice(0, cut)
    const value = cut < 0 ? '' : entry.slice(cut + 1)
    if (key === 'core.sshcommand') {
      SSH_SET = value
      continue
    }
    if (!web) continue
    const scope = /^credential\.(.+)\.helper$/.exec(key)?.[1]
    if (scope !== undefined) {
      const s = webBase(scope)
      if (!s || s.origin !== web.origin || !(s.path === '' || web.path === s.path || web.path.startsWith(`${s.path}/`))) continue
    }
    if (value === '') {
      // as in git itself: an empty value empties the list that stood before it
      HELPERS = ['-c', 'credential.helper=']
      LEFT_OUT = 0
    } else if (asksNothing(value)) HELPERS.push('-c', `credential.helper=${value}`)
    else LEFT_OUT++
  }
}
/** A sentence for a line of no access: how many helpers were left out, and why. Empty when none was. */
const leftOut = () => (LEFT_OUT ? ` ${LEFT_OUT} sign in ${LEFT_OUT === 1 ? 'helper of this machine was' : 'helpers of this machine were'} not asked, because ${LEFT_OUT === 1 ? 'it' : 'they'} could open a window: this tool asks Git Credential Manager, gh, and git's own store and cache alone.` : '')

function gitEnv(extra = {}) {
  const env = { ...process.env }
  // the command may be called from inside another repository: nothing of that one is handed on
  for (const k of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|COMMON_DIR|NAMESPACE|PREFIX)$/i.test(k)) delete env[k]
  // What git can be set to write down about its own calls holds the lines that go over the wire, and with them a
  // sign in. No such setting of the machine is taken over: no record is written into a file or among git's lines.
  // (The one record the tool itself asks for, in askFilter, is named on that call alone.)
  for (const k of Object.keys(env)) if (/^(GIT_TRACE.*|GIT_TR2.*|GIT_CURL_VERBOSE)$/i.test(k)) delete env[k]
  env.GIT_TERMINAL_PROMPT = '0'
  env.GCM_INTERACTIVE = 'never'
  env.GIT_ASKPASS = ''
  env.SSH_ASKPASS = ''
  // ssh never asks either: not at a terminal, not through a window of its own
  env.GIT_SSH_COMMAND = sshLine(env.GIT_SSH_COMMAND || (env.GIT_SSH ? `"${env.GIT_SSH}"` : '') || SSH_SET)
  env.SSH_ASKPASS_REQUIRE = 'never'
  // a file that is not here is said to be missing; it is never fetched behind the tool's back
  env.GIT_NO_LAZY_FETCH = '1'
  // git takes no other way to origin than the tool's own, whatever a setting of the machine says
  env.GIT_ALLOW_PROTOCOL = WAYS.join(':')
  env.LC_ALL = 'C'
  return { ...env, ...extra }
}

/** How long a program that was told to end is given to go by itself before the end that cannot be refused, in ms. */
export const END_MS = 2000
/** How long the end of what was told to end is looked for after the telling, in ms: then the answer is given without it. */
export const SEEN_MS = 2000
/** How often that is looked at, in ms. */
const LOOK_MS = 10
/** The longest that the watch over a folder waits after a look before it looks again, in ms (see grownPast). */
export const LOOK_WAIT_MS = 20
/** The programs this tool started that run now: a call that is ended from outside ends them with it. */
const LIVE = new Set()
let endsWithUs = false
const TASKKILL = path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'taskkill.exe')

/**
 * Children (POSIX) whose group was found empty after their own end. A group is signalled by its number, and that is
 * the number of the child that led it. While the child runs, or anything of its group does, the system gives the
 * number to nobody else. Once the group is empty the number is free, and a later signal by it could reach a group
 * that another program has made since. So the group is looked at in the moment node sees the child's end (see run),
 * and from the system's first word after that end that nothing of the group is left, no signal is sent by its
 * number again.
 * What stays open: a group that still had something in it at that look, and that emptied later, is signalled by
 * its number for END_MS more at the most (twice that where the call is ended meanwhile). All the system's numbers
 * would have to be handed out once round in that time.
 */
const EMPTY = new WeakSet()
/**
 * A signal for a child and all that it started. Never throws: what is gone is gone.
 * @param {any} child @param {string | number} name @param {string} [platform] @param {(pid: number, name: string | number) => any} [send]
 */
function signal(child, name, platform = process.platform, send = (pid, sig) => process.kill(pid, sig)) {
  try {
    // POSIX: the child leads a process group of its own (it was started so), and the group is signalled.
    // Windows: node ends the child through its own hold on it, never by its number, and does nothing once it has ended
    if (platform === 'win32') child.kill()
    else if (!EMPTY.has(child)) send(-child.pid, name)
  } catch (e) {
    // nothing of it is left. Where the child itself has ended as well, the number is no longer its group's (see
    // EMPTY). The same word about a child that still runs is not taken for that: it holds its number
    if (platform !== 'win32' && e?.code === 'ESRCH' && !stillRuns(child)) EMPTY.add(child)
  }
}
/**
 * Whether a child still runs, as node knows it. Only so long is its number its own: when node has seen its end it
 * lets go of it, and the system may give the same number to another program.
 */
export const stillRuns = (child) => child.pid !== undefined && child.exitCode === null && child.signalCode === null
/** What Windows' own taskkill is told: the program of that number is ended (/F) with all that it started (/T). */
const taskkillWords = (pid) => ['/pid', String(pid), '/T', '/F']
/** taskkill for a number, started. The one who starts it waits for its end and lives on meanwhile (endTree). */
const taskkill = (pid) => spawn(TASKKILL, taskkillWords(pid), { stdio: 'ignore', windowsHide: true })
/**
 * taskkill for a number, run to its end before anything else is done: for the tool's own end (endAll), END_MS at
 * the most. It throws where taskkill could not be run or was not through in that time.
 */
const taskkillNow = (pid) => {
  const r = spawnSync(TASKKILL, taskkillWords(pid), { stdio: 'ignore', windowsHide: true, timeout: END_MS })
  if (r.error) throw r.error
}
/**
 * Whether nothing of a child's group runs any more (POSIX; the child led a group of its own, see run). A member that
 * has ended and only waits to be taken off the list by its parent still answers a signal. It holds nothing and
 * writes nothing, so it counts as gone where the system says which it is (Linux); elsewhere it counts as there
 * until it is off the list.
 * @param {number} pid the child that led the group
 */
export function groupEnded(pid) {
  try {
    process.kill(-pid, 0)
  } catch (e) {
    // ESRCH: nothing of the group is left. Any other word: something is
    return e?.code === 'ESRCH'
  }
  if (process.platform !== 'linux') return false
  try {
    for (const name of fs.readdirSync('/proc')) {
      if (!/^[0-9]+$/.test(name)) continue
      let stat
      try {
        stat = fs.readFileSync(`/proc/${name}/stat`, 'latin1')
      } catch {
        continue // gone between the list and the look
      }
      // behind the name in brackets: the state, the parent, the group
      const [state, , group] = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
      if (Number(group) === pid && state !== 'Z' && state !== 'X') return false
    }
    return true
  } catch {
    return false
  }
}
/**
 * Ends a child with everything it started and calls `then` when that is done or END_MS have passed, whichever
 * comes first. POSIX: the group is told to end, so that git takes its lock files away, and what is left of it gets
 * the end that cannot be refused. Windows knows no such group: its own taskkill ends the tree (/T) at once (/F).
 *
 * TASKKILL IS NEVER HANDED THE NUMBER OF A PROGRAM THAT HAS ENDED. taskkill finds a program by its number, and a
 * number is a program's own only while it runs: a child can end by itself while something it started still holds
 * its pipe, and be told to end after that (its time is over, it gives no sign, a bound is passed). Its number may
 * be another program's by then, and taskkill would end that one with all it started. So an ended child is not
 * handed to taskkill; nothing is lost by that, since the tree of a number that is gone cannot be found by it.
 * What stays open: a child that ends by itself in the moment between the start of taskkill and taskkill's look.
 * node cannot hold a number longer than the program runs.
 * @param {any} child @param {() => void} then @param {string} [platform] @param {(pid: number) => any} [kill]
 * @param {(pid: number, name: string | number) => any} [send] what sends a signal by a number (POSIX; see signal)
 */
export function endTree(child, then, platform = process.platform, kill = taskkill, send = undefined) {
  let over = false
  const done = () => {
    if (over) return
    over = true
    clearTimeout(timer)
    signal(child, 'SIGKILL', platform, send)
    then()
  }
  const timer = setTimeout(done, END_MS)
  if (child.pid === undefined) return void done()
  if (platform !== 'win32') {
    signal(child, 'SIGTERM', platform, send)
    if (child.exitCode !== null || child.signalCode !== null) done()
    else child.once('exit', done)
    return
  }
  if (!stillRuns(child)) return void done()
  try {
    const killer = kill(child.pid)
    killer.once('error', done)
    killer.once('exit', done)
  } catch {
    done()
  }
}
/**
 * Ends at once every program this tool started that still runs. For a call that is ended from outside, and for a
 * tool that ends by itself while something it started still runs. The tool is gone a moment later, so nothing
 * here can be left to be done after it.
 *
 * ON WINDOWS TASKKILL IS WAITED FOR, END_MS at the most for each program. A taskkill that is only started at the
 * tool's end, and left, ends nothing there.
 * MEASURED on a hosted Windows machine (Windows_NT 10.0.26100, node v20.20.2, git 2.56.1.windows.1), 12 times
 * each way. With nothing done at the tool's end, the program node had started for git was gone within a
 * millisecond of the tool, and what git had started ran on. With taskkill started and left: the same, 12 of 12.
 * With taskkill started apart from node: the same, 12 of 12. With taskkill waited for, all of it was gone when
 * the tool was, 12 of 12. Where the name git gives the small starter of Git for Windows (cmd\git.exe), as on a
 * PC, the git that the starter had started ran on as well (3 of 3 each way), and with taskkill waited for it was
 * gone (3 of 3).
 * READ as the reason, not measured: node keeps the programs it starts in a job of Windows that ends with node,
 * so taskkill is ended with the tool or finds git's number no more, and what git starts is in no such job.
 * The other systems: the group is signalled, which needs no waiting.
 * @param {string} [platform] @param {(pid: number) => any} [kill] what ends a number with all it started, and
 * is through when it returns (Windows)
 */
export function endAll(platform = process.platform, kill = taskkillNow) {
  for (const child of LIVE) {
    if (platform === 'win32') {
      // (only one that still runs: see endTree)
      if (!stillRuns(child)) continue
      try {
        kill(child.pid)
      } catch {
        signal(child, 'SIGKILL', platform)
      }
    } else signal(child, 'SIGKILL', platform)
  }
  LIVE.clear()
}

/**
 * One program, started by a list of arguments, never through a shell. It cannot wait for a key: its input is closed
 * unless bytes are handed in. It never throws: the answer holds the code, what it printed, and whether it was ended
 * because it gave no sign (stalled) or because the call's time was over (timeUp).
 *
 * NOTHING HOLDS THE CALL FOR LONG. When the program gives no sign for stallMs, or the clock reaches `deadline`, it is
 * ended with everything it started: told to end, and after END_MS at the latest ended in the way that cannot be
 * refused. The same when the program itself has ended and something it started still holds its pipe open: after
 * END_MS what is left of its group is ended.
 *
 * THE ANSWER OF A RUN THAT WAS ENDED COMES WHEN ITS END WAS SEEN, NOT AT THE TELLING. A program that was told to
 * end is not gone yet, and what it started may still write (MEASURED on a hosted Windows machine: git's index-pack
 * finished its files 60 ms after its tree was ended, while the call that had the answer already removed that
 * folder). So after the telling the answer waits until
 *   - the program has ended and both of its pipes are at their end: whatever it started that took over its
 *     pipes, as all that git starts does, is gone then;
 *   - and, on POSIX, nothing of its group runs any more (groupEnded): that holds also for one that took no pipe.
 * Windows knows no group that could be looked at: one there that took no pipe and that taskkill's one look at
 * the tree missed cannot be seen by what node gives. The wait has its bound: SEEN_MS after the telling the answer
 * is given all the same, and it says in `endSeen` whether the end was seen (true) or not (false). No answer of a
 * run that was ended claims more than that. A program that ended by itself, with its pipes, carries no `endSeen`.
 *
 * NOTHING IS HELD OR FETCHED WITHOUT A BOUND. What the program prints is held in memory up to `most` bytes
 * (OUT_MOST where none is named; bytes that are handed on through onData are not held at all). `endIf` is asked
 * every LOOK_MS while the program runs whether it has gone too far: a fetch that brings more than it may. Past
 * either the program is ended with everything it started, and the answer says `over`.
 * @param {string} file @param {string[]} args
 * @param {{ cwd?: string, env?: Record<string, string>, input?: any, onData?: (chunk: Buffer) => void, stallMs?: number, deadline?: number, endAt?: RegExp, most?: number, endIf?: () => boolean }} [o]
 * @returns {Promise<{ code: number, stdout: Buffer, stderr: string, stalled: boolean, timeUp: boolean, atWord: boolean, over: boolean, missing: boolean, thrown?: any, endSeen?: boolean }>}
 */
function run(file, args, o = {}) {
  return new Promise((resolve) => {
    if (o.deadline !== undefined && Date.now() >= o.deadline) return void resolve({ code: -1, stdout: Buffer.alloc(0), stderr: '', stalled: false, timeUp: true, atWord: false, over: false, missing: false })
    // POSIX: a group of its own, so that the whole of it can be ended, and no terminal that it could ask at
    const child = spawn(file, args, { cwd: o.cwd, env: o.env, stdio: [o.input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' })
    LIVE.add(child)
    if (!endsWithUs) {
      endsWithUs = true
      // (called without a word: node hands a listener the code of the exit, which is nothing endAll asks for)
      process.once('exit', () => endAll())
    }
    const out = []
    const most = o.most ?? OUT_MOST
    let held = 0
    let err = ''
    let stalled = false
    let timeUp = false
    let atWord = false
    let over = false
    let thrown
    let done = false
    let ending = false
    let closed = false
    let timer = null
    let clock = null
    let after = null
    let look = null
    let asking = null
    const end = (answer) => {
      if (done) return
      done = true
      clearTimeout(timer)
      clearTimeout(clock)
      clearTimeout(after)
      clearTimeout(look)
      clearTimeout(asking)
      LIVE.delete(child)
      resolve({ stalled, timeUp, atWord, over, missing: false, thrown, ...answer })
    }
    /** The answer without the child, whose end was not seen: its pipes are let go and the event loop does not wait for it. */
    const leave = (code) => {
      for (const pipe of [child.stdin, child.stdout, child.stderr]) pipe?.destroy()
      child.unref()
      end({ code, stdout: Buffer.concat(out), stderr: err, endSeen: false })
    }
    /** After the telling: the answer when the end is seen, or at `until` without it (see the head of run). */
    const seen = (code, until) => {
      if (done) return
      if (closed && (process.platform === 'win32' || EMPTY.has(child) || groupEnded(child.pid))) return void end({ code, stdout: Buffer.concat(out), stderr: err, endSeen: true })
      if (Date.now() >= until) return void leave(code)
      look = setTimeout(() => seen(code, until), LOOK_MS)
    }
    const stop = (why) => {
      if (done || ending) return
      ending = true
      if (why === 'time') timeUp = true
      else if (why === 'stall') stalled = true
      else if (why === 'word') atWord = true
      else if (why === 'over') over = true
      endTree(child, () => seen(-1, Date.now() + SEEN_MS))
    }
    const sign = () => {
      if (!o.stallMs || ending) return
      clearTimeout(timer)
      timer = setTimeout(() => stop('stall'), o.stallMs)
    }
    child.on('error', (e) => end({ code: -1, stdout: Buffer.alloc(0), stderr: String(e.message), missing: e.code === 'ENOENT' }))
    child.stdout.on('data', (chunk) => {
      sign()
      if (o.onData) {
        if (thrown !== undefined) return
        try {
          o.onData(chunk)
        } catch (e) {
          thrown = e
          err += `\n${e.message}`
          stop('thrown')
        }
      } else {
        // held up to its bound and no further: the chunk that passes it is not kept, nor any after it
        held += chunk.length
        if (held > most) stop('over')
        else out.push(chunk)
      }
    })
    child.stderr.on('data', (chunk) => {
      sign()
      err = (err + chunk.toString('utf8')).slice(-20000)
      // a word of the program at which it must not go on: it is ended there, with everything it started
      if (o.endAt && o.endAt.test(err)) stop('word')
    })
    child.on('close', (code) => {
      closed = true
      // a run that was told to end is not answered here: its answer waits for the telling to be over (see seen)
      if (!ending) end({ code: code ?? -1, stdout: Buffer.concat(out), stderr: err })
    })
    child.on('exit', (code) => {
      // (POSIX) the look at its group in the moment its end is seen: an empty group is not signalled by its number
      // again (see EMPTY). This stands before all else that happens at its end
      if (process.platform !== 'win32') signal(child, 0)
      // it has ended by itself; a pipe that something it started holds open is waited for END_MS and no longer.
      // Then what is left of its group is ended, and that end is looked for as any other. (Windows has no group
      // to end: what holds the pipe there stays, and the answer says that no end was seen.)
      if (!ending)
        after = setTimeout(() => {
          if (done || ending) return
          ending = true
          signal(child, 'SIGKILL')
          if (process.platform === 'win32') leave(code ?? -1)
          else seen(code ?? -1, Date.now() + SEEN_MS)
        }, END_MS)
    })
    sign()
    const ask = () => {
      if (done || ending) return
      let far = false
      try {
        far = o.endIf() === true
      } catch {
        far = false // a look that failed says nothing; the next one comes in LOOK_MS
      }
      if (far) stop('over')
      else asking = setTimeout(ask, LOOK_MS)
    }
    if (o.endIf) asking = setTimeout(ask, LOOK_MS)
    // a wait that is longer than a timer can hold is cut into pieces
    const watch = () => {
      const left = o.deadline - Date.now()
      if (left <= 0) stop('time')
      else clock = setTimeout(watch, Math.min(left, 2 ** 31 - 1))
    }
    if (o.deadline !== undefined) watch()
    if (o.input !== undefined) {
      let closed = false
      child.stdin.on('error', () => {
        closed = true
      })
      child.on('close', () => {
        closed = true
      })
      const feed = async () => {
        if (Buffer.isBuffer(o.input) || typeof o.input === 'string') return void child.stdin.end(o.input)
        for await (const chunk of o.input) {
          if (closed || done || ending) return
          sign()
          if (!child.stdin.write(chunk))
            await new Promise((r) => {
              // one wait, two ways out; the one that was not taken is taken off again, so that none piles up
              const on = () => {
                child.stdin.off('drain', on)
                child.off('close', on)
                child.off('exit', on)
                r(undefined)
              }
              child.stdin.once('drain', on)
              child.once('close', on)
              child.once('exit', on)
            })
        }
        child.stdin.end()
      }
      feed().catch((e) => {
        if (thrown === undefined) thrown = e
        err += `\n${e.message}`
        stop('thrown')
      })
    }
  })
}

/**
 * One call of git by a list of arguments: see `run`. git is called so that it can never ask.
 * @param {string[]} args
 * @param {{ gitDir?: string, hooks?: string, input?: any, onData?: (chunk: Buffer) => void, stallMs?: number, deadline?: number, env?: Record<string, string>, endAt?: RegExp, most?: number, endIf?: () => boolean }} [o]
 * @returns {Promise<{ code: number, stdout: Buffer, stderr: string, stalled: boolean, timeUp: boolean, atWord: boolean, over: boolean, missing: boolean, thrown?: any, endSeen?: boolean }>}
 */
export function runGit(args, o = {}) {
  // (the folder of hooks is named by its whole path or not at all: see NO_HOOKS)
  if (o.hooks !== undefined && !(typeof o.hooks === 'string' && path.isAbsolute(o.hooks))) throw new Error(`the folder of hooks is named to git by its whole path, not as ${o.hooks}`)
  return run('git', [...(o.gitDir ? ['--git-dir', o.gitDir] : []), ...GIT_FIXED, ...NO_DEFINED_HOOKS, ...(o.hooks ? ['-c', `core.hooksPath=${o.hooks}`] : []), ...HELPERS, ...args], { env: gitEnv(o.env), input: o.input, onData: o.onData, stallMs: o.stallMs, deadline: o.deadline, endAt: o.endAt, most: o.most, endIf: o.endIf })
}

// what git says when a sign in is refused or cannot be had. "unable to get password from user" is what a git that
// is told never to ask (credential.interactive=false, as here) says in place of "could not read Username"
const AUTH = /Authentication failed|could not read Username|could not read Password|unable to get password from user|Cannot prompt because user interactivity has been disabled|terminal prompts disabled|Permission to \S+ denied|Permission denied \(publickey\)|returned error: 40[13]|Invalid username or (password|token)|Repository not found|Write access to repository not granted|not authorized|access denied/i
const RULES = /GH0\d\d|protected branch|pre-receive hook declined|push declined|file size limit|Large files detected|pack exceeds maximum allowed size/i
const MOVED = /\(fetch first\)|\(non-fast-forward\)|\[rejected\]|stale info|failed to update ref|cannot lock ref/i
const NO_BRANCH = /couldn't find remote ref|could not find remote ref|no such ref/i

/**
 * What is said of a program that was ended: that all it had started went with it, where that was seen, and where
 * it was not seen, that. No line claims an end that was not seen (see run).
 */
const endedSo = (r) => (r.endSeen === false ? `was ended; whether all that it had started is gone could not be seen within ${SEEN_MS / 1000} s` : r.endSeen === true ? 'was ended with all that it had started' : 'was ended')
/** The last line of what git said, without any name or password. */
function said(r) {
  if (r.missing) return 'git is not on the PATH'
  if (r.stalled) return `it gave no sign and ${endedSo(r)}`
  if (r.timeUp) return `the time of the call was over and it ${endedSo(r)}`
  if (r.over) return `it went past the bound that was set for it and ${endedSo(r)}`
  const lines = redact(r.stderr)
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => l && !/^(Enumerating|Counting|Compressing|Writing|Total|remote: (Enumerating|Counting|Compressing|Total|Resolving))/.test(l))
  const fatal = lines.filter((l) => /fatal|error|rejected|denied|declined/i.test(l))
  return oneLine((fatal.at(-1) ?? lines.at(-1) ?? `git ended with code ${r.code}`).slice(0, 300))
}
/** What a rule of origin said when it refused a push: git's word for it, and the lines of the far end. */
function ruleSaid(r) {
  const word = /\[remote rejected\][^(\r\n]*\(([^)\r\n]*)\)/.exec(r.stdout.toString('utf8'))?.[1]
  const far = redact(r.stderr)
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => /^remote: \S/.test(l))
    .map((l) => l.slice(8).trim())
    .filter((l) => !/^(Enumerating|Counting|Compressing|Total|Resolving)/.test(l))
    .join(' / ')
  return oneLine(`${word ? `(${word})` : ''}: ${far || said(r)}`).slice(0, 500)
}
/** A call that must pass; what it printed, as text. */
async function must(promise, what) {
  const r = await promise
  if (r.missing) fail(CODE.GIT, 'git is not on the PATH; this tool needs git and nothing else')
  if (r.thrown !== undefined) throw r.thrown
  if (r.code !== 0) fail(CODE.GIT, `${what}: ${said(r)}`)
  return r.stdout.toString('utf8')
}

// ---------------------------------------------------------------------------------------------------------------
// Reading a film: one pass, nothing held in memory but one chunk.

/**
 * Size, SHA-256 of the whole file, and for every part its size, its SHA-256 and the name git will give to it.
 * `tick` is called before every chunk: a caller with a clock ends the reading there by throwing.
 * @returns {Promise<{ bytes: number, sha256: string, parts: { n: number, bytes: number, sha256: string, blob: string }[] }>}
 */
export async function scanFile(file, partBytes = PART_BYTES, tick = () => {}) {
  const size = fs.statSync(file).size
  const whole = createHash('sha256')
  const parts = []
  let n = 0
  let want = 0
  let got = 0
  let read = 0
  let sum = createHash('sha256')
  let blob = createHash('sha1')
  const open = () => {
    n++
    want = Math.min(partBytes, size - (n - 1) * partBytes)
    got = 0
    sum = createHash('sha256')
    blob = createHash('sha1').update(`blob ${want}\0`)
  }
  const close = () => parts.push({ n, bytes: want, sha256: sum.digest('hex'), blob: blob.digest('hex') })
  if (size > 0) {
    open()
    for await (const chunk of fs.createReadStream(file, { highWaterMark: 4 * MIB })) {
      tick()
      read += chunk.length
      if (read > size) fail(CODE.CHANGED, `${file} grew while it was read; nothing is sent`)
      whole.update(chunk)
      let at = 0
      while (at < chunk.length) {
        if (got === want) {
          close()
          open()
        }
        const take = Math.min(chunk.length - at, want - got)
        const piece = chunk.subarray(at, at + take)
        sum.update(piece)
        blob.update(piece)
        got += take
        at += take
      }
    }
    if (read !== size || got !== want) fail(CODE.CHANGED, `${file} shrank while it was read; nothing is sent`)
    close()
  }
  return { bytes: size, sha256: whole.digest('hex'), parts }
}

/** SHA-256 of a stretch of a file, read by an open handle. */
function sumOfRange(fd, start, length) {
  const h = createHash('sha256')
  const buffer = Buffer.allocUnsafe(Math.min(4 * MIB, Math.max(1, length)))
  let left = length
  let at = start
  while (left > 0) {
    const n = fs.readSync(fd, buffer, 0, Math.min(buffer.length, left), at)
    if (n <= 0) break
    h.update(buffer.subarray(0, n))
    left -= n
    at += n
  }
  return left === 0 ? h.digest('hex') : null
}
function sumOfFile(file) {
  const fd = fs.openSync(file, 'r')
  try {
    const size = fs.fstatSync(fd).size
    return { bytes: size, sha256: sumOfRange(fd, 0, size) }
  } finally {
    fs.closeSync(fd)
  }
}
function writeAll(fd, chunk, at) {
  let done = 0
  while (done < chunk.length) done += fs.writeSync(fd, chunk, done, chunk.length - done, at + done)
}
/**
 * A NUMBER OF A FILE THAT IS NONE: all 64 bits set. Windows gives it to each file for which it has no number of
 * its own in 64 bits, as on a disk whose numbers for files have 128 bits (ReFS): several files of one disk can
 * read so at once, and they are not one file. READ in Microsoft's description of that number ([MS-FSCC] 2.1.9,
 * "64-bit file ID"): where a file system has no such numbers the field "MUST be set to 0, and MUST be ignored",
 * and for "files for which a unique 64-bit file ID cannot be established, this field MUST be set to
 * 0xFFFFFFFFFFFFFFFF, and MUST be ignored". node hands the 64 bits on as they are: read with a sign they are -1
 * (node v20.20.2 keeps its exact numbers of a file in a BigInt64Array), read without one 18446744073709551615.
 */
const NO_FILE_NUMBER = 0xffffffffffffffffn
/**
 * The bytes that stand under a folder, by one look: a walk through the folder and all that lies under it.
 * A FILE THAT STANDS THERE UNDER SEVERAL NAMES IS COUNTED ONCE (from version 1.4.7 on). On Linux git gives a
 * finished pack its name as a second name for the same file (a hard link) and takes the name under which it was
 * written away after that; between the two steps the one pack stands under two names. Before, the size of every
 * name was added: a look in that moment found the pack twice, and the watch over the fetch of a true part said
 * that origin had sent more than its bound (see grownPast). MEASURED by the render builder (git 2.53.0, node
 * v20.20.2, ext4): beside heavy work in 18 of 40 fetches of one object of 27,652,519 bytes against the bound of
 * 28,701,095, each time while git still ran, each time with the pack of 27,656,781 bytes under its two names,
 * one file by the system's numbers for it.
 * THE RULE. Within one look a file is known by the system's two numbers for it, the disk and the file (device
 * and inode), read exactly. Names with the same two numbers are one file, counted once, where at least one of
 * them was seen with a link count above 1 and the look saw the same size at each of them. In every other case
 * every name is counted, as before: where each of the names was seen with a link count of 1, or where their
 * sizes differ (two files then, the second with a number that the system gave out again within the look), and
 * where one of the two numbers cannot be read exactly, or the number of the file reads 0 or reads as none
 * (NO_FILE_NUMBER). A link count that cannot be read exactly is none above 1. A name that is gone between the
 * listing and the look at it is passed over, as before.
 * SO THE COUNT IS SMALLER THAN IT WAS IN ONE CASE ALONE, one file under several names, and it is the room that
 * the file takes then. Where every file has one name (as where git renames, on Windows), it is the count it was.
 * @param {string} dir
 * @param {(p: string) => any} [stat] the look at one name, which follows no link: its size, nlink, dev and ino (handed in by the tests alone)
 * @returns {number}
 */
export function dirBytes(dir, stat = (p) => fs.lstatSync(p, { bigint: true })) {
  /** What is counted at every name. */
  let sum = 0n
  /**
   * The files of this look by their two numbers: whether a name of it was seen with a link count above 1, its
   * size, whether that was the size at each of its names, and the sizes at all its names together.
   * @type {Map<string, { linked: boolean, size: bigint, same: boolean, all: bigint }>}
   */
  const files = new Map()
  const walk = (folder) => {
    let entries = []
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = path.join(folder, e.name)
      if (e.isDirectory()) {
        walk(p)
        continue
      }
      let st
      let size
      try {
        st = stat(p)
        size = BigInt(st.size)
      } catch {
        // a file git took away meanwhile
        continue
      }
      if (typeof st.dev !== 'bigint' || typeof st.ino !== 'bigint' || st.ino === 0n || BigInt.asUintN(64, st.ino) === NO_FILE_NUMBER) {
        sum += size
        continue
      }
      const linked = typeof st.nlink === 'bigint' && st.nlink > 1n
      const key = `${st.dev}:${st.ino}`
      const seen = files.get(key)
      if (!seen) files.set(key, { linked, size, same: true, all: size })
      else {
        if (linked) seen.linked = true
        if (size !== seen.size) seen.same = false
        seen.all += size
      }
    }
  }
  walk(dir)
  for (const f of files.values()) sum += f.linked && f.same ? f.size : f.all
  return Number(sum)
}
/**
 * A WATCH OVER A FOLDER INTO WHICH IS FETCHED: whether it has grown by more than `most` bytes since the watch began.
 * git knows no bound for what a fetch may bring (a far end can be told one for what it takes, receive.maxInputSize,
 * a fetching end cannot), so the folder itself is looked at while git fetches (see run, endIf), and once more when
 * git has ended: what came between two looks counts as well. A look is a walk through the folder; it is never
 * begun sooner than ten times what the look before it took, so that the watch costs a tenth of the time as a rule,
 * AND IT IS BEGUN LOOK_WAIT_MS AFTER THE LOOK BEFORE IT AT THE LATEST, HOWEVER LONG THAT LOOK TOOK. A look that
 * is held up for a moment (a busy disk, a pause of node itself) must not leave the folder unseen for ten times
 * that moment: a fetch brings a great deal in that time.
 * MEASURED on a hosted Windows machine (Windows_NT 10.0.26100, 4 processors, node v20.20.2, git 2.56.1.windows.1;
 * run 47047696849 of the branch rehearsal/584-windows-watch, where this watch wrote down its looks): a head of
 * 80 MiB of words was fetched from a folder of the same disk against its bound of 16,777,216 bytes, 24 times with
 * each wait. A look took 0.4 to 0.5 ms as a rule and up to 50.7 ms. With no upper end to the wait, one fetch
 * whose longest look took 19.4 ms went 221.3 ms without a look, and its first look past the bound found
 * 27,843,964 bytes in the folder. With the wait held to 20 ms the longest time without a look was 79.2 ms, with
 * looks of up to 50.7 ms among them, and no first look past the bound found more than 19,458,044 bytes.
 * And in the tests of this tool on such a machine (run 47045107706, before this upper end) the watch once did
 * not end the fetch of such a head at all: git had ended before a look found the folder past its bound.
 * The watch says when the number is passed. It does not hold the folder to it: what arrives until git's end has
 * taken hold is in the folder too (see TIP_MOST for what was measured). And a fetch can still run to its end
 * between two looks; then the look after git's end says that the number is passed.
 * @param {string} dir @param {number} most
 * @param {(dir: string) => number} [look] the bytes that stand under a folder
 * @param {() => number} [clock] the time in ms
 */
export function grownPast(dir, most, look = dirBytes, clock = Date.now) {
  const from = look(dir)
  let next = 0
  let last = false
  const now = () => {
    const t0 = clock()
    last = look(dir) - from > most
    const t1 = clock()
    next = t1 + Math.min(10 * (t1 - t0), LOOK_WAIT_MS)
    return last
  }
  return { now, soon: () => (clock() < next ? last : now()) }
}
/**
 * WHAT BECAME OF A FETCH THAT BROUGHT MORE THAN ITS BOUND, IN WORDS. The watch ends such a fetch (`ended`). Or git
 * had ended before a look found the folder past its bound, and the look after git's end found it so (see
 * grownPast): the fetch was not ended by this tool then, and its line does not say that it was. The refusal is the
 * same in both cases, and what the fetch brought is removed in the same way.
 * @param {boolean} ended @param {string} [what]
 */
const pastBound = (ended, what = 'the fetch') => (ended === true ? `${what} was ended there` : `${what} had ended before the watch over it looked again`)
function freeBytes(dir) {
  try {
    const s = fs.statfsSync(dir)
    return Number(s.bavail) * Number(s.bsize)
  } catch {
    return null
  }
}
/**
 * The free room of a folder, which must be known before bytes are put there. Where the machine cannot say it,
 * nothing is begun: a disk that runs full in the middle is what the look at the room is there to keep away.
 */
function roomOf(free, dir, what, more) {
  const n = free(dir)
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) fail(CODE.ROOM, `the free room of ${dir} cannot be read on this machine, so it is not known whether ${what} fits there. Nothing is begun without that. Name a folder on a disk whose free room can be read`, more)
  return n
}
/** A folder with all it holds, taken away in one go: one look at what it holds, and a few tries where the system holds a file for a moment. */
const removeOnce = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 2, retryDelay: 50 })
/** How long the removal of a folder of the tool's own is begun again, in ms. */
export const REMOVE_MS = 15_000
const HELD_FOR_NOW = new Set(['ENOTEMPTY', 'EEXIST', 'EBUSY', 'EPERM', 'EACCES', 'EMFILE', 'ENFILE'])
/**
 * A FOLDER OF THE TOOL'S OWN IS TAKEN AWAY WITH ALL THAT STILL ARRIVES IN IT. Node looks once at what a folder holds
 * and then removes it. A file that comes in after that look stops it for good, however often its last step is
 * tried: so a program that was told to end and was not gone yet left a folder that "was not empty" (MEASURED on a
 * hosted Windows machine: git's index-pack finished its files 60 ms after its tree was ended, 1 call in 20). The
 * removal is therefore begun again with a fresh look, until the folder is gone or `ms` have passed; then the
 * system's refusal is thrown on. Between two tries the call waits without holding anything else up.
 * @param {string} dir @param {number} [ms]
 */
async function clear(dir, ms = REMOVE_MS) {
  const until = Date.now() + ms
  for (let wait = 20; ; wait = Math.min(wait * 2, 500)) {
    try {
      return removeOnce(dir)
    } catch (e) {
      if (!HELD_FOR_NOW.has(e?.code) || Date.now() + wait > until) throw e
      await new Promise((r) => setTimeout(r, wait))
    }
  }
}
/**
 * TIDYING UP NEVER TAKES THE PLACE OF A CALL'S ANSWER. A folder of the tool's own is taken away when its work is
 * over (see clear). Where the system does not let it go in time, the folder stays, and that is said in a sentence
 * beside the answer the work gave: the answer, its state and its code stay what they were. This never throws.
 * @param {string} dir @param {string} what @param {number} [ms]
 * @returns {Promise<{ dir: string, line: string } | null>} null when the folder is gone
 */
async function tidy(dir, what, ms) {
  try {
    await clear(dir, ms)
    return null
  } catch (e) {
    return { dir, line: `${what} ${dir} could not be taken away: the system says ${e?.code ?? 'no'} at ${e?.syscall ?? 'its removal'}. It stays where it is, which costs room and nothing else` }
  }
}
/** An answer or a refusal with what stayed behind named beside it. Nothing else of it changes. */
function noted(outcome, stayed) {
  if (!stayed.length) return outcome
  const lines = stayed.map((x) => x.line).join('. ')
  const leftBehind = stayed.map((x) => x.dir)
  if (outcome instanceof PartsError) return new PartsError(outcome.code, `${outcome.message.replace(/\.$/, '')}. ${lines}`, { ...outcome.more, leftBehind }, outcome.way)
  if (outcome instanceof Error) {
    try {
      outcome.message = `${outcome.message.replace(/\.$/, '')}. ${lines}`
    } catch {
      // an error whose words cannot be changed keeps them
    }
    return outcome
  }
  return { ...outcome, note: outcome.note ? `${outcome.note.replace(/\.$/, '')}. ${lines}` : lines, leftBehind }
}
/**
 * The work of a call, then its tidying up, then the work's own answer or refusal. What the tidying up could not
 * take away is named beside it (see tidy); a failure of the tidying up is never thrown in the work's place.
 * @template T @param {() => Promise<T>} work @param {() => Promise<({ dir: string, line: string } | null)[]>} tidyUp
 * @returns {Promise<T>}
 */
async function tidied(work, tidyUp) {
  let answer
  let refusal = null
  try {
    answer = await work()
  } catch (e) {
    refusal = { e: asRefusal(e) }
  }
  let stayed = []
  try {
    stayed = (await tidyUp()).filter(Boolean)
  } catch (e) {
    stayed = [{ dir: '', line: `the tidying up after the work did not pass (${oneLine(redact(String(e?.message ?? e))).slice(0, 200)})` }]
  }
  if (refusal) throw noted(refusal.e, stayed)
  return noted(answer, stayed)
}

// ---------------------------------------------------------------------------------------------------------------
// The manifest.

/** The manifest of a sending. The same files give the same bytes, call after call. */
export function buildManifest({ files, partBytes, pin = null, engine = null, planSha256 = null, commit = null }) {
  const sorted = [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  if (sorted.length > 99) fail(CODE.USAGE, `${sorted.length} files are more than the 99 this tool names`)
  const list = sorted.map((f, i) => ({
    name: f.name,
    dir: dirName(i + 1, f.name),
    bytes: f.bytes,
    sha256: f.sha256,
    parts: f.parts.map((p) => ({ n: p.n, name: partName(p.n), bytes: p.bytes, sha256: p.sha256, blob: p.blob })),
  }))
  return {
    format: FORMAT,
    tool: { name: NAME, version: VERSION, commit },
    pin,
    engine,
    planSha256,
    partBytes,
    bytes: list.reduce((a, f) => a + f.bytes, 0),
    parts: list.reduce((a, f) => a + f.parts.length, 0),
    files: list,
  }
}
export const manifestBytes = (manifest) => Buffer.from(JSON.stringify(manifest, null, 1) + '\n', 'utf8')
export const doneBytes = (manifest, manifestSha256) => Buffer.from(JSON.stringify({ format: FORMAT, done: true, manifestSha256, files: manifest.files.length, parts: manifest.parts, bytes: manifest.bytes }, null, 1) + '\n', 'utf8')

/** A manifest as it was read from a branch: every field is held to its rule, and the first thing wrong is said. */
export function readManifest(bytes) {
  let m
  try {
    m = JSON.parse(Buffer.from(bytes).toString('utf8'))
  } catch {
    fail(CODE.MANIFEST, `${MANIFEST_PATH} is not JSON`)
  }
  const bad = (why) => fail(CODE.MANIFEST, `${MANIFEST_PATH} is not a manifest of ${FORMAT}: ${why}`)
  if (!m || typeof m !== 'object' || m.format !== FORMAT) bad(`its format is ${JSON.stringify(m?.format)}`)
  if (!Number.isSafeInteger(m.partBytes) || m.partBytes < 1) bad('partBytes is no whole number above 0')
  // no part that this tool could not have cut: the room for one part is looked at by this number
  if (m.partBytes >= PART_LIMIT) bad(`partBytes is ${m.partBytes}, and this tool cuts no part of ${PART_LIMIT} bytes or more`)
  if (!Array.isArray(m.files) || !m.files.length) bad('it names no file')
  const names = new Set()
  const dirs = new Set()
  let bytes_ = 0
  let parts_ = 0
  m.files.forEach((f, i) => {
    const at = `file ${i + 1}`
    if (!f || typeof f.name !== 'string' || !f.name || /[\\/]/.test(f.name)) bad(`${at} has no plain name`)
    if (names.has(f.name)) bad(`the name "${f.name}" stands twice`)
    names.add(f.name)
    if (typeof f.dir !== 'string' || !/^[0-9]{2}-[a-z0-9-]{1,60}$/.test(f.dir) || dirs.has(f.dir)) bad(`${at}: the folder ${JSON.stringify(f.dir)} is not a name of this tool or stands twice`)
    dirs.add(f.dir)
    if (!isCount(f.bytes) || f.bytes < 1) bad(`${at}: its size is no whole number above 0`)
    if (typeof f.sha256 !== 'string' || !hex(64).test(f.sha256)) bad(`${at}: its SHA-256 is not 64 hex`)
    const want = Math.ceil(f.bytes / m.partBytes)
    if (!Array.isArray(f.parts) || f.parts.length !== want) bad(`${at}: ${f.bytes} bytes are ${want} parts of ${m.partBytes}, the manifest lists ${f.parts?.length}`)
    f.parts.forEach((p, k) => {
      const size = k + 1 === want ? f.bytes - (want - 1) * m.partBytes : m.partBytes
      if (!p || p.n !== k + 1 || p.name !== partName(k + 1)) bad(`${at}: part ${k + 1} is numbered or named otherwise`)
      if (p.bytes !== size) bad(`${at}: part ${k + 1} has ${p.bytes} bytes where ${size} belong`)
      if (typeof p.sha256 !== 'string' || !hex(64).test(p.sha256)) bad(`${at}: part ${k + 1} has no SHA-256 of 64 hex`)
      if (typeof p.blob !== 'string' || !hex(40).test(p.blob)) bad(`${at}: part ${k + 1} has no git name of 40 hex`)
    })
    bytes_ += f.bytes
    parts_ += f.parts.length
  })
  if (m.bytes !== bytes_ || m.parts !== parts_) bad('its totals are not the sums of its files')
  return m
}

// ---------------------------------------------------------------------------------------------------------------
// THE ADDRESS GIT REALLY GOES TO. The address that was named is not yet the address git uses. Settings of the
// machine, of its user or of a folder turn one address into another (url.<base>.insteadOf), give pushes an address
// of their own (url.<base>.pushInsteadOf, remote.origin.pushurl) or a second one beside the first (a further
// remote.origin.url). A master that is pushed there is published in a place nobody named, and the tool would say
// DONE of it; a sending that is read from there is not the one that was handed over. So git itself is asked where
// it would go, with the very settings its next call runs with. The answer must be one address, and the place that
// was named; anything else ends the call with code 40 and a line that names both.
//
// NO ADDRESS IS HANDED TO A CALL THAT REACHES ORIGIN. An address on git's command line is also looked up as the
// name of a remote, and a setting can give a remote of that very name another address (measured: git then reads
// the other place and says nothing). So every such call names "origin", in a git folder of the tool's own in which
// the tool wrote the address as origin's and asked this question a moment before: the parts folder at the sending
// end (before every reading of origin's head and before every push), and at the receiving end the folder of the
// head and the folder of each file that is fetched.
//
// What stays open: a setting that changes in the moment between the question and the call; what ssh's own
// settings make of a host name; a proxy; and where a server sends a request on. git does not say these, and this
// tool cannot ask.

/**
 * THE PROGRAMS AT THE FAR END ARE GIT'S OWN. A setting can name another program to take a push or to hand out a
 * fetch (remote.origin.receivepack, remote.origin.uploadpack): over ssh and in a folder of this machine that
 * program is started in place of git's, and it can put a push anywhere. git takes the name on its command line
 * before any setting, so every call that reaches origin carries it. (Over https there is no such program, and
 * the switch changes nothing there.)
 */
const UPLOAD = '--upload-pack=git-upload-pack'
const RECEIVE = '--receive-pack=git-receive-pack'

/**
 * Refuses unless git, asked in `gitDir` (where origin is named), would read `address` and nothing else and, where
 * `push` is set, would push to it and to nothing else.
 * @param {any} git @param {string} gitDir @param {string} address @param {{ push?: boolean, ways?: string[], more?: any }} [o]
 */
async function sameAddress(git, gitDir, address, o = {}) {
  const shown = redact(address)
  const want = placeOf(address)
  for (const push of o.push ? [false, true] : [false]) {
    const r = await git(['remote', 'get-url', ...(push ? ['--push'] : []), '--all', 'origin'], { gitDir, most: MIB })
    if (r.missing) fail(CODE.GIT, 'git is not on the PATH; this tool needs git and nothing else')
    if (r.code !== 0) fail(CODE.GIT, `git did not say where it goes for ${shown}: ${said(r)}. Without that answer nothing is sent or fetched`, o.more)
    const lines = r.stdout.toString('utf8').split(/\r?\n/).filter((l) => l !== '')
    if (lines.length === 1 && (lines[0] === address || placeOf(lines[0]) === want)) continue
    // a way this tool does not use is said as that, as before (see wayKept)
    const way = lines.map(wayOf).find((w) => !(o.ways ?? WAYS).includes(w))
    if (way !== undefined) fail(CODE.GIT, `git on this machine turns ${shown} into the way "${way}", which this tool does not use: a setting of git there rewrites the address (url.<base>.insteadOf). Nothing was sent or fetched that way. Take the setting away, or name the address it does not touch`, o.more)
    // (shown without a name or a word of access, and without what may stand behind a question mark)
    const to = lines.length ? lines.map((l) => redact(l).replace(/[?#].*$/, '').slice(0, 200)).join(' and ') : 'no address at all'
    if (push) fail(CODE.GIT, `git on this machine would push to ${to}, not to ${shown} alone, the address that was named: a setting of git gives pushes another address (remote.origin.pushurl, url.<base>.pushInsteadOf, url.<base>.insteadOf or a second remote.origin.url; in the tool's folder, of this user or of the machine). Nothing is pushed there. Take the setting away, or name the address that is meant`, o.more)
    fail(CODE.GIT, `git on this machine would read ${to}, not ${shown} alone, the address that was named: a setting of git turns the address into another (url.<base>.insteadOf or a second remote.origin.url; in the tool's folder, of this user or of the machine). Nothing is read from there or sent there. Take the setting away, or name the address that is meant`, o.more)
  }
}

/**
 * A PROMISE THAT STANDS OUTSIDE THE TOOL'S FOLDERS. A setting of the machine or of its user can make a remote one
 * from which git fetches a missing file by itself (remote.<name>.promisor), in every folder of git there, a scratch
 * place of this tool included. Every call of this tool tells git never to do so (GIT_NO_LAZY_FETCH, see gitEnv); but
 * a git that is older than that word does not hear it, and a hand in a scratch place that was kept does not say it.
 * So such a setting ends the call before anything is fetched, with a line that names it. A setting that says no
 * (false) is no promise.
 * @param {any} git @param {string} gitDir a git folder made a moment before, which holds no setting of its own yet
 */
async function noPromise(git, gitDir) {
  const r = await git(['config', '-z', '--type=bool', '--get-regexp', '^remote\\..*\\.promisor$'], { gitDir, most: MIB })
  if (r.missing) fail(CODE.GIT, 'git is not on the PATH; this tool needs git and nothing else')
  // git's own code for "no such setting"
  if (r.code === 1 && r.stdout.length === 0) return
  if (r.code !== 0) fail(CODE.GIT, `git did not say whether a setting of this machine lets it fetch by itself: ${said(r)}. Without that answer nothing is fetched`)
  for (const entry of r.stdout.toString('utf8').split('\0')) {
    if (!entry) continue
    const cut = entry.indexOf('\n')
    // a key without a value counts as yes, as in git itself
    if (cut >= 0 && entry.slice(cut + 1) === 'false') continue
    const key = oneLine(redact(cut < 0 ? entry : entry.slice(0, cut))).slice(0, 200)
    fail(CODE.GIT, `a setting of git on this machine (${key}) lets git fetch missing files by itself in every folder, a scratch place of this tool included. This tool reads a sending only where nothing is fetched behind its back. Nothing was fetched. Take the setting away, then call the same line again`)
  }
}

// ---------------------------------------------------------------------------------------------------------------
// THE HEAD OF A BRANCH WITHOUT ITS FILES. A sending is read by its last commit and its lists of names alone; each
// part is then fetched by itself. git can ask a server for that (--filter=blob:none), but a server that does not
// take the filter is not held by it: git says one line and then fetches the commit with every file, which here is
// the whole film, before any room on the disk was looked at. So this tool never begins such a fetch on trust:
//   1. it asks origin first what it can do. That is a list of names (ls-remote), by which no commit and no file is
//      fetched; what the server says about itself is read from git's own record of the talk (GIT_TRACE_PACKET, to a
//      file that is removed again). No filter there, or no word about it: a refusal, and nothing was fetched.
//   2. the fetch itself is watched for git's line about a filter that was not taken, and ended at it.
//   3. what came is looked at: a file that came with the head is a refusal as well.

/** git's own line when a server (in git's older way of speaking) does not hand out a file that was asked for by its name. */
const NOT_BY_NAME = /Server does not allow request for unadvertised object/i
/** git's own line when a server does not take a filter that was asked for. */
const NO_FILTER_SAID = /filtering not recognized by server/i

/**
 * Whether a far end says that it takes git's filter, read from git's record of what it sent when asked for its names.
 * true, false, or null when its list of what it can do was not seen at all (which is never taken for yes).
 * @param {string} trace
 * @returns {boolean | null}
 */
export function filterIn(trace) {
  let seen = null
  for (const line of String(trace).split(/\r?\n/)) {
    // only what this end was sent counts: "git<" or "ls-remote<", not what it sent itself, and not what the far end
    // of a folder on this machine was sent ("upload-pack<")
    const m = /packet:\s+(\S+?)< (.*)$/.exec(line)
    if (!m || m[1] === 'upload-pack') continue
    // protocol 2 has a line of its own for what a fetch can do there; protocol 0 and 1 name everything behind the
    // first of the names, after a zero byte (which the record writes as \0)
    const two = /^fetch(?:=(.*))?$/.exec(m[2])
    const zero = /^[0-9a-f]{40,64} [^\\]*\\0(.*)$/.exec(m[2])
    const can = two ? (two[1] ?? '') : zero ? zero[1] : null
    if (can === null) continue
    if (can.split(' ').includes('filter')) return true
    seen = false
  }
  return seen
}

/**
 * Asks origin what it can do. Nothing is fetched by that. Answers what git answered, and `takes`: true, false, or
 * null (not seen, or the call did not pass).
 */
async function askFilter(git, address, branch, dir, stallMs, gitDir) {
  const record = path.join(path.resolve(dir), `${NAME}-asked-${process.pid}-${Date.now().toString(36)}.txt`)
  try {
    // the record grows with what the far end says, so it has its bound: a far end that speaks git's older way names
    // every branch and tag it has, whichever was asked for
    const grown = () => {
      try {
        return fs.statSync(record).size > ASK_MOST
      } catch {
        return false // not written yet
      }
    }
    const r = await git(['ls-remote', '--quiet', UPLOAD, 'origin', `refs/heads/${branch}`], { gitDir, stallMs, env: { GIT_TRACE_PACKET: record }, most: ASK_MOST, endIf: grown })
    if (r.over || grown()) fail(CODE.FETCH, `${redact(address)} said more than ${ASK_MOST} bytes when it was asked for the name of one branch; this tool reads no more than that of what a far end says of itself. Nothing was fetched`, undefined, WAY.STOP)
    let text = ''
    try {
      const fd = fs.openSync(record, 'r')
      try {
        // what a server can do stands at the very start of the talk
        const head = Buffer.alloc(MIB)
        text = head.subarray(0, fs.readSync(fd, head, 0, head.length, 0)).toString('latin1')
      } finally {
        fs.closeSync(fd)
      }
    } catch {
      text = ''
    }
    return { ...r, takes: r.code === 0 ? filterIn(text) : null }
  } finally {
    try {
      fs.rmSync(record, { force: true })
    } catch {
      // it lies in a folder of the tool's own and holds names alone
    }
  }
}

/** The refusal for an origin that does not hand out a branch without its files. @returns {never} */
function noFilter(shown, branch, how) {
  const tail = `This tool reads a sending only from a server that takes git's filter: GitHub does, and a git server of one's own does when it is set so (uploadpack.allowFilter=true)`
  if (how === 'no') return fail(CODE.NO_FILTER, `${shown} does not hand out a branch without its files: it does not take git's filter (blob:none), and a fetch of the head of ${branch} would bring every part with it. Nothing was fetched. ${tail}`)
  if (how === 'unseen') return fail(CODE.NO_FILTER, `${shown} did not say whether it hands out a branch without its files (its list of what it can do was not seen in git's record of the talk), so the head of ${branch} is not fetched: it could bring every part with it. Nothing was fetched. ${tail}`)
  if (how === 'ended') return fail(CODE.NO_FILTER, `${shown} said that it hands out a branch without its files and then did not take git's filter for the head of ${branch}; the fetch was ended at git's word about it, and nothing of it is used. ${tail}`)
  return fail(CODE.NO_FILTER, `${shown} sent files with the head of ${branch} though it was asked for none; nothing of it is used. ${tail}`)
}
/** The names of git's pack files in a git folder, by one look. */
function packsOf(gitDir) {
  try {
    return fs.readdirSync(path.join(gitDir, 'objects', 'pack'))
  } catch {
    return []
  }
}
/** What a fetch that went past its bound brought into a git folder of the tool's own: every pack file that was not there before it. */
function dropNewPacks(gitDir, before) {
  const dir = path.join(gitDir, 'objects', 'pack')
  for (const n of packsOf(gitDir)) {
    if (before.has(n)) continue
    try {
      fs.chmodSync(path.join(dir, n), 0o666)
      fs.rmSync(path.join(dir, n), { force: true })
    } catch {
      // held by another program for the moment: it costs room and nothing else
    }
  }
}
/**
 * GIT'S LOCK OF A FETCH, AND WHY NO CALL MEETS THE LOCK OF ANOTHER. A fetch with --depth holds git's lock
 * shallow.lock in its git folder from the far end's answer until its pack has arrived. Told to end, git takes
 * that file away itself. Ended in the way that cannot be refused it does not, and Windows knows no other way to
 * end a tree (taskkill /T /F). The file then stays, and every later fetch with --depth in that folder stops at it
 * ("Unable to create '.../shallow.lock': File exists"), whoever calls and however often. MEASURED with git 2.53.0
 * on Linux, a fetch ended by SIGKILL in the middle of its pack: the lock stayed 5 times of 5, the next fetch there
 * stopped at it 5 times of 5, and went through 5 times of 5 when the file was gone. MEASURED the same on a hosted
 * Windows machine (git 2.56.1.windows.1), the fetch ended by taskkill /T /F, 5 times with the real git and 5
 * times with the starter of Git for Windows: stayed 10 of 10, stopped 10 of 10, went through 10 of 10.
 * The same holds for git's other locks: of a setting (config.lock) and of a name (refs/....lock). Each is laid
 * before the write and taken away after it; a write that is cut off between the two leaves it.
 *
 * Up to version 1.3.0 all calls of send worked in one git folder. The tool took the lock of a fetch away where it
 * had ended that fetch itself and had seen its end, and named any other with code 39. But a call that is ended
 * hard itself (the window closed, the power gone, the whole tree ended from outside) runs none of its own
 * ending: the lock stood, and the same line ended with code 39 at every call until a hand removed the file.
 *
 * NOW EVERY CALL WORKS IN A GIT FOLDER OF ITS OWN (see PARTS_FOLDER_MARK). What git left half done in a call
 * that ended lies in a folder that no later call uses, and goes with that folder as a whole: at the end of its
 * call, or by its record at the start of the next. THE TOOL TAKES NO LOCK OF GIT'S AWAY BY ITSELF ANY MORE, AND
 * NEEDS NONE TAKEN AWAY BY HAND. It cannot judge a lock: a git that a hard end left running may still hold it.
 * Such a git works for nobody any more, in a folder that nobody uses. On Windows the system keeps what it holds
 * (MEASURED on that hosted machine: the system refused to take the lock away while the fetch that held it ran,
 * EBUSY, 6 times of 6): the folder stays then, with its record, and the next call tries again. Elsewhere the
 * system lets it go (MEASURED on Linux, 3 times of 3); what that git then does with its fetch is not measured.
 *
 * THE LOCK THAT STANDS IN THE CALL'S OWN FOLDER BEFORE A FETCH is the one that is left. No step of this tool
 * leaves it there: a call whose fetch was ended ends with it. So another program laid it, or a git whose end
 * this call could not see still fetches there; from here nobody can see which. The file is not judged: no fetch
 * is started that could only stop at it, and the call ends with code 39 and a line that names it. The same line
 * again works in a new folder.
 * @param {string} gitDir the git folder of this call
 */
function shallowLockStands(gitDir) {
  const lock = path.join(gitDir, 'shallow.lock')
  if (!look(lock)) return
  fail(CODE.BUSY, `git's own lock ${lock} stands in the git folder of this call before its fetch: another program laid it there, or a git still fetches there; from here nobody can see which. Nothing was fetched. Call the same line again: it works in a git folder of its own, and this one goes with its call`, { lock }, WAY.AGAIN)
}
/** What an ended fetch left half written in a git folder of the tool's own: git's unfinished pack files. */
function dropHalfPacks(gitDir) {
  const dir = path.join(gitDir, 'objects', 'pack')
  let names = []
  try {
    names = fs.readdirSync(dir)
  } catch {
    return
  }
  for (const n of names) {
    if (!/^tmp_(pack|idx|rev)_/.test(n)) continue
    try {
      fs.chmodSync(path.join(dir, n), 0o666)
      fs.rmSync(path.join(dir, n), { force: true })
    } catch {
      // held for a moment by a program that is ending: it costs room and nothing else
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Small steps in a git folder: no index and no work tree, objects written and trees built by name.

/** The head of a branch on origin, asked in a git folder where origin is named (see sameAddress). */
async function lsRemote(git, gitDir, branch) {
  const ref = `refs/heads/${branch}`
  const r = await git(['ls-remote', '--quiet', UPLOAD, 'origin', ref], { gitDir, stallMs: STALL_SECONDS * 1000 })
  if (r.code !== 0) return { ok: false, r }
  for (const line of r.stdout.toString('utf8').split('\n')) {
    const [oid, name] = line.split('\t')
    if (name === ref && hex(40).test(oid)) return { ok: true, head: oid }
  }
  return { ok: true, head: null }
}
/** What a tree holds that is no plain file (another repository hung in, a link, a file that may be run), by its map. */
const ODD = new WeakMap()
const oddOf = (map) => ODD.get(map) ?? []
/**
 * Every plain file of a commit: path to git name. Reads trees only. What is no plain file is kept beside (oddOf).
 * Where `most` is named and the list is longer than that many bytes, null: lists of names can be written short and
 * read long (one list named a thousand times over in another), so the size of what was fetched does not bound them.
 */
async function treeOf(git, gitDir, commit, most) {
  const r = await git(['ls-tree', '-r', '-z', commit], { gitDir, most })
  if (most !== undefined && r.over) return null
  const text = await must(r, `reading the tree of ${commit}`)
  const map = new Map()
  const odd = []
  for (const entry of text.split('\0')) {
    if (!entry) continue
    const tab = entry.indexOf('\t')
    const [mode, type, oid] = entry.slice(0, tab).split(' ')
    if (mode === '100644' && type === 'blob') map.set(entry.slice(tab + 1), oid)
    else odd.push({ path: entry.slice(tab + 1), mode, type })
  }
  ODD.set(map, odd)
  return map
}
/** The files (blobs) that stand in this git folder itself. It lists the folder's own store and asks no remote for anything. null where `most` is named and the list is longer. */
async function blobsHere(git, gitDir, most) {
  const have = new Set()
  const r = await git(['cat-file', '--batch-all-objects', '--batch-check'], { gitDir, most })
  if (most !== undefined && r.over) return null
  const text = await must(r, 'listing what the git folder holds')
  for (const line of text.split('\n')) {
    const [oid, type] = line.split(' ')
    if (type === 'blob') have.add(oid)
  }
  return have
}
/** A part that origin holds is taken out of the parts folder again: git wrote it as one file of its own there. */
function dropBlob(gitDir, oid) {
  const file = path.join(gitDir, 'objects', oid.slice(0, 2), oid.slice(2))
  try {
    fs.chmodSync(file, 0o666)
    fs.rmSync(file, { force: true })
  } catch {
    // not there, or held by another program: it costs room and nothing else
  }
}
async function writeBlob(git, gitDir, data) {
  const oid = (await must(git(['hash-object', '-w', '--no-filters', '--stdin'], { gitDir, input: data }), 'writing a file into git')).trim()
  if (oid !== blobId(data)) fail(CODE.CHANGED, 'git did not keep a small file byte for byte')
  return oid
}
async function makeTree(git, gitDir, entries, made) {
  const input = entries.map((e) => `${e.tree ? '040000 tree' : '100644 blob'} ${e.oid}\t${e.name}\0`).join('')
  // a folder that did not change since the last commit of this call is not built again
  if (!made.has(input)) made.set(input, (await must(git(['mktree', '--missing', '-z'], { gitDir, input }), 'building a tree')).trim())
  return made.get(input)
}
/** The tree of the branch for a map of path to git name. `made` holds the trees this call built already. */
async function rootTree(git, gitDir, files, made) {
  const dirs = new Map()
  const top = []
  const inParts = []
  for (const [p, oid] of files) {
    const seg = p.split('/')
    if (seg.length === 1) top.push({ name: p, oid })
    else if (seg.length === 2 && seg[0] === 'parts') inParts.push({ name: seg[1], oid })
    else if (seg.length === 3 && seg[0] === 'parts') dirs.set(seg[1], [...(dirs.get(seg[1]) ?? []), { name: seg[2], oid }])
    else fail(CODE.ERROR, `${p} is no path of this tool`)
  }
  for (const [dir, list] of dirs) inParts.push({ name: dir, oid: await makeTree(git, gitDir, list, made), tree: true })
  if (inParts.length) top.push({ name: 'parts', oid: await makeTree(git, gitDir, inParts, made), tree: true })
  return makeTree(git, gitDir, top, made)
}
async function commitTree(git, gitDir, tree, parent, message, who) {
  const env = { GIT_AUTHOR_NAME: who.name, GIT_AUTHOR_EMAIL: who.email, GIT_COMMITTER_NAME: who.name, GIT_COMMITTER_EMAIL: who.email }
  const text = who.trailer ? `${message}\n\n${who.trailer}\n` : `${message}\n`
  return (await must(git(['commit-tree', tree, ...(parent ? ['-p', parent] : [])], { gitDir, input: text, env }), 'making a commit')).trim()
}

/** "Name <mail>" as two fields. */
export function parseAuthor(text) {
  const m = /^\s*([^<>]+?)\s*<([^<>\s]+)>\s*$/.exec(String(text ?? ''))
  return m ? { name: m[1], email: m[2] } : null
}

// ---------------------------------------------------------------------------------------------------------------
// The sending end.

/** The record of the files' check in the render checkout: its shape is held, and what is wrong is said in one line. */
export function readCheck(film) {
  const file = path.join(film, 'out', 'work', 'handoff', 'check.json')
  const run = `Run in ${film}: node tools/handoff.mjs check`
  // WHERE THE RECORD AND THE FILMS REALLY LIE. A record names its films by path. Only what really lies in the render
  // checkout is read and sent: a path that leads out of it, by its name or by a link on the way, would send a file
  // of this machine that the render never made. The record itself is held to the same.
  const home = realOf(film)
  const inHome = (p) => {
    const rel = path.relative(home, p)
    return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
  }
  const outOfHome = (what, real) => fail(CODE.CHECK, `${what} does not lie in the render checkout ${home}: it leads to ${real}. Only what lies in the checkout itself is read; nothing is sent. ${run}`)
  if (fs.existsSync(file) && !inHome(realOf(file))) outOfHome(`the record of the files' check at ${file}`, realOf(file))
  let c
  try {
    c = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    fail(CODE.CHECK, e.code === 'ENOENT' ? `there is no record of the files' check at ${file}; nothing is sent. ${run}` : `the record of the files' check at ${file} cannot be read as JSON; nothing is sent. ${run}`)
  }
  const bad = (why) => fail(CODE.CHECK, `the record of the files' check at ${file} ${why}; nothing is sent. ${run}`)
  if (!c || typeof c !== 'object') bad('is no record')
  if (c.verdict !== 'PASS') bad(`has the verdict ${JSON.stringify(c.verdict)}, not PASS`)
  if (typeof c.pin !== 'string' || !hex(40).test(c.pin)) bad('names no pin of 40 hex')
  if (typeof c.engine !== 'string' || !c.engine) bad('names no engine mark')
  if (typeof c.planSha256 !== 'string' || !hex(64).test(c.planSha256)) bad('names no plan hash of 64 hex')
  if (!Array.isArray(c.files) || !c.files.length) bad('names no file')
  const names = new Set()
  for (const f of c.files) {
    if (!f || typeof f.name !== 'string' || !f.name || /[\\/]/.test(f.name)) bad('names a file without a plain name')
    if (names.has(f.name)) bad(`names "${f.name}" twice`)
    names.add(f.name)
    if (typeof f.path !== 'string' || !f.path) bad(`gives no path for "${f.name}"`)
    if (!isCount(f.bytes) || f.bytes < 1) bad(`gives no size above 0 for "${f.name}"`)
    if (typeof f.sha256 !== 'string' || !hex(64).test(f.sha256)) bad(`gives no SHA-256 of 64 hex for "${f.name}"`)
  }
  const files = c.files.map((f) => {
    // the place the bytes are read from is the real one that was looked at here, not the named one once more
    const real = realOf(path.resolve(film, f.path))
    if (!inHome(real)) outOfHome(`"${f.name}", which the record of the files' check at ${file} names at ${f.path},`, real)
    const there = look(real)
    if (there && !there.isFile()) bad(`names "${f.name}" at ${real}, which is no plain file`)
    return { name: f.name, path: real, bytes: f.bytes, sha256: f.sha256 }
  })
  return { file, pin: c.pin, engine: c.engine, planSha256: c.planSha256, files }
}

/**
 * The pin's own check, run in the render checkout by this node: its code and its last line. It is started and ended
 * as git is (see `run`): with the call's clock, and with everything it started.
 */
export async function pinCheck(film, pin, o = {}) {
  let out = ''
  const r = await run(process.execPath, [path.join('tools', 'handoff.mjs'), 'pin', '--expect', pin], { cwd: film, stallMs: (o.stall ?? STALL_SECONDS) * 1000, deadline: o.deadline, onData: (c) => (out = (out + c).slice(-20000)) })
  const last = (text) => text.split(/[\r\n]+/).map((l) => l.trim()).filter(Boolean).at(-1) ?? ''
  const line = r.stalled ? `it gave no sign and ${endedSo(r)}` : oneLine(redact(last(out) || last(r.stderr))).slice(0, 400)
  return { pass: r.code === 0 && /^PASS\b/.test(last(out)), code: r.code, line, timeUp: r.timeUp, endSeen: r.endSeen }
}

/** The commit of the checkout this tool lies in: the sending commit. null in a bare copy. */
async function ownCommit(git) {
  const here = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
  const r = await git(['-C', here, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])
  const top = await git(['-C', here, 'rev-parse', '--show-toplevel'])
  const oid = r.stdout.toString('utf8').trim()
  // only when this file lies in tools/lib of that very checkout, not in a folder that some other repository holds
  const real = (p) => {
    try {
      return fs.realpathSync(path.resolve(p))
    } catch {
      return path.resolve(p)
    }
  }
  const same = top.code === 0 && real(top.stdout.toString('utf8').trim()) === real(path.join(here, '..'))
  return r.code === 0 && same && hex(40).test(oid) ? oid : null
}

/**
 * THE MARK OF THE PARTS FOLDER: the file film-parts.json in it, laid there by this tool before anything else. Only
 * a folder that carries this mark and holds nothing but the tool's own is the tool's. Every other folder that is
 * named as --clone (a checkout, a bare git folder, a folder with files) is refused and not touched.
 *
 * WHAT STANDS IN A PARTS FOLDER. The mark; while a call works there, the mark of a send at work
 * (film-parts.at-work, see takeMark) and the tool's folder for the git folders of calls (SCRATCH_HOME, see
 * makeScratch): in it the git folder of that one call with the record beside it. NO GIT FOLDER LIVES THERE FROM
 * ONE CALL TO THE NEXT. Every call of send makes a git folder of its own, works in it alone and takes it away at
 * its end; a call that was ended hard leaves its folder, and the next call takes that away by its record and
 * never works in it. So nothing that git left half done in an ended call stands in a later call's way: not its
 * lock of a fetch (shallow.lock), not its lock of a setting (config.lock), not its lock of a name
 * (refs/....lock), not a pack or a file half written.
 * Before version 1.4.0 the parts folder held one git folder for all calls, .git, and a hard end in the middle of
 * a fetch or of a write there stopped every later call. Such a folder of a version before may still stand there:
 * it is not read, not written and not removed.
 */
export const PARTS_FOLDER_MARK = `${JSON.stringify({ format: FORMAT, partsFolder: true })}\n`
const PARTS_FOLDER_MARK_NAME = `${NAME}.json`

/** Where a path really lies: its links followed as far as it is there, the rest as it is named. */
function realOf(p) {
  let at = path.resolve(p)
  const rest = []
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(at), ...rest)
    } catch {
      const up = path.dirname(at)
      if (up === at) return path.resolve(p)
      rest.unshift(path.basename(at))
      at = up
    }
  }
}

/**
 * Whether a folder carries the mark of a parts folder, byte for byte, this moment: a plain file film-parts.json
 * in it that holds the mark and nothing else. A link at that name is no mark.
 * @param {string} folder
 */
function carriesMark(folder) {
  const file = path.join(folder, PARTS_FOLDER_MARK_NAME)
  const st = look(file)
  return !!st && st.isFile() && st.size <= 200n && fs.readFileSync(file, 'utf8') === PARTS_FOLDER_MARK
}

/** The name under which the mark of a parts folder is written before it gets its own (see writtenBeside): film-parts.json.<process>-<8 hex>.new */
const MARK_BESIDE = new RegExp(`^${PARTS_FOLDER_MARK_NAME.replace(/\./g, '\\.')}\\.([0-9]{1,15})-[0-9a-f]{8}\\.new$`)
/**
 * Whether a name in a parts folder is one that this tool uses there (see PARTS_FOLDER_MARK). In a folder that
 * carries the mark, a file under such a name does not make the folder another's. What such a file holds is not
 * judged by its name: it is judged where the tool needs the name, and before the tool takes a file away.
 */
const ownInPartsFolder = (name) => name === PARTS_FOLDER_MARK_NAME || MARK_BESIDE.test(name) || name === SCRATCH_HOME || name === AT_WORK_NAME || name.startsWith(`${AT_WORK_NAME}.`)
/**
 * THE WHOLE MARK OF A PARTS FOLDER UNDER ITS OTHER NAME, and nothing else: a plain file with one name, opened
 * without following a link, that holds the mark byte for byte. Answers which file that is, for the look right
 * before it is taken away, or null. A name and a length say nothing here: a file that holds anything else is
 * nobody's that this tool can tell.
 * @param {string} file @returns {import('node:fs').BigIntStats | null}
 */
function wholeMarkBeside(file) {
  const mark = Buffer.from(PARTS_FOLDER_MARK)
  if (!MARK_BESIDE.test(path.basename(file))) return null
  let fd
  try {
    const before = look(file)
    if (!before || !before.isFile() || before.size !== BigInt(mark.length)) return null
    // (one name; or two, where the other is the mark itself: the moment between the two steps that give the mark
    // its name, from version 1.4.4 on, and what a hard end leaves of that moment. See partsFolder)
    if (before.nlink !== 1n) {
      const named = before.nlink === 2n ? look(path.join(path.dirname(file), PARTS_FOLDER_MARK_NAME)) : null
      if (!named || !named.isFile() || named.ino !== before.ino || named.dev !== before.dev) return null
    }
    fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
    const st = fs.fstatSync(fd, { bigint: true })
    if (!st.isFile() || st.nlink !== before.nlink || st.size !== before.size || st.ino !== before.ino || st.dev !== before.dev) return null
    // (one byte more than the mark is asked for: a file that grew since the look is not the mark)
    const held = Buffer.alloc(mark.length + 1)
    let n = 0
    for (let got = -1; got !== 0 && n < held.length; n += got) got = fs.readSync(fd, held, n, held.length - n, n)
    return n === mark.length && held.subarray(0, n).equals(mark) ? st : null
  } catch {
    // it cannot be read, or it went this moment: it is not known to be the mark
    return null
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd)
      } catch {
        // nothing was written by this handle
      }
    }
  }
}
/**
 * The parts folder: made by this tool, with its mark, when it is not there; never a folder that another made.
 *
 * THE MARK IS WRITTEN THROUGH BEFORE ANYTHING ELSE IS MADE IN THE FOLDER (from version 1.4.1 on): written under
 * another name, written through to the disk, given its name, and the folder written through where the system
 * allows it (see writtenBeside, folderThrough). So the name film-parts.json holds the whole mark or is not
 * there: a power cut cannot leave it half written, which a later call would refuse as another's file.
 *
 * THE NAME IS GIVEN AS A SECOND NAME FOR THE WRITTEN MARK, WHICH THE SYSTEM GIVES ONLY WHERE NOTHING STANDS (a
 * hard link; from version 1.4.4 on). Then the first name is taken away. Before, the mark was renamed to its
 * name, and a renaming writes over what stands there: a file that came to that name after the folder was looked
 * at was lost. Now such a file stays as it is. If it is the whole mark (another call of the same moment wrote
 * the same bytes), the call goes on; if it is anything else, the folder is not taken and the call ends with code
 * 2. A disk that gives a file no second name (exFAT, FAT32) can hold no parts folder: code 42, and the line
 * says so.
 *
 * WHAT A HARD END LEAVES OF THAT MAKING, AND WHAT OF IT IS THIS TOOL'S (from version 1.4.2 on). Before the name
 * is given the mark lies under its other name; after that, until the other name is taken away, the one file
 * stands under both, and a later call takes the other name away. Only a file there that holds the whole mark,
 * byte for byte, is this tool's (see wholeMarkBeside). A folder that holds nothing but such files is this tool's own making, and the
 * call goes on in it. Such a file goes when the process that its name says is gone, read once more right before.
 * A file under such a name that holds anything else is nobody's that this tool can tell: nothing yet (the hard
 * end came before the first byte), half the mark, other bytes. It is never taken for a mark and never taken
 * away. A folder without the mark that holds it is not taken: the call ends with code 2, and its line names the
 * file and the way on. That is the price of taking nothing by its name: a hard end in the moment between the
 * making of that file and its bytes, which comes once for a parts folder, at its first call and before anything
 * is sent, needs a new folder. In a folder that carries the mark such a file stays where it is and stops nothing.
 * Version 1.4.1 took such a file for the tool's own by its name and its length alone, and removed it.
 * @param {string} clone @param {string} film @param {(pid: number) => boolean} [isAlive]
 */
function partsFolder(clone, film, isAlive = alive) {
  const inside = (parent, child) => {
    const r = path.relative(parent, child)
    return r === '' || (!r.startsWith('..') && !path.isAbsolute(r))
  }
  // by where the two really lie, not by how they are named: a link may point from one into the other
  const [realFilm, realClone] = [realOf(film), realOf(clone)]
  if (inside(realFilm, realClone) || inside(realClone, realFilm)) fail(CODE.USAGE, `--clone ${clone} lies in the render checkout or holds it; the parts folder is a folder of its own`)
  let there = null
  try {
    there = fs.statSync(clone)
  } catch (e) {
    if (e?.code !== 'ENOENT' && e?.code !== 'ENOTDIR') throw e
    if (look(clone)) fail(CODE.USAGE, `--clone ${clone} is a link that points nowhere; name a folder of its own for the parts`, undefined, WAY.NEW_CLONE)
  }
  if (there && !there.isDirectory()) fail(CODE.USAGE, `--clone ${clone} is no folder; name a folder of its own for the parts`, undefined, WAY.NEW_CLONE)
  const names = there ? fs.readdirSync(clone) : []
  const markFile = path.join(clone, PARTS_FOLDER_MARK_NAME)
  const isMarked = () => carriesMark(clone)
  /** What a hard end left between the two steps of the mark's making: the whole mark under its other name. */
  const begun = (n) => wholeMarkBeside(path.join(clone, n)) !== null
  let marked = isMarked()
  // (looked at twice: another call may give the mark its name between the two looks)
  if (names.length && !marked && !names.every(begun)) marked = isMarked()
  if (names.length && !marked && !names.every(begun)) {
    // a file that is named as the mark is while it is written, and is not the whole mark: the line says that it stays
    const odd = names.every((n) => MARK_BESIDE.test(n)) ? names.find((n) => !begun(n)) : undefined
    fail(
      CODE.USAGE,
      `--clone ${clone} is no parts folder that this tool made (its mark ${PARTS_FOLDER_MARK_NAME} is not there). It is not touched. Name a folder that is not there yet, or an empty one${odd ? `. What lies there (${odd}) is named as this tool names its mark while it writes it, and does not hold the whole mark: a hard end may have left it, a call may be writing it this moment, or it is another's. Nobody can tell that from here, so it stays as it is` : ''}`,
      undefined,
      WAY.NEW_CLONE,
    )
  }
  // (.git: the one git folder of a version before 1.4.0, which is left as it is; anything else at that name is another's)
  const gitSt = look(path.join(clone, '.git'))
  const others = names.filter((n) => !ownInPartsFolder(n) && n !== '.git')
  if (gitSt && !gitSt.isDirectory()) others.unshift('.git')
  if (others.length) fail(CODE.USAGE, `--clone ${clone} holds other things than the tool's own (${others[0]}); the parts folder is the tool's alone. It is not touched. Name a folder that is not there yet, or an empty one`, undefined, WAY.NEW_CLONE)
  // (the first folder that this call made on the way to the parts folder, where it made one)
  const made = fs.mkdirSync(clone, { recursive: true })
  /**
   * WHERE THE MARK CANNOT GET ITS NAME, NOTHING OF THIS CALL STAYS (from version 1.4.4 on): the folders that this
   * call made a moment ago go again, the deepest first, each by the step that takes away an empty folder and no
   * other. A folder that was there before, and one that holds anything by now, stays as it is.
   */
  const unmake = () => {
    if (!made) return
    const deep = path.resolve(clone)
    const r = path.relative(path.resolve(made), deep)
    const levels = r === '' || r.startsWith('..') || path.isAbsolute(r) ? 1 : r.split(path.sep).filter(Boolean).length + 1
    let dir = deep
    for (let i = 0; i < levels; i++) {
      // (Windows may still show, for a moment, a file that was taken away a moment ago: then the folder is not
      // empty yet. The step is tried again after short waits, three times; a folder that holds anything stays)
      let gone = false
      for (let t = 0; !gone && t <= 3; t++) {
        try {
          fs.rmdirSync(dir)
          gone = true
        } catch (e) {
          if (!(SHORT.has(e?.code) || e?.code === 'ENOTEMPTY') || t === 3) return
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, PATIENCE_MS[t])
        }
      }
      dir = path.dirname(dir)
    }
  }
  if (!marked) {
    const fresh = writtenBeside(markFile, PARTS_FOLDER_MARK)
    let given = false
    try {
      // THE NAME IS GIVEN BY A SECOND NAME FOR THE WRITTEN MARK (a hard link), which the system makes only where
      // nothing stands (from version 1.4.4 on). Before, the mark was renamed to its name, and a renaming writes
      // over what stands there: a file that came to that name after the folder was looked at would have been lost.
      patient(() => fs.linkSync(fresh, markFile))
      given = true
    } catch (e) {
      try {
        fs.unlinkSync(fresh)
      } catch {
        // it stays under its own name, with the whole mark: the next call knows it by what it holds
      }
      if (e?.code !== 'EEXIST') unmake()
      // (a full disk has the code of too little room, here as everywhere)
      if (e?.code === 'ENOSPC') throw e
      if (e?.code !== 'EEXIST') {
        const times = e?.tries ?? 1
        fail(CODE.DISK, `${markFile} could not be given its name: the system says ${e?.code} at ${e?.syscall ?? 'link'}, and said so ${times} ${times === 1 ? 'time' : 'times'}. The mark gets its name by a second name for its written file, never by writing over what stands there, and a disk that gives a file no second name (exFAT and FAT32 give none) can hold no parts folder. Nothing was sent, and nothing of this call stays there. The disk must be changed first, which no call does by itself: name a folder with --clone on a disk that gives second names, NTFS on Windows`, undefined, WAY.STOP)
      }
    }
    if (given) {
      try {
        patient(() => fs.unlinkSync(fresh))
      } catch {
        // the mark keeps its first name beside it for now, the same file: it is looked at once more below, and
        // where the system still holds it, the next call takes it away
        names.push(path.basename(fresh))
      }
      folderThrough(clone)
    } else if (!isMarked()) {
      // (another call of the same moment may have given the mark its name: both write the same bytes, and the call
      // goes on. Anything else that came to that name stays as it is, and the folder is not taken)
      fail(CODE.USAGE, `--clone ${clone} is no parts folder that this tool made: something came to the name of its mark (${PARTS_FOLDER_MARK_NAME}) while this call made it, and it is not the mark. It is not touched. Name a folder that is not there yet, or an empty one`, undefined, WAY.NEW_CLONE)
    }
  }
  // What hard ends left of that making goes when the process that its name says is gone: the whole mark under
  // its other name and nothing else, read once more here, and looked at again right before it is taken away.
  for (const n of names) {
    const pid = Number(MARK_BESIDE.exec(n)?.[1])
    const file = path.join(clone, n)
    const was = wholeMarkBeside(file)
    if (!was || (pid !== process.pid && isAlive(pid))) continue
    try {
      const now = look(file)
      // (with as many names as it had when it was read: one, or two where the other is the mark itself, which keeps the file)
      if (now && now.isFile() && now.nlink === was.nlink && now.size === was.size && now.ino === was.ino && now.dev === was.dev) fs.unlinkSync(file)
    } catch {
      // it stays, a few bytes, and stops nothing
    }
  }
}

const sameMap = (a, b) => a.size === b.size && [...a].every(([k, v]) => b.get(k) === v)

/**
 * SEND: the PC's word. Cuts the films of the pin's own check into parts and pushes them, and goes on where origin stands.
 * @param {any} o film, clone, repo, branch; partBytes, pushBytes, tries, wait, gap, minutes; author, trailer; pin, names; log, git, sleep, alive, began, tidyMs
 * @returns {Promise<any>} the last line, as an object
 */
export async function send(o) {
  const ctx = { minutes: o.minutes ?? MINUTES, at: 'before its first step', result: null, sent: () => 0, head: null, left: null, parts: null, log: o.log ?? (() => {}), giveBack: null, leave: null, stayed: [], unseen: false }
  try {
    let answer
    try {
      answer = await sending(o, ctx)
    } finally {
      // THE GIT FOLDER OF THIS CALL GOES WITH THE CALL, whatever its answer is, and before the mark of a send at
      // work is given back. What the system did not let go is named beside the answer (see tidy) and goes with a
      // later call, by its record (see makeScratch).
      try {
        const stayed = await ctx.leave?.()
        if (stayed) ctx.stayed.push(stayed)
      } catch {
        // tidying up never takes the place of a call's answer
      }
    }
    return noted(answer, ctx.stayed)
  } catch (e) {
    // a folder of the tool's own that stayed behind is named beside the answer or the refusal (see tidy)
    if (!(e instanceof TimeUp)) throw noted(asRefusal(e), ctx.stayed)
    // (what it says of the end is what was seen of it: see run)
    const over = `this call's ${ctx.minutes} minutes were over ${ctx.at}, and it ${ctx.unseen ? `was ended there; whether all that it had started is gone could not be seen within ${SEEN_MS / 1000} s` : 'was ended there with all it had started'}`
    if (ctx.result && ctx.sent() > 0) {
      const note = `${over}. What it sent before that stands on origin. Call the same line again: it goes on from what origin holds`
      ctx.log(`RUNNING: ${ctx.left} of ${ctx.parts} parts are still to send; ${note}`)
      return noted(ctx.result({ ok: true, state: 'RUNNING', head: ctx.head, whole: false, left: ctx.left, note }), ctx.stayed)
    }
    throw noted(new PartsError(CODE.TIME, `${over}. No push of this call reached its end. Call the same line again: it goes on from what origin holds. If it ends here again, give it more --minutes`, ctx.result ? ctx.result({ ok: false, state: 'TIME', head: ctx.head }) : {}), ctx.stayed)
  } finally {
    ctx.giveBack?.()
  }
}
/** The time of a call of send is over. Thrown and caught inside send; it is never seen outside. */
class TimeUp extends Error {}

async function sending(o, ctx) {
  // a value with a word of access ends the call before anything else, so that no later line can show it
  plainValues(o)
  const clock = o.now ?? Date.now
  const started = clock()
  const log = o.log ?? (() => {})
  const partBytes = o.partBytes ?? PART_BYTES
  const pushBytes = o.pushBytes ?? PUSH_BYTES
  const tries = o.tries ?? TRIES
  const wait = o.wait ?? WAIT_SECONDS
  const gap = o.gap ?? GAP_SECONDS
  const minutes = o.minutes ?? MINUTES
  if (typeof minutes !== 'number' || !(minutes >= 0 && minutes <= 10080)) fail(CODE.USAGE, `--minutes wants a number from 0 to 10080 (a week), not ${minutes}`)
  // THE END BY TIME. With minutes above 0 the call has an end that holds wherever it stands: no step is begun after
  // it, a program that runs at it is ended with everything it started, and a wait that would pass it is not begun.
  const deadline = minutes > 0 ? started + minutes * 60000 : undefined
  const realEnd = () => (deadline === undefined ? undefined : Date.now() + (deadline - clock()))
  const timeUp = (r) => {
    if (r?.endSeen === false) ctx.unseen = true
    throw new TimeUp()
  }
  /** Names the step that begins, and ends the call when its time is over. */
  const inTime = (step) => {
    if (step) ctx.at = step
    if (deadline !== undefined && clock() >= deadline) timeUp()
  }
  /** How long a folder of this call is taken away for, in ms: never longer than this call has (see inTime). */
  const tidyMs = () => Math.max(0, Math.min(o.tidyMs ?? REMOVE_MS, deadline === undefined ? Infinity : deadline - clock()))
  const rawGit = o.git ?? runGit
  /** The empty folder of this call that git is told to look for hooks in (see NO_HOOKS): from the moment the call has its folder. */
  let hooks
  const git = async (args, opt = {}) => {
    inTime()
    const r = await rawGit(args, { ...opt, ...(hooks ? { hooks } : {}), ...(deadline === undefined ? {} : { deadline: realEnd() }) })
    if (r.timeUp) timeUp(r)
    return r
  }
  const rawSleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
  const sleep = async (ms) => {
    if (deadline !== undefined && clock() + ms >= deadline) timeUp()
    await rawSleep(ms)
  }
  const pinNow = async (step) => {
    inTime(step)
    const r = await pinCheck(film, check.pin, { deadline: realEnd() })
    if (r.timeUp) timeUp(r)
    return r
  }
  checkSizes(partBytes, pushBytes)
  checkBranch(o.branch)
  if (!Number.isSafeInteger(tries) || tries < 1) fail(CODE.USAGE, `--tries wants a whole number above 0, not ${tries}`)
  if (!o.film) fail(CODE.USAGE, 'send wants --film <render checkout>')
  if (!o.clone) fail(CODE.USAGE, 'send wants --clone <parts folder>')
  const film = path.resolve(o.film)
  const clone = path.resolve(o.clone)
  const branch = o.branch
  if (!fs.existsSync(film)) fail(CODE.USAGE, `--film ${film} is not there`)
  if ((o.platform ?? process.platform) === 'win32') {
    if (film.length > WIN_START_MOST) fail(CODE.USAGE, `the render checkout ${film} lies ${film.length} characters deep. The pin check is a program that is started in it, and on Windows this tool starts none in a folder deeper than ${WIN_START_MOST} characters (measured: at 305 none can be started). Take the render into a shorter folder`)
    // (the same number that makeScratch looks at when the folder is made: said here, before anything is read)
    const deepest = path.join(clone, SCRATCH_HOME, `${HOST}-${process.pid}-00000000`, ...OF_A_SEND.inside).length
    if (deepest > WIN_GIT_MOST) fail(CODE.USAGE, `the parts folder ${clone} lies too deep for git on Windows: ${OF_A_SEND.deepest} in it would have ${deepest} characters, and this tool goes up to ${WIN_GIT_MOST} there (measured: git works at 203 and fails at 237). Name a shorter one with --clone`)
  }
  if (o.pin !== undefined && (typeof o.pin !== 'string' || !hex(40).test(o.pin))) fail(CODE.USAGE, '--pin wants the 40 hex of the render commit, in small letters')
  if (o.names !== undefined && (!Array.isArray(o.names) || !o.names.length || o.names.some((n) => typeof n !== 'string' || !n || /[\\/]/.test(n)) || new Set(o.names).size !== o.names.length))
    fail(CODE.USAGE, '--names wants the names of the films, each once and without a folder; more than one divided by /')

  // 1. the pin's own check must pass in the render checkout, and the films must be the files it proved
  const check = readCheck(film)
  // THE RECORD IS THE ONE THAT WAS ASKED FOR. The line can name the render (--pin) and the films (--names) it
  // wants. A record of another render or of other films is not sent, however whole it is in itself.
  const notAsked = (line) => fail(CODE.CHECK, `the record of the files' check at ${check.file} ${line}; nothing is sent. If the record is the wrong one, run in ${film}: node tools/handoff.mjs check; if the line is, set it right`)
  if (o.pin !== undefined && check.pin !== o.pin) notAsked(`names the pin ${check.pin}, and this line wants ${o.pin} (--pin)`)
  if (o.names !== undefined) {
    const quoted = (list) => list.map((n) => `"${n}"`).join(', ')
    const has = check.files.map((f) => f.name).sort()
    const wants = [...o.names].sort()
    if (has.length !== wants.length || has.some((n, i) => n !== wants[i])) notAsked(`names the films ${quoted(has)}, and this line wants ${quoted(wants)} (--names)`)
  }
  const pinLine = `node tools/handoff.mjs pin --expect ${check.pin}`
  const pin = await pinNow('while the pin was checked')
  if (!pin.pass) fail(CODE.PIN, `the pin check does not pass in ${film} (${pin.line || `it ended with code ${pin.code} and no line`}); nothing is sent. Run there: ${pinLine}`)
  const again = `Run in ${film}: node tools/handoff.mjs check`
  const files = []
  for (const f of check.files) {
    let size
    try {
      size = fs.statSync(f.path).size
    } catch {
      fail(CODE.SUMS, `${f.name} is not at ${f.path}, where the files' check found it; nothing is sent. ${again}`)
    }
    if (size !== f.bytes) fail(CODE.SUMS, `${f.name} has ${size} bytes, the files' check proved ${f.bytes}; nothing is sent. ${again}`)
    inTime(`while ${f.name} was read`)
    const scan = await scanFile(f.path, partBytes, inTime)
    if (scan.sha256 !== f.sha256) fail(CODE.SUMS, `${f.name} has the SHA-256 ${scan.sha256}, the files' check proved ${f.sha256}; nothing is sent. ${again}`)
    cutPlan(scan.bytes, partBytes)
    files.push({ name: f.name, path: f.path, ...scan })
  }
  const manifest = buildManifest({ files, partBytes, pin: check.pin, engine: check.engine, planSha256: check.planSha256, commit: o.commit === undefined ? await ownCommit(git) : o.commit })
  const mBytes = manifestBytes(manifest)
  const manifestSha256 = sha256(mBytes)
  const source = new Map()
  for (const f of manifest.files) {
    const from = files.find((x) => x.name === f.name)
    f.parts.forEach((p, k) => source.set(partPath(f, p), { file: from.path, start: k * partBytes, part: p, name: f.name }))
  }
  const order = [...source.keys()]
  const bytesOf = (list) => list.reduce((a, p) => a + source.get(p).part.bytes, 0)

  // 2. where origin stands, and the parts folder
  inTime('while the parts folder was made ready')
  let address = o.repo
  if (!address) {
    const r = await git(['-C', film, 'config', '--get', 'remote.origin.url'])
    address = r.stdout.toString('utf8').trim()
    if (r.code !== 0 || !address) fail(CODE.USAGE, 'send wants --repo <address>; the render checkout names no origin')
  }
  // before the parts folder is made, and before the address is handed to git or written anywhere
  if (fs.existsSync(address)) address = path.resolve(address)
  else allowedWay(plainAddress(address, o.repo ? '--repo' : `the origin of the render checkout ${film}`), o.repo ? '--repo' : `the origin of the render checkout ${film}`, o.ways)
  partsFolder(clone, film, o.alive)
  // one send in a parts folder at a time: from here to the end of the call the folder is this call's
  ctx.giveBack = takeMark(path.join(clone, AT_WORK_NAME), sendAtWork(clone), o.alive, o.began)
  // THE GIT FOLDER OF THIS CALL, made new under that mark (see PARTS_FOLDER_MARK). First what hard ends left
  // there is taken away, each folder by the record beside it (see sweepScratch): before any room is looked at,
  // and never a folder of a call that lives. Then this call's own is made, with its record written first. It
  // goes when the call ends (see send).
  const own = makeScratch(clone, false, o.alive, o.platform ?? process.platform, OF_A_SEND, o.began)
  ctx.leave = () => own.leave(tidyMs())
  if (own.removed) log(`${own.removed} git ${own.removed === 1 ? 'folder that an earlier call' : 'folders that earlier calls'} left in ${clone} ${own.removed === 1 ? 'was' : 'were'} taken away`)
  const gitDir = own.dir
  // from here on git is told where to look for hooks: in an empty folder of this call's own, by its whole path
  hooks = emptyHooks(gitDir, OF_A_SEND)
  await must(git(['init', '--quiet', '--template=', '--bare', gitDir]), 'git init of the git folder of this call')
  await signIn(git, address)
  await must(git(['config', 'remote.origin.url', address], { gitDir }), 'naming origin in the git folder of this call')
  // where git would really go, before origin is reached for the first time (see sameAddress)
  await sameAddress(git, gitDir, address, { push: true, ways: o.ways })
  const shown = redact(address)
  let who = parseAuthor(o.author)
  if (o.author && !who) fail(CODE.USAGE, '--author wants "Name <mail>"')
  if (!who) {
    const name = (await git(['config', '--get', 'user.name'], { gitDir })).stdout.toString('utf8').trim()
    const email = (await git(['config', '--get', 'user.email'], { gitDir })).stdout.toString('utf8').trim()
    who = name && email ? { name, email } : { name: NAME, email: `${NAME}@users.noreply.github.com` }
  }
  who = { ...who, trailer: o.trailer ? oneLine(o.trailer) : '' }

  const attrOid = await writeBlob(git, gitDir, Buffer.from(GITATTRIBUTES))
  const vercelOid = await writeBlob(git, gitDir, Buffer.from(VERCEL_JSON))
  const manifestOid = await writeBlob(git, gitDir, mBytes)
  const doneOid = await writeBlob(git, gitDir, doneBytes(manifest, manifestSha256))
  const base = new Map([
    ['.gitattributes', attrOid],
    ['vercel.json', vercelOid],
  ])
  const whole = new Map([...base, [MANIFEST_PATH, manifestOid], ...order.map((p) => [p, source.get(p).part.blob]), [DONE_PATH, doneOid]])

  const pushes = []
  const made = new Map()
  let sentParts = 0
  let sentBytes = 0
  let lastPushAt = 0
  let most = Infinity
  let rate = null
  let cut = 0
  const result = (more) => ({
    tool: NAME,
    version: VERSION,
    word: 'send',
    ...more,
    repo: shown,
    branch,
    manifestSha256,
    pin: check.pin,
    engine: check.engine,
    planSha256: check.planSha256,
    sendingCommit: manifest.tool.commit,
    partBytes,
    files: manifest.files.map((f) => ({ name: f.name, bytes: f.bytes, sha256: f.sha256, parts: f.parts.length })),
    parts: manifest.parts,
    bytes: manifest.bytes,
    sent: { pushes: pushes.length, parts: sentParts, bytes: sentBytes, cutParts: cut },
    pushes,
    seconds: Math.round((clock() - started) / 100) / 10,
    // the git folders that earlier calls had left in the parts folder and that this call took away at its start
    leftoversRemoved: own.removed,
  })
  ctx.result = result
  ctx.sent = () => pushes.length
  ctx.parts = manifest.parts

  const readOrigin = async () => {
    inTime('while origin was read')
    // asked again before every reading: DONE is said by what this reading finds, and a setting can change meanwhile
    await sameAddress(git, gitDir, address, { push: true, ways: o.ways })
    const r = await lsRemote(git, gitDir, branch)
    if (!r.ok) {
      if (r.r.missing) fail(CODE.GIT, 'git is not on the PATH; this tool needs git and nothing else')
      wayKept(r.r, shown)
      if (AUTH.test(r.r.stderr)) fail(CODE.ACCESS, `no access to ${shown}: ${said(r.r)}. Nothing was sent by this call. This tool never asks for a name or a password; give this machine its access to the repository and call the same line again.${leftOut()}`)
      fail(CODE.FETCH, `origin ${shown} did not answer: ${said(r.r)}. Call the same line again`)
    }
    return r.head
  }
  /**
   * WHOSE THE BRANCH IS. This tool writes only on a branch that it made itself, and it knows such a branch by what
   * it alone puts there: the two files of its base with its own bytes, a manifest of its format, the finished mark
   * as it writes it for that manifest, and parts that this manifest names, each with the git name it holds for it.
   * Anything else on the branch is another's. Then the call ends with code 24 and nothing on origin is rewritten or
   * removed: not a file under parts/, not a vercel.json, not what another repository hung in.
   */
  /** The refusal for a branch that this tool did not make. @returns {never} */
  const foreign = (what) => fail(CODE.FOREIGN, `the branch ${branch} of ${shown} ${what}. Nothing on it is changed. Name another branch for the parts, or take that away from the branch by hand`)
  /**
   * THE ROOM BEFORE ANYTHING OF ORIGIN IS FETCHED INTO THE PARTS FOLDER. What is read of a branch that stands on
   * origin (its head, and the manifest that stood there) has bounds of its own (TIP_MOST, SMALL_MOST, ASK_MOST) and
   * stands in ROOM_MARGIN: that much must be free before the first of it is fetched.
   */
  const roomToRead = (what) => {
    const more = result({ ok: false, state: 'FAILED', head: ctx.head })
    const free = roomOf(o.free ?? freeBytes, clone, `${what} (${ROOM_MARGIN} bytes)`, more)
    if (free < ROOM_MARGIN) fail(CODE.ROOM, `the parts folder ${clone} has ${free} bytes free; ${ROOM_MARGIN} must be free there before ${what} is fetched. Nothing was fetched and nothing was sent. Make room and call the same line again`, more)
  }
  const ownBranch = async (have) => {
    const odd = oddOf(have)
    if (odd.length) foreign(`holds ${odd[0].path}, which is no plain file (${odd[0].mode} ${odd[0].type})`)
    const outside = [...have.keys()].find((p) => p !== '.gitattributes' && p !== 'vercel.json' && !p.startsWith('parts/'))
    if (outside !== undefined) foreign(`holds other work than film parts (${outside}); this tool never writes on such a branch`)
    for (const [p, oid] of [['.gitattributes', attrOid], ['vercel.json', vercelOid]]) {
      if (!have.has(p)) foreign(`holds no ${p}: it is no branch that this tool made`)
      if (have.get(p) !== oid) foreign(`holds a ${p} that this tool did not write`)
    }
    const theirs = have.get(MANIFEST_PATH)
    if (!theirs) foreign(`holds no ${MANIFEST_PATH}: it is no branch that this tool made`)
    let there = manifest
    let thereBytes = mBytes
    if (theirs !== manifestOid) {
      // a sending that stood there before: its manifest is read, from this folder or, by its git name, from origin
      // into a small folder of its own inside the git folder of this call, which is taken away again
      const aside = path.join(gitDir, `${NAME}-read`)
      const asideIs = 'the folder through which the manifest that stood on the branch was read,'
      let from = gitDir
      try {
        if ((await git(['cat-file', '-e', theirs], { gitDir })).code !== 0) {
          // what an earlier look of this call left there must be gone first: nothing is read through a folder of
          // unknown state
          const stuck = await tidy(aside, asideIs, tidyMs())
          if (stuck) fail(CODE.DISK, `${stuck.line}. An earlier look of this call left it, and the manifest that stands on ${branch} must be read through a fresh one: nothing is sent. Call the same line again: it works in a git folder of its own`, result({ ok: false, state: 'FAILED', head: ctx.head }), WAY.AGAIN)
          roomToRead(`the manifest that stands on ${branch}`)
          await must(git(['init', '--quiet', '--template=', '--bare', aside]), 'git init for the manifest that stands on the branch')
          await must(git(['config', 'remote.origin.url', address], { gitDir: aside }), 'naming origin in the folder for that manifest')
          await sameAddress(git, aside, address, { ways: o.ways, more: result({ ok: false, state: 'FAILED', head: ctx.head }) })
          // with its bound: the folder is watched while git fetches, and the fetch is ended past it
          const watch = grownPast(aside, SMALL_MOST + FETCH_BESIDE)
          const r = await git(['fetch', '--quiet', '--no-tags', UPLOAD, 'origin', theirs], { gitDir: aside, stallMs: STALL_SECONDS * 1000, endIf: watch.soon })
          if (r.over || watch.now()) foreign(`holds a ${MANIFEST_PATH} that brings more than ${SMALL_MOST + FETCH_BESIDE} bytes, which is no manifest of this tool; ${pastBound(r.over, 'the fetch of it')}`)
          if (r.code !== 0) fail(AUTH.test(r.stderr) ? CODE.ACCESS : CODE.FETCH, `the manifest that stands on ${branch} could not be read from ${shown}: ${said(r)}. Call the same line again`)
          from = aside
        }
        // its size before a byte of it is read, and no more bytes than that
        const size = Number((await must(git(['cat-file', '-s', theirs], { gitDir: from, most: 64 }), 'reading the size of the manifest on the branch')).trim())
        if (!(size <= SMALL_MOST)) foreign(`holds a ${MANIFEST_PATH} of ${size} bytes, which is no manifest of this tool`)
        const r = await git(['cat-file', 'blob', theirs], { gitDir: from, most: SMALL_MOST })
        if (r.code !== 0) fail(CODE.GIT, `git could not hand out the manifest that stands on ${branch}: ${said(r)}`)
        thereBytes = r.stdout
      } finally {
        // it frees its room here already. (tidy never throws: what the reading gave, or why it failed, stays what
        // it is. Where the system does not let it go, it goes with the git folder of this call, in which it lies;
        // what stays of that is named beside the answer, see send)
        await tidy(aside, asideIs, tidyMs())
      }
      try {
        there = readManifest(thereBytes)
      } catch (e) {
        if (!(e instanceof PartsError)) throw e
        foreign(`holds a ${MANIFEST_PATH} that is no manifest of this tool`)
      }
    }
    const named = new Map()
    for (const f of there.files) for (const p of f.parts) named.set(partPath(f, p), p.blob)
    const doneThere = blobId(doneBytes(there, sha256(thereBytes)))
    for (const [p, oid] of have) {
      if (p === '.gitattributes' || p === 'vercel.json' || p === MANIFEST_PATH) continue
      if (p === DONE_PATH) {
        if (oid !== doneThere) foreign(`holds a ${DONE_PATH} that this tool did not write`)
      } else if (!named.has(p)) foreign(`holds ${p}, which this tool did not put there`)
      else if (named.get(p) !== oid) foreign(`holds ${p}, which is not the part its manifest names`)
    }
  }
  /** One push of one commit, tried again by itself. true when origin holds the commit. */
  const push = async (commit, parent, what, parts, bytes) => {
    // held before every push: the commit carries the vercel.json that switches deployments off
    if ((await treeOf(git, gitDir, commit)).get('vercel.json') !== vercelOid) fail(CODE.ERROR, 'a commit without the vercel.json that switches deployments off is never pushed')
    const number = pushes.length + 1
    for (let t = 1; t <= tries; t++) {
      inTime(`before push ${number}`)
      const since = Date.now() - lastPushAt
      if (since < gap * 1000) await sleep(gap * 1000 - since)
      // asked again before every push: a setting can change while a sending is under way
      await sameAddress(git, gitDir, address, { push: true, ways: o.ways, more: result({ ok: false, state: 'FAILED', head: ctx.head }) })
      lastPushAt = Date.now()
      const t0 = Date.now()
      const args = [...(t > 1 ? ['-c', 'http.version=HTTP/1.1'] : []), 'push', '--no-thin', '--porcelain', '--progress', RECEIVE, 'origin', `${commit}:refs/heads/${branch}`]
      ctx.at = `during push ${number} (${what})`
      const r = await git(args, { gitDir, stallMs: (o.stall ?? STALL_SECONDS) * 1000 })
      ctx.at = `after push ${number}`
      const seconds = Math.round((Date.now() - t0) / 100) / 10
      let ok = r.code === 0
      if (!ok) {
        if (r.missing) fail(CODE.GIT, 'git is not on the PATH; this tool needs git and nothing else')
        wayKept(r, shown)
        if (AUTH.test(r.stderr)) fail(CODE.ACCESS, `no access to push to ${shown}: ${said(r)}. This tool never asks for a name or a password; give this machine its access to the repository and call the same line again.${leftOut()}`)
        // A rule of origin: a hook, a protected branch, a size limit. git names it on its output when it is asked
        // for lines a program can read (--porcelain), and the rule's own words come as lines of the far end. A rule
        // does not change by asking again: one push, no second try.
        if (RULES.test(`${r.stderr}\n${r.stdout.toString('utf8')}`)) fail(CODE.REFUSED, `origin refused push ${number} by a rule of its own ${ruleSaid(r)}. A rule is not tried again: it must change on origin, or the push must fit it. Nothing of this push is on origin`, result({ ok: false, state: 'FAILED', head: parent }))
        // the answer may have been lost on the way although origin took the push. A push can take minutes: git is
        // asked again where it goes before origin is looked at
        await sameAddress(git, gitDir, address, { push: true, ways: o.ways, more: result({ ok: false, state: 'FAILED', head: ctx.head }) })
        const now = await lsRemote(git, gitDir, branch)
        if (now.ok && now.head === commit) ok = true
        else if ((now.ok && now.head !== parent) || MOVED.test(r.stderr + r.stdout.toString('utf8'))) return 'moved'
      }
      if (ok) {
        // counted at once: what origin holds is held, whatever ends this call after it
        pushes.push({ push: number, what, parts, bytes, seconds, tries: t })
        ctx.head = commit
        if (ctx.left !== null) ctx.left -= parts
        await must(git(['update-ref', `refs/heads/${branch}`, commit], { gitDir }), 'noting the head in the git folder of this call')
        log(`push ${number}: ${what}, ${parts} ${parts === 1 ? 'part' : 'parts'}, ${bytes} bytes, ${seconds} s${t > 1 ? `, at try ${t}` : ''}`)
        return 'done'
      }
      const pause = wait * 3 ** (t - 1)
      log(`push ${number}: try ${t} of ${tries} failed (${said(r)})${t < tries ? `; the next try in ${pause} s` : ''}`)
      ctx.at = `in the wait before try ${t + 1} of push ${number}`
      if (t < tries) await sleep(pause * 1000)
    }
    return 'failed'
  }

  for (let round = 1; round <= 4; round++) {
    let head = await readOrigin()
    ctx.head = head
    let have = new Map()
    if (head) {
      const known = await git(['cat-file', '-e', `${head}^{commit}`], { gitDir })
      if (known.code !== 0) {
        // the commit origin stands at is not in this folder (a new folder, or another sender): its tree alone is
        // fetched, and only from an origin that says it hands out a branch without its files (see askFilter)
        shallowLockStands(gitDir)
        roomToRead(`the head of ${branch}`)
        const asked = await askFilter(git, address, branch, gitDir, STALL_SECONDS * 1000, gitDir)
        if (asked.code !== 0) fail(AUTH.test(asked.stderr) ? CODE.ACCESS : CODE.FETCH, `${shown} could not be asked what it can do: ${said(asked)}. Call the same line again`)
        if (asked.takes !== true) noFilter(shown, branch, asked.takes === false ? 'no' : 'unseen')
        // with its bound: the folder is watched while git fetches, and the fetch is ended past it
        const packs = new Set(packsOf(gitDir))
        const watch = grownPast(gitDir, TIP_MOST)
        const r = await git(['fetch', '--quiet', '--depth', '1', '--filter=blob:none', '--no-tags', UPLOAD, 'origin', `+refs/heads/${branch}:refs/film-parts/origin`], { gitDir, stallMs: STALL_SECONDS * 1000, endAt: NO_FILTER_SAID, endIf: watch.soon })
        if (r.atWord || NO_FILTER_SAID.test(r.stderr)) {
          dropHalfPacks(gitDir)
          noFilter(shown, branch, 'ended')
        }
        if (r.over || watch.now()) {
          // nothing of it stays in the parts folder: not the name it was fetched to, not what it brought
          await git(['update-ref', '-d', 'refs/film-parts/origin'], { gitDir })
          dropNewPacks(gitDir, packs)
          foreign(`has a head (its last commit and its lists of names) that brings more than ${TIP_MOST} bytes, which no branch of this tool has; ${pastBound(r.over, 'the fetch of it')}`)
        }
        if (r.code !== 0) fail(AUTH.test(r.stderr) ? CODE.ACCESS : CODE.FETCH, `the head of ${branch} could not be read from ${shown}: ${said(r)}. Call the same line again`)
        if ((await git(['cat-file', '-e', `${head}^{commit}`], { gitDir })).code !== 0) continue
      }
      have = await treeOf(git, gitDir, head, TIP_MOST)
      if (!have) foreign(`has lists of names that are longer than ${TIP_MOST} bytes, which no branch of this tool has`)
      await ownBranch(have)
    }
    if (sameMap(have, whole)) {
      for (const p of order) dropBlob(gitDir, whole.get(p))
      // DONE is said with the pin alone: it is asked again here, where the call has read what origin holds
      const after = await pinNow('while the pin was checked again')
      if (!after.pass) fail(CODE.PIN, `the sending stands whole on origin, but the pin check does not pass in ${film} any more (${after.line || `it ended with code ${after.code} and no line`}); no DONE is said for it. Run there: ${pinLine}`, result({ ok: false, state: 'FAILED', head, whole: true, pinAfter: after.line, pinAfterPass: false }))
      return result({ ok: true, state: 'DONE', head, whole: true, pinAfter: after.line, pinAfterPass: true })
    }
    // what origin holds of this very sending
    const kept = new Map([...base, [MANIFEST_PATH, manifestOid]])
    for (const p of order) if (have.get(p) === whole.get(p)) kept.set(p, whole.get(p))
    const missing = order.filter((p) => !kept.has(p))
    ctx.left = missing.length
    // a part that origin holds needs no room here any more (a call that broke may have left some)
    const needed = new Set(missing.map((p) => whole.get(p)))
    for (const p of order) if (kept.has(p) && !needed.has(whole.get(p))) dropBlob(gitDir, whole.get(p))
    // 3. the room, before anything is cut or pushed: the parts of one push at a time stand in the parts folder
    const roomFor = async (list, when) => {
      const here = await blobsHere(git, gitDir)
      const toCut = list.filter((p) => !here.has(whole.get(p)))
      const need = bytesOf(toCut) + ROOM_MARGIN
      const free = toCut.length ? roomOf(o.free ?? freeBytes, clone, `${when} (${need} bytes)`, result({ ok: false, state: 'FAILED', head })) : Infinity
      if (toCut.length && free < need) fail(CODE.ROOM, `the parts folder ${clone} has ${free} bytes free; ${when} needs ${need} (the parts of one push, ${bytesOf(toCut)} bytes, and ${ROOM_MARGIN} beside). Make room and call the same line again: it goes on from what origin holds`, result({ ok: false, state: 'FAILED', head }))
      return toCut
    }
    if (missing.length) {
      const largest = pushPlan(missing.map((p) => ({ p, bytes: source.get(p).part.bytes })), pushBytes, most).reduce((a, g) => (bytesOf(g.map((x) => x.p)) > bytesOf(a) ? g.map((x) => x.p) : a), [])
      await roomFor(largest, 'the largest push to come')
    }
    let moved = false
    if (!sameMap(have, kept)) {
      let parent = head
      if (!head) parent = await commitTree(git, gitDir, await rootTree(git, gitDir, base, made), null, `${NAME}: the branch base, deployments off and no byte changed by git`, who)
      const replaced = head && have.has(MANIFEST_PATH) && have.get(MANIFEST_PATH) !== manifestOid
      const message = head ? (replaced ? `${NAME}: a new sending, manifest ${manifestSha256.slice(0, 16)}, in place of the one before` : `${NAME}: the branch set right for manifest ${manifestSha256.slice(0, 16)}`) : `${NAME}: manifest ${manifestSha256.slice(0, 16)}, ${manifest.files.length} files in ${manifest.parts} parts`
      const commit = await commitTree(git, gitDir, await rootTree(git, gitDir, kept, made), parent, message, who)
      const r = await push(commit, head, head ? 'the manifest in place of what stood there' : 'the branch base and the manifest', 0, 0)
      if (r === 'moved') continue
      if (r === 'failed') fail(CODE.PUSH, `push ${pushes.length + 1} to ${shown} kept failing after ${tries} tries; nothing is lost. Call the same line again: it goes on from what origin holds`, result({ ok: false, state: 'FAILED', head }))
      head = commit
    }
    // 4. the pushes: as many parts as fit, half as many when a push keeps failing, down to one. The parts of a push
    //    are cut into git's own store in the parts folder (no part file is ever written beside it) and taken out of
    //    it again when origin holds them.
    const cutParts = async (group) => {
      for (const p of await roomFor(group, 'cutting the next push')) {
        const s = source.get(p)
        inTime(`while part ${s.part.n} of ${s.name} was cut`)
        const sum = createHash('sha256')
        let n = 0
        const bytes = (async function* () {
          for await (const chunk of fs.createReadStream(s.file, { start: s.start, end: s.start + s.part.bytes - 1, highWaterMark: MIB })) {
            sum.update(chunk)
            n += chunk.length
            yield chunk
          }
        })()
        const oid = (await must(git(['hash-object', '-w', '--no-filters', '--stdin'], { gitDir, input: bytes }), `cutting ${p}`)).trim()
        if (n !== s.part.bytes || sum.digest('hex') !== s.part.sha256) fail(CODE.CHANGED, `${s.name} changed while it was cut (part ${s.part.n}); nothing of it is pushed. ${again}`)
        if (oid !== s.part.blob) fail(CODE.CHANGED, `git did not keep part ${s.part.n} of ${s.name} byte for byte (it names it ${oid}, the bytes read give ${s.part.blob}); nothing of it is pushed`)
        cut++
      }
    }
    const now = new Map(kept)
    let left = missing
    while (left.length) {
      let group = pushPlan(left.map((p) => ({ p, bytes: source.get(p).part.bytes })), pushBytes, most)[0].map((x) => x.p)
      if (minutes > 0) {
        // a call ends by itself before its minutes are over, so that no push is cut off by the caller's clock:
        // the first push of a call is one part, and from its seconds follows how many parts the time left can hold
        const leftMs = deadline - clock()
        if (rate === null) group = group.slice(0, 1)
        else {
          const fit = Math.floor((rate * leftMs * 0.8) / 1000 / partBytes)
          if (fit < 1) {
            log(`RUNNING: ${left.length} of ${manifest.parts} parts are still to send and this call's ${minutes} minutes are nearly over. Call the same line again: it goes on from what origin holds`)
            return result({ ok: true, state: 'RUNNING', head, whole: false, left: left.length, note: 'call the same line again: it goes on from what origin holds' })
          }
          group = group.slice(0, fit)
        }
      }
      let outcome = 'failed'
      let commit = null
      let bytes = 0
      for (;;) {
        await cutParts(group)
        const next = new Map(now)
        for (const p of group) next.set(p, whole.get(p))
        bytes = bytesOf(group)
        const first = source.get(group[0])
        const last = source.get(group.at(-1))
        const what = group.length === 1 ? `part ${first.part.n} of ${first.name}` : `${group.length} parts, part ${first.part.n} of ${first.name} to part ${last.part.n} of ${last.name}`
        commit = await commitTree(git, gitDir, await rootTree(git, gitDir, next, made), head, `${NAME}: ${what}`, who)
        const t0 = Date.now()
        outcome = await push(commit, head, group.length === 1 ? group[0].slice(6) : `${group[0].slice(6)} to ${group.at(-1).slice(6)}`, group.length, bytes)
        if (outcome === 'done') rate = bytes / Math.max(0.5, (Date.now() - t0) / 1000)
        if (outcome !== 'failed' || group.length === 1) break
        group = group.slice(0, Math.ceil(group.length / 2))
        most = group.length
        log(`the push kept failing: it is tried with half as many parts, ${group.length}`)
      }
      if (outcome === 'moved') {
        moved = true
        break
      }
      if (outcome === 'failed') fail(CODE.PUSH, `push ${pushes.length + 1} to ${shown} kept failing after ${tries} tries, down to one part; nothing is lost. Call the same line again: it goes on from what origin holds`, result({ ok: false, state: 'FAILED', head }))
      for (const p of group) now.set(p, whole.get(p))
      head = commit
      sentParts += group.length
      sentBytes += bytes
      left = left.slice(group.length)
      const still = new Set(left.map((p) => whole.get(p)))
      for (const p of group) if (!still.has(whole.get(p))) dropBlob(gitDir, whole.get(p))
    }
    if (moved) continue
    // 5. the finished mark, last, and only with the pin: when every part is on origin the pin is asked again, and the
    //    mark is written only if it passes. A sending without the mark is taken by no receiving end.
    const after = await pinNow('while the pin was checked again')
    if (!after.pass) fail(CODE.PIN, `every part is on origin, but the pin check does not pass in ${film} any more (${after.line || `it ended with code ${after.code} and no line`}); the finished mark is not written, and without it the receiving end takes nothing. Set the checkout right (run there: ${pinLine}) and call the same line again: it writes the mark alone`, result({ ok: false, state: 'FAILED', head, whole: false, pinAfter: after.line, pinAfterPass: false }))
    const commit = await commitTree(git, gitDir, await rootTree(git, gitDir, whole, made), head, `${NAME}: the sending is whole, manifest ${manifestSha256.slice(0, 16)}`, who)
    const r = await push(commit, head, 'the finished mark', 0, 0)
    if (r === 'moved') continue
    if (r === 'failed') fail(CODE.PUSH, `the push of the finished mark to ${shown} kept failing after ${tries} tries; every part is on origin. Call the same line again`, result({ ok: false, state: 'FAILED', head }))
    return result({ ok: true, state: 'DONE', head: commit, whole: true, pinAfter: after.line, pinAfterPass: true })
  }
  fail(CODE.MOVED, `the branch ${branch} of ${shown} moved under this call four times; is another sender at work? Call the same line again when it is alone`)
}

// ---------------------------------------------------------------------------------------------------------------
// The receiving end.

/** This machine's name in small letters and digits: it tells a scratch folder or a mark of this machine from another's. */
export const HOST = (() => {
  let name = ''
  try {
    name = os.hostname()
  } catch {
    name = ''
  }
  return name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 64) || 'host'
})()
/** Whether a process of this machine is there. One that may not be asked (EPERM: another user's) is there. */
export function alive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return e?.code === 'EPERM'
  }
}
/** How long one reading of the hour at which a process began may take, in ms (Windows starts a program for it). */
const HOUR_MS = 20_000
const POWERSHELL = path.join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
/**
 * THE HOUR AT WHICH A PROCESS OF THIS MACHINE BEGAN, AS THE SYSTEM ITSELF GIVES IT. The system gives the number of
 * a process that has ended to a new one, after a restart or in time. Number and hour together name one process
 * and no other. This one function reads the hour on the three systems. It answers one word without a blank, or
 * null where the hour cannot be read (the process is gone or may not be asked, the reading failed or took more
 * than HOUR_MS, or the system has no such reading):
 * - Linux: the 22nd field of /proc/<number>/stat, the ticks since the machine started at which the process
 *   began, and beside it the first 16 hex of the machine's boot id, since the ticks begin anew with every start.
 *   MEASURED here: 10 readings of one process gave 10 times the same value, in under 1 ms each.
 * - Windows: the system's own PowerShell, started by its whole path, is asked for
 *   (Get-Process -Id <number>).StartTime.ToFileTimeUtc(): the units of 100 ns since 1601 at which it began.
 *   MEASURED on the hosted machine (Windows 10.0.26100, run 47103105980, under both entry points of git): 10
 *   readings of one living process gave 10 times the same value, for the reader itself and for a child; one
 *   reading took 230 to 253 ms, the first of a job 1,971 and 2,375 ms; two processes begun one after the other
 *   gave two values; a process that is gone gave nothing; the clock set 45 s forward and back did not move it.
 *   Not measured: a user without raised rights who asks for the process of another user.
 * - macOS: /bin/ps -o lstart= -p <number>, with the clock of UTC and the words of C: whole seconds. READ in the
 *   page of ps, not measured.
 * The value is compared as it stands and never reckoned with: nothing is guessed from the age of a mark.
 * @param {number} pid @param {string} [platform] @returns {string | null}
 */
export function beganOf(pid, platform = process.platform) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return null
  try {
    if (platform === 'linux') {
      const stat = fs.readFileSync(`/proc/${pid}/stat`, 'latin1')
      // the name of the program stands in brackets and may hold anything: the fields are counted behind its last bracket
      const ticks = stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19] ?? ''
      const boot = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'latin1').replace(/[^0-9a-f]/g, '').slice(0, 16)
      return /^[0-9]{1,20}$/.test(ticks) && boot.length === 16 ? `l${ticks}.${boot}` : null
    }
    if (platform === 'win32') {
      const r = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-NoLogo', '-Command', `[Console]::Out.Write((Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToFileTimeUtc())`], { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', windowsHide: true, timeout: HOUR_MS })
      const out = String(r.stdout ?? '').trim()
      return r.status === 0 && /^[0-9]{17,19}$/.test(out) ? `w${out}` : null
    }
    if (platform === 'darwin') {
      const r = spawnSync('/bin/ps', ['-o', 'lstart=', '-p', String(pid)], { stdio: ['ignore', 'pipe', 'ignore'], encoding: 'utf8', timeout: HOUR_MS, env: { ...process.env, TZ: 'UTC', LC_ALL: 'C' } })
      const out = String(r.stdout ?? '').trim().split(/\s+/).join('_')
      return r.status === 0 && /^[A-Za-z0-9_:]{10,40}$/.test(out) ? `p${out}` : null
    }
  } catch {
    // it cannot be read
  }
  return null
}
/** The hour at which this process began (see beganOf), read once: null where it cannot be read. */
let OWN_BEGAN
const ownBegan = (hourOf) => {
  if (hourOf !== beganOf) return hourOf(process.pid) ?? null
  if (OWN_BEGAN === undefined) OWN_BEGAN = beganOf(process.pid)
  return OWN_BEGAN
}
/**
 * WHETHER THE PROCESS THAT A MARK NAMES IS STILL THE ONE THAT WROTE IT, by its number and the hour at which it
 * began. 'gone': the number is not alive, or it is alive and began at another hour than the mark says (the
 * system gave the number to another program). 'that': number and hour are those of the mark. 'unsure': the
 * number is alive and the hours cannot be compared, because the mark names none (a version before 1.4.1 wrote it,
 * or a call that could not read its own) or because the hour of that process cannot be read now. What is not
 * certain stays closed: nothing is taken over and nothing is taken away where the answer is 'unsure'.
 * @param {number} pid @param {string | null | undefined} began the hour that the mark names
 * @param {(pid: number) => boolean} isAlive @param {(pid: number) => string | null} hourOf
 * @returns {'gone' | 'that' | 'unsure'}
 */
function stillThat(pid, began, isAlive, hourOf) {
  if (!isAlive(pid)) return 'gone'
  if (!began) return 'unsure'
  const now = hourOf(pid)
  // (it may have ended between the two looks)
  if (typeof now !== 'string' || !now) return isAlive(pid) ? 'unsure' : 'gone'
  return now === began ? 'that' : 'gone'
}
/** The folder of the tool's own in a scratch place: every call's folder and its record stand in it, and nothing else of the tool. */
export const SCRATCH_HOME = `${NAME}-scratch${typeof process.getuid === 'function' ? `-${process.getuid()}` : ''}`
/** The record that says whose a scratch folder is: <machine>-<process>-<8 hex>.owner beside the folder of that name. */
const OWNER_NAME = /^(([a-z0-9]+)-([0-9]{1,15})-[0-9a-f]{8})\.owner$/
/** The mark of the one call that takes away what hard ends left in a scratch place (see takeMark). */
const SWEEP_MARK = 'sweep.lock'
/** The scratch folders that calls of this process use now: a record with this process's number is nobody's only beside them. */
const LIVE_SCRATCH = new Set()
/** The words of a scratch place (sums, join), and of a parts folder in which a send makes the git folder of one call (see makeScratch). */
const OF_A_SCRATCH = { place: 'the scratch place', other: '--scratch', done: 'fetched', folder: 'the scratch folder', inside: ['part-000000'], deepest: "a part's folder", wayOn: 'name another place with --scratch (nothing was fetched)' }
const OF_A_SEND = {
  place: 'the parts folder',
  other: '--clone',
  done: 'sent',
  folder: 'the git folder of this call',
  inside: [`${NAME}-read`],
  deepest: 'the deepest git folder of a call',
  // (the tool's folder for the git folders of calls lies inside the parts folder: see takeMark, `w.proven`)
  inPartsFolder: true,
  wayOn: 'name a new folder with --clone (the sending goes on there from what the branch holds, and no part is sent twice)',
}
/**
 * Whether a file is this tool's record of the scratch folder `id` of the process `pid` of this machine, and nothing
 * else. Answers false, or the hour at which that process began as the record names it (null: it names none).
 * @returns {false | { began: string | null }}
 */
function ownerSays(file, id, pid) {
  const st = look(file)
  if (!st || !st.isFile() || st.nlink !== 1n || st.size > 1024n) return false
  let text
  try {
    const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
    try {
      text = fs.readFileSync(fd, 'utf8')
    } finally {
      fs.closeSync(fd)
    }
    const r = JSON.parse(text)
    if (!(r !== null && typeof r === 'object' && r.tool === NAME && r.scratch === id && r.machine === HOST && r.process === pid && typeof r.since === 'string')) return false
    return { began: typeof r.began === 'string' && /^\S{1,64}$/.test(r.began) ? r.began : null }
  } catch {
    return false
  }
}
/**
 * WHAT HARD ENDS LEFT IN A SCRATCH PLACE IS TAKEN AWAY BY ITS RECORD, BY ONE CALL AT A TIME. A folder goes only when
 * the record beside it is this tool's (a small plain file with one name, whose content names that very folder,
 * this machine and a process), the process it names is gone (by its number, and from version 1.4.1 on by the
 * hour at which it began: see stillThat), and a real folder stands at the folder's name. The
 * folder goes first and its record after it, so that a removal that was broken off is begun again by the next
 * call. Everything else stays untouched: a folder without a record, a record that says anything else, a record
 * or a folder of another shape, of a living process, of another machine. One call at a time does this: it holds
 * the mark sweep.lock in the tool's folder (see takeMark, which also takes over that mark after a hard end); a
 * call that finds the mark held takes nothing away and goes on with its own work.
 *
 * ONE CASE ENDS THE CALL (from version 1.4.3 on): an empty file at the name of that mark, or of the right to it,
 * that is no mark in the making any more, in a place that is not proven this tool's (the scratch place of join
 * and sums). Nobody can tell whose it is: it stays as it is, nothing more is taken away in that place for as long
 * as it lies there, and the call says so with code 42 and the way on, another place. Inside a parts folder that
 * carries the mark such a file is taken over (see takeMark), and the same line goes on. A SECOND CASE from
 * version 1.4.4 on: the mark of a call that was ended hard (this tool's whole line, of a process that is gone)
 * in that same place. It stays too, and the call ends with code 39 and the same way on.
 * @param {string} home @param {(pid: number) => boolean} isAlive @param {(pid: number) => string | null} [hourOf]
 * @param {any} [w] the words of the place (see OF_A_SCRATCH) @param {string | null} [proven] the parts folder around it, if there is one
 * @returns {number} the folders that were taken away
 */
function sweepScratch(home, isAlive, hourOf = beganOf, w = OF_A_SCRATCH, proven = null) {
  let back
  try {
    back = takeMark(
      path.join(home, SWEEP_MARK),
      { one: 'call', many: 'calls', never: 'two calls never take away the same folder', taking: `what hard ends left in ${home}`, at: `in ${home}`, other: w.other, foreign: CODE.DISK, left: CODE.BUSY, proven, wayOn: w.wayOn },
      isAlive,
      hourOf,
    )
  } catch (e) {
    // an empty file of which nobody can tell whose it is: the call ends there, and its line says the way on
    if (NOBODYS.has(e)) throw e
    // another call does it this moment, or the mark cannot be had: nothing is taken away, and nothing is lost by that
    return 0
  }
  let removed = 0
  try {
    for (const name of fs.readdirSync(home)) {
      const m = OWNER_NAME.exec(name)
      if (!m || m[2] !== HOST) continue
      const id = m[1]
      const pid = Number(m[3])
      const dir = path.join(home, id)
      if (pid === process.pid) {
        if (LIVE_SCRATCH.has(dir)) continue
      } else if (isAlive(pid)) {
        // A NUMBER THAT LIVES. The folder goes only when its record names the hour at which its call began and
        // the process of that number began at another: then the system gave the number to another program, and
        // the call is gone (see stillThat). Where that cannot be told, the folder stays.
        const record = ownerSays(path.join(home, name), id, pid)
        if (!record || stillThat(pid, record.began, isAlive, hourOf) !== 'gone') continue
      }
      try {
        if (!ownerSays(path.join(home, name), id, pid)) continue
        const st = look(dir)
        if (st && !st.isDirectory()) continue
        if (st) {
          removeOnce(dir)
          removed++
        }
        fs.unlinkSync(path.join(home, name))
      } catch {
        // it stays where it is, with its record: that costs room and nothing else, and the next call looks again
      }
    }
  } catch {
    // the folder cannot be read: nothing is taken away
  } finally {
    back()
  }
  return removed
}
/**
 * THE SCRATCH FOLDER OF ONE CALL. It stands in a folder of the tool's own in the place that is named or the
 * machine's own: <place>/film-parts-scratch (with the user's number where the system has one, since the machine's
 * own place is shared there). That folder must be a real folder of this user in which no other user may write;
 * anything else at its name ends the call with code 42 and is not touched. In it the call first writes its
 * record, <machine>-<process>-<8 hex>.owner (one line: the tool, that folder's name, the machine, the process,
 * the time, and the hour at which the process began where it can be read; written through to the disk), and
 * then makes the folder of the same name. A call that is ended hard
 * cannot remove its folder, and one part may lie in it: the next call takes it away by its record (sweepScratch).
 * A folder that was kept with --keep-scratch (kept-<8 hex>) has no record and is never taken away. When the call
 * ends, its folder goes, then its record, then the tool's folder if nothing is left in it. A folder that the
 * system does not let go keeps its record and goes with a later call.
 * By its name alone nothing is taken away any more: what calls of a version before left directly in the place
 * (film-parts-<machine>-<process>-xxxxxx) stays there until a hand removes it.
 * A limit: two machines of one name that share a scratch place cannot see each other's processes. Then a living
 * call can lose its folder; it ends with a line and a code, and the same line goes on behind the last proven part.
 * @returns {{ dir: string, removed: number, leave: (ms?: number) => Promise<{ dir: string, line: string } | null> }}
 */
function makeScratch(named, keep, isAlive = alive, platform = process.platform, w = OF_A_SCRATCH, hourOf = beganOf) {
  const parent = named ? path.resolve(named) : os.tmpdir()
  const home = path.join(parent, SCRATCH_HOME)
  const fresh = () => (keep ? `kept-${randomBytes(4).toString('hex')}` : `${HOST}-${process.pid}-${randomBytes(4).toString('hex')}`)
  // on Windows git works only so deep (see WIN_GIT_MOST): said here, before the place is made or git is called
  if (platform === 'win32') {
    const n = path.join(home, fresh(), ...w.inside).length
    if (n > WIN_GIT_MOST) fail(CODE.USAGE, `${w.place} ${parent} lies too deep for git on Windows: ${w.deepest} in it would have ${n} characters, and this tool goes up to ${WIN_GIT_MOST} there (measured: git works at 203 and fails at 237). Name a shorter one with ${w.other}`)
  }
  // a place that cannot be made or written in is a refusal with its own line: nothing was fetched, nothing is lost
  // (a full disk has the code of too little room here as everywhere: the call's record is the first thing it writes)
  const unusable = (e) =>
    e?.code === 'ENOSPC'
      ? fail(CODE.ROOM, `${w.place} ${parent} is full (ENOSPC at ${e?.syscall ?? 'its making'}): not even the record of this call could be written there. Nothing was ${w.done}. Free room there or name another with ${w.other}`)
      : fail(CODE.DISK, `${w.place} ${parent} cannot be used: the system says ${e?.code ?? 'no'} at ${e?.syscall ?? 'its making'}. Nothing was ${w.done}. Name another with ${w.other}`, undefined, newPlaceOr(w.other))
  const notOurs = (why) => fail(CODE.DISK, `${w.place} ${parent} cannot be used: ${home} ${why}. It is not touched, and nothing was ${w.done}. Take it away by hand if nobody needs it, or name another place with ${w.other}`, undefined, wayFor(w.other))
  /** The tool's own folder: made, or found and looked at. */
  const atHome = () => {
    try {
      fs.mkdirSync(parent, { recursive: true })
      try {
        fs.mkdirSync(home, { mode: 0o700 })
      } catch (e) {
        if (e?.code !== 'EEXIST') throw e
      }
    } catch (e) {
      unusable(e)
    }
    let st
    try {
      st = look(home)
    } catch (e) {
      unusable(e)
    }
    if (!st) return false
    if (!st.isDirectory()) notOurs('is there and is no folder')
    if (typeof process.getuid === 'function') {
      if (Number(st.uid) !== process.getuid()) notOurs('belongs to another user')
      if (Number(st.mode) & 0o022) notOurs('is a folder in which other users may write')
    }
    return true
  }
  let removed = 0
  let swept = false
  for (let round = 0; ; round++) {
    // (a call that ends takes the tool's folder with it when it is empty: then it is made again)
    if (!atHome()) {
      if (round < 8) continue
      unusable({ code: 'ENOENT', syscall: 'mkdir' })
    }
    if (!swept) {
      swept = true
      removed = sweepScratch(home, isAlive, hourOf, w, w.inPartsFolder ? parent : null)
    }
    const id = fresh()
    const dir = path.join(home, id)
    const receipt = `${dir}.owner`
    try {
      if (!keep) {
        const fd = fs.openSync(receipt, 'wx', 0o600)
        let whole = false
        try {
          const began = ownBegan(hourOf)
          fs.writeSync(fd, `${JSON.stringify({ tool: NAME, scratch: id, machine: HOST, process: process.pid, since: new Date().toISOString(), ...(began ? { began } : {}) })}\n`)
          fs.fsyncSync(fd)
          whole = true
        } finally {
          fs.closeSync(fd)
          // a record that was not written whole says nothing, and no later call could take it away: it is this
          // call's own (made three lines above, under a name that was free) and goes again here
          if (!whole) {
            try {
              fs.unlinkSync(receipt)
            } catch {
              // it stays: a file of no bytes or a few, which names no folder
            }
          }
        }
      }
      LIVE_SCRATCH.add(dir)
      try {
        fs.mkdirSync(dir, { mode: 0o700 })
      } catch (e) {
        LIVE_SCRATCH.delete(dir)
        if (!keep) {
          try {
            fs.unlinkSync(receipt)
          } catch {
            // it names a folder that was never made: the next call takes it away
          }
        }
        throw e
      }
    } catch (e) {
      // the tool's folder went with a call that ended, or the name is taken: once more, under a new name
      if ((e?.code === 'ENOENT' || e?.code === 'EEXIST') && round < 8) continue
      try {
        fs.rmdirSync(home)
      } catch {
        // the tool's folder stays while anything is in it
      }
      return unusable(e)
    }
    const leave = async (ms) => {
      if (keep) {
        // what is kept is what was fetched: the empty folder that git was told to look for hooks in goes (see NO_HOOKS)
        try {
          fs.rmdirSync(path.join(dir, NO_HOOKS))
        } catch {
          // it is not there, or it stays: an empty folder
        }
        return null
      }
      const stayed = await tidy(dir, w.folder, ms)
      // from here the folder is nobody's: if it stayed, a later call takes it away by its record
      LIVE_SCRATCH.delete(dir)
      try {
        if (!stayed) fs.unlinkSync(receipt)
      } catch {
        // the record goes with a later call
      }
      try {
        fs.rmdirSync(home)
      } catch {
        // the tool's folder stays while anything is in it
      }
      return stayed
    }
    return { dir, removed, leave }
  }
}

/** What a file system answers when it has no step that writes a file through: the call goes on, as it did before. */
const NO_THROUGH = new Set(['EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'])
/**
 * A FOLDER'S OWN LIST WRITTEN THROUGH TO THE DISK, so that a name given in it a moment ago is still there after a
 * power cut. Linux and macOS let a program open a folder for reading and write it through. A system that refuses
 * that may still allow it for a folder opened for reading and writing, so that way is tried second; it changes
 * nothing in the folder. Where a system refuses both (the opening, or the writing through of what was opened),
 * the step is not taken and the call goes on: the name was given by one step of the file system, and what a
 * power cut leaves then is the name as it was before that step or after it, never half; which of the two, the
 * system decides. What Windows answers is not written into this file from memory: the test of the marks prints
 * on every machine it runs on whether a folder can be written through there.
 * Answers whether the folder was written through.
 * @param {string} dir @returns {boolean}
 */
export function folderThrough(dir) {
  for (const way of ['r', 'r+']) {
    let fd
    try {
      fd = fs.openSync(dir, way)
      fs.fsyncSync(fd)
      return true
    } catch {
      // refused in this way: the other way is tried, and after it nothing more
    } finally {
      if (fd !== undefined) {
        try {
          fs.closeSync(fd)
        } catch {
          // nothing was written by this handle
        }
      }
    }
  }
  return false
}
/**
 * A FEW BYTES WRITTEN THROUGH TO THE DISK UNDER ANOTHER NAME, before they get the name they are read by: the file
 * <p>.<process>-<8 hex>.new beside `p`, made new, written and written through. The caller gives it the name `p`
 * as a second name, which the system gives only where nothing stands, and then takes this first name away (from
 * version 1.4.4 on; before, by a renaming, which writes over what stands there). So the name `p` never holds a
 * file that is half written: not after a hard end, and not after a power cut. Answers the other name. A hard
 * end between the steps leaves the file under that name, alone or as one file with `p`. A later call takes it
 * for this tool's own only by what it holds, never by its name (see takeMark, partsFolder).
 * @param {string} p @param {string} text @returns {string}
 */
function writtenBeside(p, text) {
  const fresh = `${p}.${process.pid}-${randomBytes(4).toString('hex')}.new`
  const fd = fs.openSync(fresh, 'wx')
  try {
    try {
      fs.writeFileSync(fd, text)
      try {
        fs.fsyncSync(fd)
      } catch (e) {
        if (!NO_THROUGH.has(e?.code)) throw e
      }
    } finally {
      fs.closeSync(fd)
    }
  } catch (e) {
    try {
      fs.unlinkSync(fresh)
    } catch {
      // it stays under its own name: a later call takes it away only if it holds what this tool writes, whole
    }
    throw e
  }
  return fresh
}

/** What stands at a path, read without following a link; null when nothing stands there. */
function look(p) {
  try {
    return fs.lstatSync(p, { bigint: true })
  } catch (e) {
    if (e?.code === 'ENOENT' || e?.code === 'ENOTDIR') return null
    throw e
  }
}
/**
 * A file opened for reading and writing only when it is a plain file of its own. No link is followed, and a file
 * that carries a second name is not taken: what is written into it would stand under that name too. Answers the
 * handle and the size, or says in a few words what stands there.
 * @param {string} file
 * @returns {{ fd: number, size: number } | { why: string }}
 */
function openPlain(file) {
  const before = look(file)
  if (!before) return { why: 'not there' }
  if (before.isSymbolicLink()) return { why: 'a link' }
  if (!before.isFile()) return { why: 'no plain file' }
  let fd
  try {
    fd = fs.openSync(file, fs.constants.O_RDWR | (fs.constants.O_NOFOLLOW ?? 0))
  } catch (e) {
    if (e?.code === 'ELOOP') return { why: 'a link' }
    throw e
  }
  const st = fs.fstatSync(fd, { bigint: true })
  const why = !st.isFile() || st.ino !== before.ino || st.dev !== before.dev ? 'not the file that stood there a moment ago' : st.nlink > 1n ? 'a file with a second name' : null
  if (why) {
    fs.closeSync(fd)
    return { why }
  }
  return { fd, size: Number(st.size) }
}
/**
 * THE RECORD OF AN UNFINISHED FILE: <out>.unfinished.json, one line that says which film the file <out>.unfinished
 * is. It is the tool's own mark on that file, written before the file's first byte and taken away with it. A file
 * at that name with no such record beside it is another's: it is never cut, written or removed.
 */
export const unfinishedRecord = (f) => `${JSON.stringify({ format: FORMAT, unfinished: true, name: f.name, bytes: f.bytes, sha256: f.sha256 })}\n`
/**
 * Whose the record at a path is: 'none' (nothing there), 'own' (this film's), the film it names (the tool's record
 * of another film) or 'foreign' (no record of this tool). No link is followed.
 * @param {string} record @param {string} mine
 * @returns {'none' | 'own' | 'foreign' | { name: string, sha256: string }}
 */
function readRecord(record, mine) {
  const st = look(record)
  if (!st) return 'none'
  if (!st.isFile() || st.size > 4096n) return 'foreign'
  let text
  try {
    const fd = fs.openSync(record, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
    try {
      text = fs.readFileSync(fd, 'utf8')
    } finally {
      fs.closeSync(fd)
    }
  } catch (e) {
    if (e?.code === 'ELOOP' || e?.code === 'ENOENT') return 'foreign'
    throw e
  }
  if (text === mine) return 'own'
  try {
    const r = JSON.parse(text)
    if (r && r.format === FORMAT && r.unfinished === true && typeof r.name === 'string' && typeof r.sha256 === 'string') return { name: r.name, sha256: r.sha256 }
  } catch {
    // no record
  }
  return 'foreign'
}

/** The marks this process holds: two joins of one process are told apart by it, since both have its number. */
const HELD = new Set()
/**
 * The refusals at a file that stays where it is outside a parts folder that carries the mark (see takeMark): an
 * empty file of which nobody can tell whose it is, and from version 1.4.4 on a mark that a hard end left. A sweep
 * that meets one ends its call (see sweepScratch); a join that finds its film whole says what stays beside it.
 */
const NOBODYS = new WeakSet()
/** How many rights to take over stand one on the other at most (see takeMark). */
const TAKING_DEEP = 3
/** The time in the line of a mark, as this tool has written it from its first version on: the clock of UTC in the ISO form. */
const MARK_TIME = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/
/** How often a mark is looked at again before the call gives up, and how long it waits for a right that is held, in ms. */
const MARK_ROUNDS = 8
const RIGHT_WAIT_MS = 25
/**
 * THE MARK OF A JOIN AT WORK: <out>.unfinished.lock, one line with this machine, the process and the time. Two joins
 * never write one file: the second ends with one line and code 39 and has touched nothing. A join that ends by
 * itself gives its mark back, and the next call goes on behind the last proven part. The mark of a process that
 * is gone (a join that was ended hard) stays where it is from version 1.4.4 on, and the next call ends with
 * code 39 and the way on as one line: see WHAT A HARD END LEFT below. The mark of another machine is never taken over: this
 * machine cannot see whether that join still runs, and the line says what to do. Answers the call that gives
 * the mark back.
 *
 * A MARK GETS ITS NAME BY A STEP THAT ONLY ONE CALL CAN WIN, AND CHANGES HANDS UNDER THE RIGHT TO IT. A mark
 * that is not there is made by a step that the system refuses where anything stands. The mark that a hard end
 * left is taken over by one call at a time: by the one that holds the right to it, <mark>.taking, a mark of the
 * same kind with a fixed name. Under that right the mark is read once more, and only if it is still the one a
 * hard end left is it taken away, as the very file that was read, and this call's line given the name by that
 * same step. For the moment between these two the name is free (from version 1.4.4 on). A call of this tool
 * that finds it free needs the right first, which is held; and whoever comes to the name without the right (a
 * call of a version before 1.4.1, anybody's file) keeps it: the step refuses, nothing is written over, and this
 * call looks again. Before 1.4.4 this call's line was renamed onto the mark: that never left the name free, and
 * it wrote over whatever stood there by then. A mark that a living call holds is never moved, rewritten or
 * removed by another. The right is held for that moment only. A right that a hard end left is taken over in the
 * same way, under a right of its own, TAKING_DEEP deep and no deeper: there the call ends with code 39 and names
 * what stands. A file at one of these names that is no mark of this tool (not its one line, a link, a folder, a
 * file with a second name that is not this tool's own line between its two names: see otherName) is another's:
 * it is never read through, moved or removed, and the call ends there.
 *
 * WHOSE A MARK IS, FROM VERSION 1.4.1 ON: THE NUMBER OF ITS PROCESS AND THE HOUR AT WHICH THAT PROCESS BEGAN. The
 * line of a mark is "<machine> <process> <time>~<hour>", the hour as the system gives it (see beganOf). A call
 * that finds a mark takes it over when the number is not alive, and also when it is alive but began at another
 * hour than the mark says: the system gave the number to another program. It ends with code 39 when number and
 * hour are those of the mark, and also when that cannot be told: the mark names no hour (a version before 1.4.1
 * wrote it, or a call that could not read its own hour), or the hour of that process cannot be read now. What is
 * not certain stays closed, and the line says the way on (see sendAtWork). Nothing is guessed from the age of a
 * mark. A version before 1.4.1 reads such a line as it read its own, by the number alone.
 *
 * A MARK THAT GUARDS LONG WORK IS WRITTEN THROUGH BEFORE THAT WORK BEGINS (from version 1.4.1 on; `w.through`:
 * the mark of a send at work and the mark of a join at work). Its line is written under another name, written
 * through to the disk, given the mark's name, and the folder is written through where the system allows it (see
 * writtenBeside, folderThrough). So the mark's name holds the whole line or nothing: a power cut cannot leave
 * half a line there, which a later call would refuse as another's file.
 *
 * THE NAME IS GIVEN AS A SECOND NAME FOR THE WRITTEN LINE, WHICH THE SYSTEM GIVES ONLY WHERE NOTHING STANDS (a
 * hard link; from version 1.4.4 on, see put). The line's first name is taken away right after. Versions 1.4.1
 * to 1.4.3 laid an empty file at the mark's name and renamed the line onto it, and took a mark over by renaming
 * the line onto it: a renaming writes over what stands there, so a file that came to the name between the look
 * and the renaming was lost. Now nothing is laid at the name before the line is whole, and what came to the
 * name meanwhile stays as it is and decides how the call ends. A mark that is not there is made in this order:
 * the call takes the right to the mark (<mark>.taking), writes its line under the other name and through, gives
 * it the mark's name, takes the first name away, writes the folder through, and gives the right back. A second
 * call of that moment finds the right held, or the mark, and ends with code 39. A hard end in the middle
 * leaves the line under its other name, or the mark and that line as one file under both names, and the right:
 * inside a parts folder that carries the mark the next call takes them over as it takes over any mark that a
 * hard end left. An empty file at a mark's name is still read as a mark in the making for 10 s: a call of
 * version 1.4.1 to 1.4.3 lays one. The right itself and the mark of a sweep (see sweepScratch) live for a
 * moment and guard no long work: they are made as before, in one step that only one call can win, and not
 * written through. A disk that gives a file no second name (exFAT, FAT32) can hold no mark that is written
 * through: the call ends with code 42 and says so.
 *
 * WHAT A HARD END LEFT CHANGES HANDS ONLY INSIDE A PARTS FOLDER THAT CARRIES THE MARK (`w.proven`: the mark of a
 * send at work, the rights to it, and the mark of a sweep in the tool's folder there). There the folder around
 * it is proven this tool's alone, byte for byte at that moment: taking a file away there loses nobody a byte,
 * and it is what lets the same line go on after a hard end. Everywhere else (beside the target of a join, in
 * the scratch place of join and sums) what this tool finds at a mark's name stays as it is, and the call ends
 * with the code of another's file and with the way on that needs no hand: another file for --out, another
 * place for --scratch.
 * FROM VERSION 1.4.3 ON THAT HOLDS FOR AN EMPTY FILE. A name, no bytes and an age prove no owner. For 10 s such
 * a file is taken for a mark in the making, and the call ends with code 39: the same line again. After that it
 * is what a hard end left inside such a parts folder, and nobody's everywhere else. Versions before 1.4.3 took
 * such a file over wherever it lay.
 * FROM VERSION 1.4.4 ON IT HOLDS FOR EVERY MARK, RIGHT AND LINE THAT A HARD END LEFT, also for one that holds
 * this tool's whole line with a number that is gone. To take such a mark over, it must be taken away by its
 * name; and between the last look at it and that step another's file can come to the name, and would be lost.
 * A closer look narrows that moment and does not close it. So outside a parts folder nothing that is found is
 * taken away: not the mark, not the right to it, not a line under a mark's other name. THE PRICE: a join that
 * was ended hard is not gone on with by the same line, and the promise of earlier versions that it is, is taken
 * back wherever it stood. Its mark stays, the line ends with code 39 (`way`: new-out) and says what was left and
 * where, that nothing of it was touched, and the way on as one line that can be run as it stands: another
 * file for --out, joined from the first part; what the ended join wrote stays under its unfinished name. A
 * join that ended by itself has given its mark back, and the same line goes on behind the last proven part as
 * before. And what a hard end left of the mark of a sweep in the scratch place of join and sums ends those
 * calls with code 39 as well (`way`: new-scratch): another place for --scratch goes on, and the line is given
 * whole. Versions before 1.4.4 took such a mark over wherever it lay.
 *
 * THE WAY ON NEEDS NO HAND (from version 1.4.3 on; `w.wayOn`, `w.orElse`). Where the same line cannot go on by
 * itself, the line of the refusal says what the caller does then by itself: another folder for a send, another
 * file for a join. Before, three of these lines named a hand that removes a mark.
 *
 * UNDER A MARK'S OTHER NAME NOTHING IS TAKEN AWAY BY ITS NAME (from version 1.4.2 on). A file <mark>.<process>-<8
 * hex>.new is this tool's only when it holds this tool's whole line: this machine, the number that the name
 * says, a time as this tool writes it. Only such a file, of a process that is gone, is taken away (see sweep),
 * and from version 1.4.4 on only inside a parts folder that carries the mark.
 * A file under such a name that holds nothing, or anything else, is nobody's from here: it stays where it is,
 * whatever number its name says, and it stops no call. A hard end between the making of that file and its line
 * leaves one without a byte, and that one stays too: it cannot be told from another's.
 * @param {string} mark @param {any} w the words of the work that holds it @param {(pid: number) => boolean} [isAlive]
 * @param {(pid: number) => string | null} [hourOf] the hour at which a process began (see beganOf)
 * @returns {() => void}
 */
function takeMark(mark, w, isAlive = alive, hourOf = beganOf) {
  const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  /** Whether the right is asked for to make a mark that is not there (and not to take over one that a hard end left). */
  let making = false
  /** Whether this mark lies inside a parts folder that carries the tool's mark this moment. What cannot be read is not proven. */
  const provenPlace = () => {
    try {
      return typeof w.proven === 'string' && carriesMark(w.proven)
    } catch {
      return false
    }
  }
  /**
   * WHETHER A FILE WITH TWO NAMES IS THIS TOOL'S OWN LINE BETWEEN THE TWO STEPS THAT GIVE IT A MARK'S NAME (from
   * version 1.4.4 on; see put). A line gets the mark's name as a second name, and its first name, <mark>.<process>-<8
   * hex>.new beside it, is taken away right after. Between the two, and after a hard end between the two, the one
   * file stands under both names. Only that pair is known here: the mark and such a name beside it, the same file
   * by what the system says of it. Any other file with a second name is another's, as before. What the file holds
   * is judged after this, as for every file at a mark's name.
   */
  const otherName = (p, st) => {
    if (st.nlink !== 2n) return false
    const dir = path.dirname(p)
    const base = path.basename(p)
    const same = (name) => {
      const o = look(path.join(dir, name))
      return !!o && o.isFile() && o.ino === st.ino && o.dev === st.dev
    }
    try {
      // (`p` is such a name itself: its other name is the mark. Or `p` is the mark: its other name lies beside it)
      const m = /^(.+)\.[0-9]{1,15}-[0-9a-f]{8}\.new$/.exec(base)
      if (m) return same(m[1])
      return fs.readdirSync(dir).some((n) => n.startsWith(`${base}.`) && /^[0-9]{1,15}-[0-9a-f]{8}\.new$/.test(n.slice(base.length + 1)) && same(n))
    } catch {
      // what cannot be looked at is not known to be that pair
      return false
    }
  }
  /**
   * What stands at a name: nothing, another's file, a mark that is held, a mark that a hard end left, or an empty
   * file that is nobody's from here. With it, `seen`: which file that was, as the system showed it before it was
   * read and again after, unchanged. A file is taken away later only as that very file (see take).
   */
  const read = (p) => {
    let st = null
    let text = ''
    // (a name that changes hands, or a file that is written, while it is read is read again; after that it is in the making)
    for (let i = 0; ; i++) {
      st = look(p)
      if (!st) return { is: 'none' }
      if (!st.isFile() || st.size > 200n) return { is: 'foreign' }
      if (st.nlink > 1n && !otherName(p, st)) {
        // (the call that makes this mark may have taken the line's first name away between that look and the look
        // for the pair: then the mark has one name by now. It is looked at again before it is called another's)
        if (i < 2) continue
        return { is: 'foreign' }
      }
      try {
        const fd = fs.openSync(p, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
        try {
          text = fs.readFileSync(fd, 'utf8')
        } finally {
          fs.closeSync(fd)
        }
      } catch (e) {
        if (e?.code === 'ENOENT') return { is: 'none' }
        if (e?.code === 'ELOOP') return { is: 'foreign' }
        throw e
      }
      const after = look(p)
      if (after && after.isFile() && after.ino === st.ino && after.dev === st.dev && after.size === st.size && after.mtimeNs === st.mtimeNs) break
      if (i >= 2) return { is: 'young' }
    }
    const seen = st
    const m = /^([a-z0-9]+) ([0-9]{1,15}) (\S+)\n$/.exec(text)
    if (!m) {
      if (text !== '') return { is: 'foreign' }
      // an empty mark: one that is being written this moment, or the rest of a hard end between the two steps
      if (Date.now() - Number(st.mtimeMs) < 10_000) return { is: 'young' }
      // ... or another's file. It is taken for what a hard end left only inside a parts folder that carries
      // the tool's mark byte for byte now. Everywhere else nobody can tell whose it is: it stays as it is.
      return provenPlace() ? { is: 'left', seen } : { is: 'nobodys' }
    }
    // (the hour at which the process began stands behind the time, from version 1.4.1 on)
    const cut = m[3].indexOf('~')
    const began = cut < 0 ? null : m[3].slice(cut + 1) || null
    const atWork = { machine: m[1], process: Number(m[2]), since: cut < 0 ? m[3] : m[3].slice(0, cut), ...(began ? { began } : {}) }
    if (atWork.machine !== HOST) return { is: 'far', atWork }
    // this process's own number: the mark is held when this process holds it, and by nobody else
    if (atWork.process === process.pid) return HELD.has(p) ? { is: 'held', atWork, sure: true } : { is: 'left', atWork, seen }
    const still = stillThat(atWork.process, began, isAlive, hourOf)
    if (still === 'gone') return { is: 'left', atWork, seen }
    return { is: 'held', atWork, sure: still === 'that' }
  }
  /** The end of the call at a name that cannot be taken: one line that says why, and nothing touched. */
  const refuse = (p, state, deep) => {
    const a = state.atWork
    if (deep > 0 && (state.is === 'held' || state.is === 'young')) fail(CODE.BUSY, `another ${w.one} ${making ? `is taking ${w.taking}` : 'takes over the mark of a call that was ended hard,'} this moment${a ? ` (process ${a.process} of this machine, since ${a.since})` : ''}; ${w.never}. Call the same line again. Its mark: ${p}`, { mark: p, ...(a ? { atWork: a } : {}) })
    if (state.is === 'foreign') fail(w.foreign, `${p} is there and is no mark of this tool. It is not touched. Take it away by hand if nobody needs it, or name another ${w.other}`, { mark: p }, wayFor(w.other))
    // AN EMPTY FILE THAT IS NO MARK IN THE MAKING ANY MORE, OUTSIDE A PARTS FOLDER THAT CARRIES THE MARK: it stays (see takeMark)
    if (state.is === 'nobodys') {
      const e = new PartsError(w.foreign, `${p} is there and holds nothing. A hard end may have left it in the making of a mark, or it is another's: nobody can tell that from here, so it is not touched. To go on, ${w.wayOn}`, { mark: p }, wayFor(w.other))
      NOBODYS.add(e)
      throw e
    }
    // WHAT A HARD END LEFT, OUTSIDE A PARTS FOLDER THAT CARRIES THE MARK: it stays too (from version 1.4.4 on, see takeMark)
    if (state.is === 'stays') {
      // (code 39, the code of a mark that stops a call, in both places outside a parts folder: beside the target of
      // a join and in the scratch place of join and sums, Order 652, ruling 1. The empty file at the mark of the
      // sweep there keeps code 42, ruling 5. Where a place names no code for it, it is the code of that place)
      const e = new PartsError(w.left ?? w.foreign, `${p} is what a ${w.one} of this machine left that was ended hard (process ${a.process}, since ${a.since}). It lies in no parts folder of this tool, and there this tool takes nothing away that it finds: another's file that came to that name in the same moment would be lost with it. So the mark is not taken over, and nothing of what was left there is touched. To go on, ${w.wayOn}${w.leftBeside?.() ?? ''}`, { mark: p, atWork: a }, wayFor(w.other))
      NOBODYS.add(e)
      throw e
    }
    if (state.is === 'far') fail(CODE.BUSY, `the mark ${p} names a ${w.one} on another machine (${a.machine}, process ${a.process}, since ${a.since}); from here nobody can see whether it still runs, and ${w.never}. The mark is not touched. Call the same line again when it has ended there. If its mark stays (a hard end there leaves it, and this machine never takes it over), ${w.wayOn}`, { mark: p, atWork: a }, wayFor(w.other))
    if (state.is === 'young') fail(CODE.BUSY, `another ${w.one} is taking ${w.taking} this moment; ${w.never}. Call the same line again when it has ended. Its mark: ${p}`, { mark: p })
    // NUMBER AND HOUR ARE THOSE OF THE MARK (or this very process holds it): that call is at work, and the way on is to wait for it
    if (state.sure) fail(CODE.BUSY, `another ${w.one} is at work ${w.at} (process ${a.process} of this machine, since ${a.since}); ${w.never}. Call the same line again when it has ended.${a.began ? ` It is the very process that wrote the mark: it began at the hour the mark names (${a.began}).` : ''} Its mark: ${p}`, { mark: p, atWork: a, certain: true })
    // IT CANNOT BE TOLD: what is not certain stays closed, and the line says the way on as it did before 1.4.1
    const why = a.began
      ? `the hour at which process ${a.process} began could not be read on this machine, so it cannot be told from the call that wrote the mark`
      : `the mark names no hour at which its process began (a version before 1.4.1 wrote it, or a call that could not read its own), so process ${a.process} cannot be told from the call that wrote the mark`
    fail(CODE.BUSY, `another ${w.one} is at work ${w.at} (process ${a.process} of this machine, since ${a.since}); ${w.never}. Call the same line again when it has ended. What is not certain stays closed: ${why}.${w.orElse ?? ''} Its mark: ${p}`, { mark: p, atWork: a, certain: false }, wayFor(w.other))
  }
  /**
   * What a hard end left between the two steps of a mark's making or taking over: this tool's whole line under a
   * name of its own, <mark>.<process>-<8 hex>.new, with the number that the name says and a time as this tool
   * writes it, of a process that is gone. That, and nothing else, is taken away. A file under such a name is
   * never taken for this tool's own by its name or by its length: one that holds nothing (a hard end before the
   * line's first byte leaves it, and so may anybody else), or anything that is not that line, stays where it is.
   */
  const sweep = (p) => {
    // (only inside a parts folder that carries the mark: everywhere else nothing that is found is taken away)
    if (!provenPlace()) return
    const dir = path.dirname(p)
    const base = `${path.basename(p)}.`
    for (const name of fs.readdirSync(dir)) {
      const m = name.startsWith(base) ? /^([0-9]{1,15})-[0-9a-f]{8}\.new$/.exec(name.slice(base.length)) : null
      if (!m) continue
      const file = path.join(dir, name)
      const was = look(file)
      const state = read(file)
      // (no file of this call's own stands under such a name while it looks: it writes its line after this)
      if (state.is !== 'left' || !state.atWork || state.atWork.process !== Number(m[1]) || !MARK_TIME.test(state.atWork.since)) continue
      try {
        // looked at once more right before: the very file that was read, as it was read, and no other
        const now = look(file)
        // (a line that has the mark's name as its second name loses only this first name here: the mark keeps the file)
        if (was && now && now.isFile() && (now.nlink === 1n || otherName(file, now)) && now.ino === was.ino && now.dev === was.dev && now.size === was.size && now.mtimeNs === was.mtimeNs) fs.unlinkSync(file)
      } catch {
        // it stays: a few bytes, and the next taking over looks again
      }
    }
  }
  /**
   * Takes the mark at `p`: the mark itself (deep 0) or a right to take over (deep 1 and more).
   * @param {string} p @param {number} deep @returns {() => void} the call that gives it back
   */
  const take = (p, deep) => {
    const began = ownBegan(hourOf)
    const mine = `${HOST} ${process.pid} ${new Date().toISOString()}${began ? `~${began}` : ''}\n`
    // (the mark of long work is written through; a right to take over, which lives for a moment, is not)
    const through = deep === 0 && w.through === true
    /** The first name of this call's line, where the system did not let it go when the line got the mark's name (see put). */
    let first = null
    const giveBack = () => {
      HELD.delete(p)
      if (first) {
        try {
          // (this call's own file by its name, which carries the number of this process and 8 hex of its own, and by its line)
          if (fs.readFileSync(first, 'utf8') === mine) patient(() => fs.unlinkSync(first))
        } catch {
          // it stays, a few bytes: a later sweep takes it away
        }
      }
      try {
        if (fs.readFileSync(p, 'utf8') === mine) patient(() => fs.unlinkSync(p))
      } catch {
        // it is gone already, or it stays: then it names a process that has ended, and the next call takes it over
      }
    }
    /** This call's line under a name of its own beside the mark: written through where the mark guards long work. */
    const beside = () => {
      if (through) return writtenBeside(p, mine)
      const fresh = `${p}.${process.pid}-${randomBytes(4).toString('hex')}.new`
      fs.writeFileSync(fresh, mine, { flag: 'wx' })
      return fresh
    }
    /**
     * THAT LINE IS GIVEN THE MARK'S NAME BY A STEP THAT THE SYSTEM REFUSES WHEN ANYTHING STANDS THERE (from version
     * 1.4.4 on): a second name for the written line (a hard link), as the join gives a film its name. Then the
     * line's first name is taken away. Nothing is written over by that, whatever came to the mark's name meanwhile:
     * it stays, and the answer is no. Before, the line was renamed to the mark's name, and a renaming writes over
     * what stands there. Where the system holds the first name for now, the line keeps both until the next sweep
     * (see otherName). A disk that gives a file no second name cannot hold a mark: the call ends with code 42 and
     * the way on.
     * @param {string} fresh @returns {boolean} whether the mark's name was given to this call's line
     */
    const put = (fresh) => {
      try {
        patient(() => fs.linkSync(fresh, p))
      } catch (e) {
        try {
          fs.unlinkSync(fresh)
        } catch {
          // it stays for the next taking over (see sweep)
        }
        if (e?.code === 'EEXIST') return false
        // (a full disk has the code of too little room, here as everywhere)
        if (e?.code === 'ENOSPC') throw e
        const times = e?.tries ?? 1
        fail(CODE.DISK, `${p} could not be given its name: the system says ${e?.code} at ${e?.syscall ?? 'link'}, and said so ${times} ${times === 1 ? 'time' : 'times'}. A mark gets its name by a second name for its written line, never by writing over what stands there, and a disk that gives a file no second name (exFAT and FAT32 give none) can hold no mark. Nothing of this call stays there. The disk must be changed first, which no call does by itself: ${w.wayOn}, on a disk that gives second names, NTFS on Windows`, { mark: p }, WAY.STOP)
      }
      try {
        patient(() => fs.unlinkSync(fresh))
      } catch {
        // the line keeps its first name beside the mark for now: it goes when the mark is given back, and where
        // the system still holds it then, a later sweep takes it away as this tool's own
        first = fresh
      }
      if (through) folderThrough(path.dirname(p))
      return true
    }
    for (let round = 0; round < MARK_ROUNDS; round++) {
      if (through) {
        // A MARK THAT IS NOT THERE AND GUARDS LONG WORK IS MADE UNDER THE RIGHT TO IT, WRITTEN THROUGH (see takeMark)
        if (read(p).is === 'none') {
          let back
          making = true
          try {
            back = take(`${p}.taking`, deep + 1)
          } finally {
            making = false
          }
          try {
            // NOTHING IS LAID AT THE MARK'S NAME BEFORE THE LINE IS WHOLE (from version 1.4.4 on). The step that
            // only one call can win, also against a call of a version before 1.4.1, is the one that gives the
            // written line the name. What stands there by then stays as it is, and decides below.
            sweep(p)
            if (put(beside())) {
              HELD.add(p)
              return giveBack
            }
          } finally {
            back()
          }
        }
      } else {
        try {
          fs.writeFileSync(p, mine, { flag: 'wx' })
          HELD.add(p)
          // a right that a hard end left beside a mark that a hand took away is of no use to anybody: it goes
          // (inside a parts folder that carries the mark; everywhere else it stays, and stops nothing there)
          if (deep === 0 && provenPlace() && read(`${p}.taking`).is === 'left') {
            try {
              take(`${p}.taking`, 1)()
            } catch {
              // it stays, and stops nothing: the next call that needs it takes it over
            }
          }
          return giveBack
        } catch (e) {
          if (e?.code !== 'EEXIST') throw e
        }
      }
      const state = read(p)
      if (state.is === 'none') continue
      if (state.is !== 'left') {
        // a right is held for a moment only: it is waited for, a few times
        if (deep > 0 && (state.is === 'held' || state.is === 'young') && round + 1 < MARK_ROUNDS) {
          pause(RIGHT_WAIT_MS)
          continue
        }
        refuse(p, state, deep)
      }
      // What a hard end left. It changes hands inside a parts folder that carries the mark, and nowhere else
      // (from version 1.4.4 on); there under the right to it, and under nothing else.
      const stays = (st) => refuse(p, { ...st, is: st.atWork ? 'stays' : 'nobodys' }, deep)
      if (!provenPlace()) stays(state)
      if (deep >= TAKING_DEEP) fail(CODE.BUSY, `the mark ${mark} was left by a call that was ended hard, and so were ${TAKING_DEEP} calls in a row while they took it over: ${p} stands. Nothing is touched, and the same line would end here again. To go on, ${w.wayOn}`, { mark: p }, wayFor(w.other))
      const back = take(`${p}.taking`, deep + 1)
      try {
        const now = read(p)
        if (now.is === 'none') continue
        if (now.is !== 'left') refuse(p, now, deep)
        // (the folder's own mark is read once more under the right: without it nothing is taken away here either)
        if (!provenPlace()) stays(now)
        sweep(p)
        const fresh = beside()
        // WHAT THE HARD END LEFT IS NOT WRITTEN OVER (from version 1.4.4 on). It is taken away as the very file
        // that was read just now, looked at once more right before, and then this call's line gets the name by
        // the step that the system refuses when anything stands there. A file that came to the name meanwhile
        // is not that file: it stays as it is, and what it is decides in the next round.
        let free = false
        try {
          const st = look(p)
          if (!st) free = true
          else if (st.isFile() && st.ino === now.seen.ino && st.dev === now.seen.dev && st.size === now.seen.size && st.mtimeNs === now.seen.mtimeNs) {
            patient(() => fs.unlinkSync(p))
            free = true
          }
        } catch (e) {
          if (e?.code === 'ENOENT') free = true
          else {
            try {
              fs.unlinkSync(fresh)
            } catch {
              // it stays for the next taking over (see sweep)
            }
            throw e
          }
        }
        if (!free) {
          try {
            fs.unlinkSync(fresh)
          } catch {
            // as above
          }
          continue
        }
        if (!put(fresh)) continue
        HELD.add(p)
        return giveBack
      } finally {
        back()
      }
    }
    return fail(CODE.BUSY, `the mark ${p} changed hands again and again; other ${w.many} are at work ${w.at}. Call the same line again when they have ended`, { mark: p })
  }
  return take(mark, 0)
}
/** The words of the mark of a join at work, and of a send at work (see takeMark). */
const joinAtWork = (out) => ({
  one: 'join',
  many: 'joins',
  never: 'two joins never write one file',
  taking: out,
  at: `on ${out}`,
  other: '--out',
  foreign: CODE.EXISTS,
  // (a mark that a hard end left beside the target stops the call as a mark does, with code 39: see takeMark)
  left: CODE.BUSY,
  through: true,
  // THE WAY ON WHERE THE SAME LINE CANNOT GO ON BY ITSELF. It needs no hand: a join writes nothing but its target
  // and the names beside it, so another file for --out is a join of its own, from the first part on.
  wayOn: 'name another file with --out (the join begins there with the first part)',
  // (what the ended join wrote is not gone on with and not taken away: said with its size, since it takes room)
  leftBeside: () => {
    try {
      const st = look(`${out}.unfinished`)
      return st && st.isFile() ? `. What stands at ${out}.unfinished (${st.size} bytes) stays as it is: this tool does not go on with it and does not take it away` : ''
    } catch {
      return ''
    }
  },
  orElse: ' If that process is no join (the system can give the number of a call that was ended hard to another program), name another file with --out: the join begins there with the first part.',
})
const sendAtWork = (clone) => ({
  one: 'send',
  many: 'sends',
  never: 'two sends never work in one parts folder',
  taking: `the parts folder ${clone}`,
  at: `in the parts folder ${clone}`,
  other: '--clone',
  foreign: CODE.USAGE,
  through: true,
  // the parts folder around this mark: where it carries the tool's mark, an empty file at the mark's name is taken over (see takeMark)
  proven: clone,
  wayOn: 'name a new folder with --clone (the sending goes on there from what the branch holds, and no part is sent twice)',
  // THE ONE CASE AFTER A HARD END IN WHICH THE SAME LINE DOES NOT GO ON BY ITSELF. The system gives the number of
  // a process that has ended to a new one: after a restart, or in time. From version 1.4.1 on a mark names the
  // hour at which its process began beside the number, and a number that began at another hour is taken for
  // what it is: the same line goes on (see takeMark). What is left is a mark whose hour cannot be compared: it
  // names none (a version before 1.4.1 wrote it, or a call that could not read its own), or the hour of the
  // process that lives cannot be read. Then nobody can tell the two apart from here, and the mark is not taken
  // over. The way on needs no hand: nothing of a sending lies in a parts folder from one call to the next, so
  // the same line with another --clone goes on from what the branch holds.
  orElse: ' If that process is no send (the system can give the number of a call that was ended hard to another program), name a new folder with --clone: the sending goes on there from what the branch holds, and no part is sent twice.',
})
/**
 * THE MARK OF A SEND AT WORK: film-parts.at-work in the parts folder, made and read as the mark of a join is. The
 * line is called again and again on the PC; a call that still runs when the next one comes is left alone: the
 * second ends with code 39 before it changes anything in the parts folder. Under this mark alone a call takes
 * away the git folders that hard ends left there, and makes its own (see PARTS_FOLDER_MARK).
 */
const AT_WORK_NAME = `${NAME}.at-work`

/**
 * The last commit of the branch without its files, the manifest, the finished mark, and what the tree holds against
 * the manifest. Parts are then taken one at a time by `blob`.
 */
async function openSending(o, scratch) {
  // git is told where to look for hooks: in an empty folder of this call's own, by its whole path (see NO_HOOKS)
  const hooks = emptyHooks(scratch, OF_A_SCRATCH)
  const rawGit = o.git ?? runGit
  const git = (args, opt = {}) => rawGit(args, { ...opt, hooks })
  const sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
  const tries = o.tries ?? TRIES
  const wait = o.wait ?? WAIT_SECONDS
  checkBranch(o.branch)
  if (!o.repo) fail(CODE.USAGE, 'this word wants --repo <address or folder>')
  // THE SENDING THAT WAS HANDED OVER. A branch name says nothing about what stands on it: any whole sending of this
  // format would pass there. The hash of the manifest, as send printed it in its last line, names one sending and
  // no other; where it is given, the branch must hold that very manifest.
  const named = o.manifestSha256
  if (named !== undefined && (typeof named !== 'string' || !hex(64).test(named))) fail(CODE.USAGE, '--manifest-sha256 wants the 64 hex of the manifest, as send printed them in its last line (manifestSha256)')
  const address = fs.existsSync(o.repo) ? path.resolve(o.repo) : allowedWay(plainAddress(o.repo, '--repo'), '--repo', o.ways)
  const shown = redact(address)
  const stallMs = (o.stall ?? STALL_SECONDS) * 1000
  await signIn(git, address)
  /** A fetch, tried again by itself. */
  const fetch = async (make, what) => {
    let r
    for (let t = 1; t <= tries; t++) {
      r = await make()
      if (r.code === 0) return
      if (r.missing) fail(CODE.GIT, 'git is not on the PATH; this tool needs git and nothing else')
      wayKept(r, shown)
      if (NO_BRANCH.test(r.stderr)) fail(CODE.BRANCH, `${shown} has no branch ${o.branch}`)
      // a server that hands out no file by its name will not do so at a second try either
      if (NOT_BY_NAME.test(r.stderr)) fail(CODE.NO_FILTER, `${shown} does not hand out a file by its name (${what}): it speaks git's older way and is not set to do so. No part was fetched. This tool reads a sending only from a server that hands out each part by itself: GitHub does, and a git server of one's own does when it is set so (uploadpack.allowAnySHA1InWant=true)`)
      if (AUTH.test(r.stderr)) fail(CODE.ACCESS, `no access to ${shown}: ${said(r)}. This tool never asks for a name or a password; give this machine its access to the repository and call the same line again.${leftOut()}`)
      if (t < tries) await sleep(wait * 3 ** (t - 1) * 1000)
    }
    fail(CODE.FETCH, `${what} could not be fetched from ${shown} in ${tries} tries: ${said(r)}. Call the same line again`)
  }
  // THE ROOM BEFORE THE FIRST FETCH. How large a part is stands in the manifest, and the manifest must itself be
  // fetched, and before it the head of the branch. All that is read before a part has a bound of its own (TIP_MOST,
  // SMALL_MOST, ASK_MOST) and stands in ROOM_MARGIN together: that much must be free here before origin is asked
  // for anything. The room for the parts is looked at when the manifest has said how large they are.
  const before = roomOf(o.free ?? freeBytes, scratch, `the head of ${o.branch} and its manifest (${ROOM_MARGIN} bytes)`)
  if (before < ROOM_MARGIN) fail(CODE.ROOM, `the scratch place ${scratch} has ${before} bytes free; ${ROOM_MARGIN} must be free there before anything is fetched: the head of ${o.branch} and its manifest are read through it. Nothing was fetched. Name another with --scratch`)
  /** The refusal for a branch whose head is larger than any that this tool made. @returns {never} */
  const tooLarge = (what) => fail(CODE.MANIFEST, `the branch ${o.branch} of ${shown} is no sending of this tool: ${what}. Nothing of it is used, and no part was fetched`)
  const tip = path.join(scratch, 'tip')
  await must(git(['init', '--quiet', '--template=', '--bare', tip]), 'git init in the scratch place')
  // no setting from outside this folder lets git fetch by itself (see noPromise): asked before anything is fetched
  await noPromise(git, tip)
  await must(git(['config', 'remote.origin.url', address], { gitDir: tip }), 'naming origin in the scratch place')
  // where git would really go, before origin is reached for the first time (see sameAddress)
  await sameAddress(git, tip, address, { ways: o.ways })
  // what origin can do is asked before anything is fetched (see askFilter): no filter there, no fetch
  let takes = null
  await fetch(async () => {
    const asked = await askFilter(git, address, o.branch, scratch, stallMs, tip)
    takes = asked.takes
    return asked
  }, `the list of what ${shown} can do`)
  if (takes !== true) noFilter(shown, o.branch, takes === false ? 'no' : 'unseen')
  // the head comes with its bound: the folder is watched while git fetches, and the fetch is ended past it
  const tipWatch = grownPast(tip, TIP_MOST)
  await fetch(async () => {
    const r = await git(['fetch', '--quiet', '--depth', '1', '--filter=blob:none', '--no-tags', UPLOAD, 'origin', `+refs/heads/${o.branch}:refs/film-parts/head`], { gitDir: tip, stallMs, endAt: NO_FILTER_SAID, endIf: tipWatch.soon })
    if (r.atWord || NO_FILTER_SAID.test(r.stderr)) noFilter(shown, o.branch, 'ended')
    if (r.over || tipWatch.now()) tooLarge(`its head (its last commit and its lists of names) brings more than ${TIP_MOST} bytes, and ${pastBound(r.over)}`)
    return r
  }, `the head of ${o.branch}`)
  // The filter leaves a promise in this folder: any call of git that asks there for a file that is missing may fetch
  // it from origin by itself, and more with it. The promise and origin's address are taken out again, so that no call
  // of git in this folder fetches anything: on any version of git, and also by a hand that looks into a scratch place
  // that was kept.
  // What is taken out and what is looked at is this folder's own (--local). A remote that the settings of the
  // machine or of its user name is not this folder's: no call here changes it, and it is no way for git to fetch by
  // itself. (A promise that stands there would be one: it ended this call before anything was fetched, see
  // noPromise. A second address for origin from there ended it as well, see sameAddress.)
  for (const key of ['remote.origin.promisor', 'remote.origin.partialclonefilter', 'remote.origin.url', 'extensions.partialclone']) await git(['config', '--local', '--unset-all', key], { gitDir: tip })
  const left = await git(['config', '--local', '--get-regexp', '^(remote\\..*|extensions\\..*)$'], { gitDir: tip })
  if (left.code !== 1) fail(CODE.GIT, 'git kept a way to fetch by itself in the scratch place; nothing is read from there')
  const head = (await must(git(['rev-parse', '--verify', 'refs/film-parts/head^{commit}'], { gitDir: tip }), 'reading the head')).trim()
  const tree = await treeOf(git, tip, head, TIP_MOST)
  if (!tree) tooLarge(`its lists of names are longer than ${TIP_MOST} bytes`)
  const odd = oddOf(tree)
  if (odd.length) fail(CODE.EXTRA, `the branch ${o.branch} of ${shown} holds ${odd[0].path}, which is no plain file (${odd[0].mode} ${odd[0].type}); a sending of this tool holds plain files alone`)
  // the head came without its files, or it is not used: each file is fetched by itself, where room was looked at
  const here = await blobsHere(git, tip, TIP_MOST)
  if (!here) tooLarge(`the list of what its head brought is longer than ${TIP_MOST} bytes`)
  if (here.size) noFilter(shown, o.branch, 'files')
  let seq = 0
  /**
   * The bytes of one file of the branch, by its git name, handed on chunk by chunk. It is fetched alone into a
   * folder of its own, and that folder is removed when the bytes are through. Answers whether it was fetched.
   *
   * NO FILE COMES WITHOUT ITS NUMBER. `want` says how many bytes may come: for a part the very number of the
   * manifest (exact), for a small file the most that such a file has. The fetch is watched and ended when the
   * folder grows past that number and FETCH_BESIDE; what came is asked for its size before a byte of it is
   * handed on; and no more bytes than that size are handed on. `want.refuse` is the refusal: it is told either
   * the size that came (`size`), or the bound that the fetch went past (`over`) and whether the watch ended it
   * there (`ended`, see pastBound).
   * @param {string} oid @param {(chunk: Buffer) => void} onData @param {(() => void) | undefined} beforeRemove
   * @param {{ bytes: number, exact?: boolean, refuse: (is: { size?: number, over?: number, ended?: boolean }) => never }} want
   */
  let held = null
  const partIs = 'the folder of one fetched file,'
  const blob = async (oid, onData, beforeRemove, want) => {
    // ONE PART AT A TIME STANDS IN THE SCRATCH PLACE. The folder of the file before, if the system did not let it
    // go, is tried once more; while it stands no further file is fetched beside it, so that the room that was
    // looked at holds. What was proven so far is kept, and the same line goes on behind it.
    if (held) {
      const still = await tidy(held, partIs, o.tidyMs)
      if (still) fail(CODE.DISK, `${still.line}. No further file is fetched beside it: one part at a time stands in the scratch place. Nothing that was proven is lost; call the same line again: it works in a folder of its own`, undefined, WAY.AGAIN)
      held = null
    }
    const dir = path.join(scratch, `part-${++seq}`)
    let over = false
    let ended = false
    try {
      await fetch(async () => {
        const left = await tidy(dir, 'the folder that a try before left,', o.tidyMs)
        if (left) fail(CODE.DISK, `${left.line}. No further try is begun in it. Nothing that was proven is lost; call the same line again: it works in a folder of its own`, undefined, WAY.AGAIN)
        const made = await git(['init', '--quiet', '--template=', '--bare', dir])
        if (made.code !== 0) return made
        // origin is named in this folder as well, and git is asked there where it would go (see sameAddress)
        const named_ = await git(['config', 'remote.origin.url', address], { gitDir: dir })
        if (named_.code !== 0) return named_
        await sameAddress(git, dir, address, { ways: o.ways })
        const watch = grownPast(dir, want.bytes + FETCH_BESIDE)
        const r = await git(['fetch', '--no-tags', '--progress', UPLOAD, 'origin', oid], { gitDir: dir, stallMs, endIf: watch.soon })
        // more came than was asked for: no failure of the way, and a second try would bring the same
        ended = r.over === true
        over = ended || watch.now()
        return over ? { ...r, code: 0 } : r
      }, `${oid}`)
      if (over) want.refuse({ over: want.bytes + FETCH_BESIDE, ended })
      const size = Number((await must(git(['cat-file', '-s', oid], { gitDir: dir, most: 64 }), `reading the size of ${oid}`)).trim())
      if (!(want.exact ? size === want.bytes : size <= want.bytes)) want.refuse({ size })
      let through = 0
      const r = await git(['cat-file', 'blob', oid], {
        gitDir: dir,
        onData: (chunk) => {
          through += chunk.length
          if (through > size) throw new PartsError(CODE.GIT, `git handed out more than the ${size} bytes it named for ${oid}`)
          onData(chunk)
        },
      })
      if (r.thrown !== undefined) throw r.thrown
      if (r.code !== 0) fail(CODE.FETCH, `git could not hand out ${oid}: ${said(r)}`)
      beforeRemove?.()
    } finally {
      // (tidy never throws: the bytes that were handed on, or why they were not, stay what they are)
      if (!o.keepScratch && (await tidy(dir, partIs, o.tidyMs))) held = dir
    }
    return true
  }
  /** A small file of the branch, whole in memory: never more than SMALL_MOST of it is fetched, and none of it is read when it is larger. */
  const small = async (at) => {
    const chunks = []
    await blob(tree.get(at), (c) => chunks.push(c), undefined, {
      bytes: SMALL_MOST,
      refuse: (is) => fail(CODE.MANIFEST, `the branch ${o.branch} of ${shown} is no sending of this tool: no ${at} of this tool is larger than ${SMALL_MOST} bytes, and ${is.over === undefined ? `this one has ${is.size} bytes` : `origin sent more than ${is.over} bytes for this one, and ${pastBound(is.ended)}`}. Not a byte of it was read, and no part was fetched`),
    })
    return Buffer.concat(chunks)
  }
  /** One part, by the number of bytes that the manifest names for it and by no other. */
  const part = (f, p, onData, beforeRemove) =>
    blob(tree.get(partPath(f, p)), onData, beforeRemove, {
      bytes: p.bytes,
      exact: true,
      refuse: (is) => fail(CODE.PART, is.over === undefined ? `part ${p.n} of "${f.name}" has ${is.size} bytes, the manifest says ${p.bytes}` : `part ${p.n} of "${f.name}" is not the part of the manifest, which names ${p.bytes} bytes: origin sent more than ${is.over} bytes for it, and ${pastBound(is.ended)}`),
    })
  if (!tree.has(MANIFEST_PATH)) fail(CODE.MANIFEST, `the branch ${o.branch} of ${shown} holds no ${MANIFEST_PATH}; it is no sending of this tool`)
  const mBytes = await small(MANIFEST_PATH)
  const manifestSha256 = sha256(mBytes)
  // before a word of it is read, and before one part is fetched
  if (named !== undefined && manifestSha256 !== named) fail(CODE.MANIFEST, `the branch ${o.branch} of ${shown} holds the manifest ${manifestSha256}, not the manifest ${named} that was named: it is not the sending that was handed over. No part of it was fetched`)
  const manifest = readManifest(mBytes)
  let finished = false
  if (tree.has(DONE_PATH)) {
    // (fetched outside the try: why a file could not be fetched or was refused is never said as "is not JSON")
    const markBytes = await small(DONE_PATH)
    let done
    try {
      done = JSON.parse(markBytes.toString('utf8'))
    } catch {
      fail(CODE.MANIFEST, `${DONE_PATH} is not JSON`)
    }
    if (done?.done !== true || done.manifestSha256 !== manifestSha256) fail(CODE.MANIFEST, `the finished mark names the manifest ${done?.manifestSha256}, the branch holds the manifest ${manifestSha256}`)
    finished = true
  }
  let vercelOff = false
  if (tree.has('vercel.json')) {
    const switchBytes = await small('vercel.json')
    try {
      vercelOff = JSON.parse(switchBytes.toString('utf8'))?.git?.deploymentEnabled === false
    } catch {
      vercelOff = false
    }
  }
  // the tree against the manifest: nothing too many, nothing of another name, and when finished nothing missing
  const known = new Map()
  for (const f of manifest.files) for (const p of f.parts) known.set(partPath(f, p), { f, p })
  const allowed = new Set(['.gitattributes', 'vercel.json', MANIFEST_PATH, DONE_PATH])
  for (const p of tree.keys()) if (!allowed.has(p) && !known.has(p)) fail(CODE.EXTRA, `the branch holds ${p}, which the manifest does not know: a part too many`)
  const missing = [...known.keys()].filter((p) => !tree.has(p))
  for (const [p, { f, p: part }] of known) {
    if (tree.has(p) && tree.get(p) !== part.blob) fail(CODE.PART, `part ${part.n} of "${f.name}" on the branch (${tree.get(p)}) is not the part of the manifest (${part.blob})`)
  }
  if (finished && missing.length) fail(CODE.MISSING, `the sending is marked finished, but ${missing.length} of ${known.size} parts are missing, the first ${missing[0]}`)
  if (!finished && !o.unfinished) fail(CODE.UNFINISHED, `the sending on ${o.branch} has no finished mark yet (${known.size - missing.length} of ${known.size} parts are there). Wait for it, or look at it as it is with --unfinished`)
  return { address, shown, head, tree, manifest, manifestSha256, finished, vercelOff, missing, part, filter: 'held' }
}

const about = (s) => ({ repo: s.shown, head: s.head, finished: s.finished, vercelOff: s.vercelOff, manifestSha256: s.manifestSha256, pin: s.manifest.pin, engine: s.manifest.engine, planSha256: s.manifest.planSha256, sendingCommit: s.manifest.tool?.commit ?? null, partBytes: s.manifest.partBytes })

/**
 * SUMS: every part against the manifest and every whole file against its SHA-256, with nothing joined and nothing kept.
 * @param {any} o repo, branch; manifestSha256, scratch, unfinished, keepScratch; git, sleep, tries, wait, alive, began, free, tidyMs
 * @returns {Promise<any>}
 */
async function summing(o) {
  const started = Date.now()
  // an address with a word of access ends the call before anything else, so that no later line can show it
  plainValues(o)
  if (typeof o.repo === 'string' && !fs.existsSync(o.repo)) plainAddress(o.repo, '--repo')
  const { dir: scratch, removed: leftoversRemoved, leave } = makeScratch(o.scratch, o.keepScratch, o.alive, o.platform, OF_A_SCRATCH, o.began)
  let peak = 0
  const work = async () => {
    const s = await openSending(o, scratch)
    // the room, before a part is fetched: one part at a time stands in the scratch place
    if (s.manifest.parts > 0) {
      const need = s.manifest.partBytes + ROOM_MARGIN
      const free = roomOf(o.free ?? freeBytes, scratch, `one part (${need} bytes)`)
      if (free < need) fail(CODE.ROOM, `the scratch place ${scratch} has ${free} bytes free; sums needs ${need} there (one part and ${ROOM_MARGIN} beside). Name another with --scratch`)
    }
    const files = []
    let partsFetched = 0
    for (const f of s.manifest.files) {
      const whole = createHash('sha256')
      let inOrder = true
      let bytes = 0
      let proven = 0
      for (const p of f.parts) {
        const at = partPath(f, p)
        if (!s.tree.has(at)) {
          inOrder = false
          continue
        }
        const h = createHash('sha256')
        let n = 0
        const fetched = await s.part(
          f,
          p,
          (chunk) => {
            h.update(chunk)
            if (inOrder) whole.update(chunk)
            n += chunk.length
          },
          () => (peak = Math.max(peak, dirBytes(scratch))),
        )
        if (fetched) partsFetched++
        if (n !== p.bytes) fail(CODE.PART, `part ${p.n} of "${f.name}" has ${n} bytes, the manifest says ${p.bytes}`)
        const got = h.digest('hex')
        if (got !== p.sha256) fail(CODE.PART, `part ${p.n} of "${f.name}" has the SHA-256 ${got}, the manifest says ${p.sha256}`)
        proven++
        bytes += n
      }
      const all = proven === f.parts.length
      if (all) {
        const got = whole.digest('hex')
        if (bytes !== f.bytes || got !== f.sha256) fail(CODE.WHOLE, `the parts of "${f.name}" give ${bytes} bytes and the SHA-256 ${got}, the manifest says ${f.bytes} and ${f.sha256}`)
      }
      files.push({ name: f.name, bytes: f.bytes, sha256: f.sha256, parts: f.parts.length, partsProven: proven, wholeProven: all })
    }
    const all = files.every((f) => f.wholeProven)
    return { tool: NAME, version: VERSION, word: 'sums', ok: all && s.finished, state: all && s.finished ? 'DONE' : 'UNDER WAY', branch: o.branch, ...about(s), files, parts: s.manifest.parts, partsProven: files.reduce((a, f) => a + f.partsProven, 0), bytes: s.manifest.bytes, partsFetched, peakScratchBytes: peak, filter: s.filter, kept: o.keepScratch ? scratch : null, leftoversRemoved, seconds: Math.round((Date.now() - started) / 100) / 10 }
  }
  return tidied(work, async () => [await leave(o.tidyMs)])
}

/**
 * JOIN: one file of the sending, part by part onto the end of a file under the path that is named. The unfinished
 * file is called <out>.unfinished until its size and SHA-256 are proven from the disk; a file that is there is never
 * written over; a call after a call that ended by itself proves what stands in the unfinished file and goes on
 * behind it. After a hard end the same line does not go on (code 39, another file for --out: see takeMark). While
 * it works, <out>.unfinished.lock names it: a second join of the same target ends with code 39 and touches nothing.
 * The unfinished file is the tool's own only with its record <out>.unfinished.json beside it; a file there without
 * that record, a link, or a file with a second name is another's: code 36, and not one byte of it is changed.
 * @param {any} o repo, branch, name, out; manifestSha256, scratch, unfinished, keepScratch; git, sleep, tries, wait, alive, began, free, oneDisk, tidyMs
 * @returns {Promise<any>}
 */
async function joining(o, seen = {}) {
  const started = Date.now()
  // a value with a word of access ends the call before anything else, so that no later line can show it
  plainValues(o)
  if (!o.name) fail(CODE.USAGE, 'join wants --name "<file name>"')
  if (!o.out) fail(CODE.USAGE, 'join wants --out <path>')
  // an address with a word of access ends the call before anything else, so that no later line can show it
  if (typeof o.repo === 'string' && !fs.existsSync(o.repo)) plainAddress(o.repo, '--repo')
  const { dir: scratch, removed: leftoversRemoved, leave } = makeScratch(o.scratch, o.keepScratch, o.alive, o.platform, OF_A_SCRATCH, o.began)
  let giveBack = () => {}
  const work = async () => {
    const s = await openSending(o, scratch)
    const f = s.manifest.files.find((x) => x.name === o.name)
    if (!f) fail(CODE.NAME, `the manifest names no file "${o.name}"; it names: ${s.manifest.files.map((x) => `"${x.name}"`).join(', ')}`)
    let out = path.resolve(o.out)
    if (fs.existsSync(out) && fs.statSync(out).isDirectory()) out = path.join(out, f.name)
    // the path at which the film stands in the end: a new file for --out is made out of it (see withNextLine)
    seen.out = out
    const unfinished = `${out}.unfinished`
    const record = `${unfinished}.json`
    const mine = unfinishedRecord(f)
    const answer = (more) => ({ tool: NAME, version: VERSION, word: 'join', ...more, branch: o.branch, ...about(s), name: f.name, out, bytes: f.bytes, sha256: f.sha256, parts: f.parts.length, filter: s.filter, kept: o.keepScratch ? scratch : null, leftoversRemoved, seconds: Math.round((Date.now() - started) / 100) / 10 })
    /** The target, if it is there: this very file (nothing is left to do) or another (never written over). */
    const thereAlready = () => {
      const st = look(out)
      if (!st) return null
      // a link is not followed: what it points at is another's, and a link is no film
      const there = st.isFile() ? sumOfFile(out) : null
      if (there && there.bytes === f.bytes && there.sha256 === f.sha256) {
        // DONE is said for a sending that is marked finished, and for no other
        if (!s.finished) fail(CODE.UNFINISHED, `${out} is there and is this file by size and SHA-256, but the sending on ${o.branch} has no finished mark: no DONE is said for it. Call the same line again when the mark is there`, answer({ ok: false, state: 'UNDER WAY', already: true, partsProven: f.parts.length, partsResumed: 0, partsFetched: 0 }))
        return answer({ ok: true, state: 'DONE', already: true, partsResumed: 0, partsFetched: 0 })
      }
      return fail(CODE.EXISTS, `${out} is there already and is not this file (${there ? `${there.bytes} bytes, SHA-256 ${there.sha256}` : 'no plain file'}); a file that is there is never written over. Name another --out`)
    }
    const mark = `${unfinished}.lock`
    const before = thereAlready()
    if (before) {
      // What a join that ended between the naming of the file and the tidying leaves beside it: the unfinished
      // name (a second name of the very file that stands at the target) and its record. They go under the mark,
      // which this call makes for that. Nothing else is taken away: a file at the unfinished name that is not
      // that second name stays where it is.
      // WHERE A MARK STANDS THERE THAT THIS CALL CANNOT HAVE, NOTHING IS TIDIED, and the film is whole all the
      // same: a join that is there holds it; or a hard end left it, and from version 1.4.4 on such a mark stays
      // as it is beside a target (see takeMark). Then the answer names what stays.
      let stays = null
      try {
        if (look(unfinished) || look(record) || look(mark)) {
          const back = takeMark(mark, joinAtWork(out), o.alive, o.began)
          try {
            const a = look(unfinished)
            const b = look(out)
            if (a && b && a.isFile() && b.isFile() && a.ino === b.ino && a.dev === b.dev) patient(() => fs.unlinkSync(unfinished), o.patience)
            if (!look(unfinished) && readRecord(record, mine) === 'own') patient(() => fs.unlinkSync(record), o.patience)
          } finally {
            back()
          }
        }
      } catch (e) {
        // the mark is held, or the rest cannot be taken away: the file is whole all the same
        if (NOBODYS.has(e)) {
          try {
            stays = [unfinished, record, mark, `${mark}.taking`].filter((n) => look(n))
          } catch {
            stays = [mark]
          }
        }
      }
      if (stays?.length) return { ...before, note: `${stays.join(', ')} ${stays.length === 1 ? 'stays' : 'stay'} beside the film: a mark stands there that this call cannot take over (what a hard end left beside a target, or an empty file, is not taken away), and nothing is tidied without it. The film is whole` }
      return before
    }
    fs.mkdirSync(path.dirname(out), { recursive: true })
    // from here to the end this call alone reads and writes the unfinished file
    const backMark = takeMark(mark, joinAtWork(out), o.alive, o.began)
    // (what a signal that ends the call here would leave: see leftBySignal; the mark is made and given back as before)
    JOINS_AT_WORK.set(mark, { o, out })
    giveBack = () => {
      JOINS_AT_WORK.delete(mark)
      backMark()
    }
    // a join that ended between that look and the mark has given the file its name
    const meanwhile = thereAlready()
    if (meanwhile) return meanwhile
    // WHOSE THE UNFINISHED FILE IS. Only a file that this tool made for this very film is gone on with: the record
    // beside it says so. Anything else at that name or at the record's name is another's and is not touched.
    const notMine = (what) => fail(CODE.EXISTS, `${what}. It is not touched. Take it away by hand if nobody needs it, or name another --out`, { unfinished, record })
    const whose = readRecord(record, mine)
    if (whose === 'foreign') notMine(`${record} is there and is no record of this tool`)
    if (typeof whose === 'object') notMine(`${unfinished} belongs to a join of another file ("${whose.name}", SHA-256 ${whose.sha256}), as ${record} says`)
    const stands = look(unfinished)
    if (stands && whose !== 'own') notMine(`${unfinished} is there and no record beside it says that it is this join's unfinished file`)
    if (whose === 'none') fs.writeFileSync(record, mine, { flag: 'wx' })
    let fd
    let size = 0
    if (stands) {
      const opened = openPlain(unfinished)
      if (!('fd' in opened)) notMine(`${unfinished} is ${opened.why}, not a plain file of its own`)
      fd = opened.fd
      size = opened.size
    } else {
      try {
        // made new, and never where something stands
        fd = fs.openSync(unfinished, 'wx+')
      } catch (e) {
        if (e?.code === 'EEXIST') notMine(`${unfinished} appeared this moment`)
        throw e
      }
    }
    // from here on the file is read, cut and written through this one handle, never again by its name
    let proven = 0
    let offset = 0
    let resumed = 0
    let peak = { scratchBytes: 0, targetBytes: 0, togetherBytes: 0 }
    /** @type {any} */
    let back = null
    try {
      // what already stands proven in the unfinished file, read from the file itself
      for (const p of f.parts) {
        if (offset + p.bytes > size || sumOfRange(fd, offset, p.bytes) !== p.sha256) break
        proven++
        offset += p.bytes
      }
      if (size !== offset) fs.ftruncateSync(fd, offset)
      resumed = proven
      // the room, before a part is fetched: what is left of the file, and one part in the scratch place
      const leftBytes = f.bytes - offset
      if (leftBytes > 0) {
        const free = o.free ?? freeBytes
        const outDir = path.dirname(out)
        const oneDisk = o.oneDisk ?? fs.statSync(outDir).dev === fs.statSync(scratch).dev
        const needOut = leftBytes + (oneDisk ? s.manifest.partBytes : 0) + ROOM_MARGIN
        const freeOut = roomOf(free, outDir, `what is left of the file (${needOut} bytes)`)
        if (freeOut < needOut) fail(CODE.ROOM, `${outDir} has ${freeOut} bytes free; the join needs ${needOut} (the ${leftBytes} bytes of the file that are not there yet${oneDisk ? ', one part in the scratch place' : ''} and ${ROOM_MARGIN} beside). Make room and call the same line again`)
        const needScratch = s.manifest.partBytes + ROOM_MARGIN
        const freeScratch = oneDisk ? Infinity : roomOf(free, scratch, `one part (${needScratch} bytes)`)
        if (freeScratch < needScratch) fail(CODE.ROOM, `the scratch place ${scratch} has ${freeScratch} bytes free; the join needs ${needScratch} there (one part and ${ROOM_MARGIN} beside). Name another with --scratch`)
      }
      for (const p of f.parts.slice(proven)) {
        const at = partPath(f, p)
        if (!s.tree.has(at)) break
        const h = createHash('sha256')
        let n = 0
        try {
          await s.part(
            f,
            p,
            (chunk) => {
              h.update(chunk)
              writeAll(fd, chunk, offset + n)
              n += chunk.length
            },
            () => {
              const scratchBytes = dirBytes(scratch)
              const targetBytes = fs.fstatSync(fd).size
              if (scratchBytes + targetBytes > peak.togetherBytes) peak = { scratchBytes, targetBytes, togetherBytes: scratchBytes + targetBytes }
            },
          )
          if (n !== p.bytes) fail(CODE.PART, `part ${p.n} of "${f.name}" has ${n} bytes, the manifest says ${p.bytes}`)
          const got = h.digest('hex')
          if (got !== p.sha256) fail(CODE.PART, `part ${p.n} of "${f.name}" has the SHA-256 ${got}, the manifest says ${p.sha256}`)
        } catch (e) {
          // nothing that is not proven stays in the file
          fs.ftruncateSync(fd, offset)
          throw e
        }
        offset += n
        proven++
        o.onPart?.(proven, f.parts.length)
      }
      fs.fsyncSync(fd)
      // the whole file, read back from the disk through the same handle, before it gets its name
      if (proven === f.parts.length) {
        const st = fs.fstatSync(fd, { bigint: true })
        back = { bytes: Number(st.size), sha256: sumOfRange(fd, 0, Number(st.size)), ino: st.ino, dev: st.dev }
      }
    } finally {
      fs.closeSync(fd)
    }
    const room = { peakScratchBytes: peak.scratchBytes, peakTargetBytes: peak.targetBytes, peakTogetherBytes: peak.togetherBytes, peakOverFileBytes: Math.max(0, peak.togetherBytes - f.bytes) }
    if (proven < f.parts.length) fail(CODE.UNFINISHED, `"${f.name}" is under way: ${proven} of ${f.parts.length} parts are joined and proven in ${unfinished}; the next is not on the branch yet. Call the same line again later`, answer({ ok: false, state: 'UNDER WAY', partsProven: proven, partsResumed: resumed, partsFetched: proven - resumed, ...room }))
    if (back.bytes !== f.bytes || back.sha256 !== f.sha256) fail(CODE.WHOLE, `the joined file has ${back.bytes} bytes and the SHA-256 ${back.sha256}, the manifest says ${f.bytes} and ${f.sha256}; it stays as ${unfinished}`)
    // THE NAME AND DONE WAIT FOR THE FINISHED MARK. With --unfinished a sending that is under way may be looked at and
    // its parts joined and proven; the file gets its name, and the call says DONE, only when the sending is marked
    // finished. Until then the proven bytes stay under the unfinished name, and the same line goes on from them.
    if (!s.finished) fail(CODE.UNFINISHED, `every part of "${f.name}" is joined and proven in ${unfinished}, but the sending on ${o.branch} has no finished mark yet: the file is not given its name. Call the same line again when the mark is there; it names the file without fetching a part again`, answer({ ok: false, state: 'UNDER WAY', partsProven: proven, partsResumed: resumed, partsFetched: proven - resumed, ...room }))
    // the name is given to the very file this call wrote and proved, and to no other that took its place meanwhile
    const moved = () => fail(CODE.WHOLE, `${unfinished} is no longer the file this call wrote and proved: another hand changed it while the join ran. No final name is given; nothing more is touched`)
    const still = look(unfinished)
    if (!still || still.ino !== back.ino || still.dev !== back.dev) moved()
    // THE NAME. It is given by a second name for the proven file (a hard link), which the system makes only where
    // nothing stands: so a file that appeared at the target meanwhile is never written over. There is no other way
    // to the name here, and no renaming, which writes over what stands there.
    try {
      patient(() => fs.linkSync(unfinished, out), o.patience)
    } catch (e) {
      if (e?.code === 'EEXIST') fail(CODE.EXISTS, `${out} appeared meanwhile; it is not written over. The proven file stays as ${unfinished}`)
      const times = e?.tries ?? 1
      fail(CODE.DISK, `${out} could not be given its name: the system says ${e?.code} at ${e?.syscall ?? 'link'}, and said so ${times} ${times === 1 ? 'time' : 'times'}. The name is given by a second name for the proven file, never by writing over what stands there. The proven file stays as ${unfinished}. Nothing more is called by itself, since something must be changed first: another program holds the file (a scanner, a window that shows the folder), or the disk gives a file no second name (exFAT and FAT32 give none, NTFS gives one). When the file is free, the same line names it without fetching a part again; for a disk without second names, name an --out on a disk that gives them, and the join begins there with the first part`, { unfinished }, WAY.STOP)
    }
    const named = look(out)
    if (!named || named.ino !== back.ino || named.dev !== back.dev) {
      // the name went to a file that took the unfinished one's place in that very moment: the name is taken
      // back while that file still has its own, so that nothing is lost and nothing unproven carries the name
      const other = look(unfinished)
      if (named && other && named.ino === other.ino && named.dev === other.dev) {
        try {
          fs.unlinkSync(out)
        } catch {
          // it stays; the line says what it is
        }
      }
      moved()
    }
    // the unfinished name and its record go. If the system holds one of them, the file is whole all the same: the
    // answer says what stayed, and the next call of the same line takes it away
    const stayed = []
    try {
      patient(() => fs.unlinkSync(unfinished), o.patience)
    } catch (e) {
      stayed.push(`${unfinished} could not be taken away (${e?.code} at ${e?.syscall ?? 'unlink'}). It is a second name of the whole file and costs no room; the same line again takes it away`)
    }
    if (!stayed.length) {
      try {
        if (readRecord(record, mine) === 'own') patient(() => fs.unlinkSync(record), o.patience)
      } catch (e) {
        stayed.push(`${record} could not be taken away (${e?.code} at ${e?.syscall ?? 'unlink'}); the same line again takes it away`)
      }
    }
    if (stayed.length) return answer({ ok: true, state: 'DONE', already: false, partsResumed: resumed, partsFetched: proven - resumed, ...room, note: stayed.join(' ') })
    return answer({ ok: true, state: 'DONE', already: false, partsResumed: resumed, partsFetched: proven - resumed, ...room })
  }
  return tidied(work, async () => {
    giveBack()
    return [await leave(o.tidyMs)]
  })
}

// ---------------------------------------------------------------------------------------------------------------
// THE WAY ON AS TYPED VALUES AND AS ONE LINE THAT CAN BE RUN AS IT STANDS (the line from version 1.4.4 on; the typed
// values, the shell that is named, the place inside what the caller chose and its try from version 1.4.5 on)
// ---------------------------------------------------------------------------------------------------------------

/** The command beside this library, by its whole path. */
const COMMAND_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', `${NAME}.mjs`)
/** The switches of join and sums, as the command names them, by the name each has here. */
const SWITCHES_OF = {
  join: [['repo', 'repo'], ['branch', 'branch'], ['name', 'name'], ['out', 'out'], ['manifestSha256', 'manifest-sha256'], ['scratch', 'scratch'], ['unfinished', 'unfinished'], ['keepScratch', 'keep-scratch']],
  sums: [['repo', 'repo'], ['branch', 'branch'], ['manifestSha256', 'manifest-sha256'], ['scratch', 'scratch'], ['unfinished', 'unfinished'], ['keepScratch', 'keep-scratch']],
}
/**
 * THE TYPED VALUES. Where the way on is new-out or new-scratch, the last line of JSON carries the new value as a
 * field of its own under these names, as a whole path: a caller that is a program reads the field and never the
 * words, and never cuts a line apart. No address stands in them.
 */
export const NEW_VALUE = Object.freeze({ [WAY.NEW_OUT]: 'newOut', [WAY.NEW_SCRATCH]: 'newScratch' })
/** A sign that cannot be seen: a tab, a line end and their like. */
const UNSEEN = /[\x00-\x1f\x7f]/
/**
 * Signs that a name on Windows can hold and that cannot be seen, or that end a line on a screen: the sign for
 * "taken away" (7f) and the 32 after it, the soft hyphen, the signs without a width and those that turn the
 * direction of writing, and the two that part lines and paragraphs. In a line for PowerShell each stands as
 * [char] with its number, so that the line can be seen whole and stays one line.
 */
const PS_UNSEEN = /([\x7f-\x9f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff])/
/** What Windows PowerShell 5.1 takes for a blank where it hands a value on to a program: it sets such a value between double quotes. */
const PS_BLANK = /[\s\u0085]/
/**
 * Half of a sign that stands alone: of a sign that is written as two parts (a surrogate pair), one part without
 * the other. A disk of Windows can hold such a name, but no program is handed it as it is: node gets another
 * sign in its place from every command line. So no line can carry it.
 */
const HALF = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/
/**
 * THE SHELLS THAT THE LINE IS WRITTEN FOR, one for each system, named in the words beside the line.
 * On Windows it is PowerShell, the shell of the PC's guide: Windows PowerShell 5.1 and PowerShell 7 take the line
 * alike. Everywhere else it is sh; where a value of the call holds a sign that cannot be seen, it is bash, whose
 * $'...' writes such a sign inside one line.
 * node, the word and the names of the switches stand as they are. Every value stands between single quotes, inside
 * which no sign means anything but the quote itself. PowerShell: every value, also a plain one, so that no rule
 * of PowerShell for a bare word (a number, a dash, a dot) is leaned on; the quote is written twice, and so are the
 * four curled single quotes, which it reads as that sign. sh: a value stands as it is where it holds nothing but
 * letters, digits and _ . : / - and does not begin with -, every other between single quotes, with the quote
 * written as '\''.
 * EVERY NAME THAT WINDOWS CAN GIVE A FILE OR A FOLDER HAS A LINE FOR PowerShell (from version 1.4.6 on), but a
 * name that holds half of a two-part sign alone (see HALF), which no command line hands to node whole. A sign of
 * such a name that cannot be seen (see PS_UNSEEN) stands as [char] with its number, and the value as the sum of
 * its pieces between round brackets, which PowerShell works out before it hands the value on:
 * ('C:\films\a' + [char]0x007F + 'b.mp4'). The sum begins with a piece between quotes, so it is a text from its
 * first piece on.
 * These have no line on Windows, because the two PowerShells do not hand them on alike to a program, or not at
 * all: a value that is empty, a double quote, a sign below the blank (a tab, a line end and their like), half of
 * a sign that stands alone, and a value with a blank that ends with a backslash (for a folder the backslash at the
 * end is left off instead: it names the same folder without it). No name of a file or a folder on Windows can
 * hold a double quote or a sign below the blank, and none is empty.
 * WHERE THERE IS NO LINE, NO PLACE IS OFFERED (see withNextLine).
 * (Carried out of this file for its tests alone: a value as it stands in a line for a shell, or null.)
 * @type {Record<string, (v: string) => string | null>}
 */
export const SHELL = {
  PowerShell: (v) => {
    if (v === '' || v.includes('"') || /[\x00-\x1f]/.test(v) || HALF.test(v)) return null
    if (PS_BLANK.test(v) && v.endsWith('\\')) return null
    const quoted = (/** @type {string} */ t) => `'${t.replace(/['\u2018\u2019\u201a\u201b]/g, '$&$&')}'`
    if (!PS_UNSEEN.test(v)) return quoted(v)
    // (cut at each such sign: the pieces at 0, 2, 4, ... are what can be seen, those between are the signs)
    const pieces = []
    v.split(PS_UNSEEN).forEach((piece, i) => {
      if (i % 2) pieces.push(`[char]0x${piece.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`)
      else if (piece !== '' || i === 0) pieces.push(quoted(piece))
    })
    return `(${pieces.join(' + ')})`
  },
  sh: (v) => {
    if (UNSEEN.test(v)) return null
    if (/^[A-Za-z0-9_.:\/][A-Za-z0-9_.:\/-]*$/.test(v)) return v
    return `'${v.replace(/'/g, "'\\''")}'`
  },
  bash: (v) => {
    if (!UNSEEN.test(v)) return SHELL.sh(v)
    if (v.includes('\x00')) return null
    return `$'${v.replace(/[\\']/g, '\\$&').replace(/[\x01-\x1f\x7f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`)}'`
  },
}
/**
 * The next line of a call of join or sums with one new value in it: node, this command by its whole path, the
 * word, and every switch of the call. Where the line cannot be written whole, `why` says so and `change` names
 * what must be changed first, in plain words; no place is offered then (see withNextLine).
 * @param {'join' | 'sums'} word @param {any} o the call @param {string} key the switch that gets the new value
 * @param {string} value @param {string} platform
 * @returns {{ shell: string, line: string | null, why: string | null, change: string | null }}
 */
function nextLine(word, o, key, value, platform) {
  const win = platform === 'win32'
  // a folder of this machine: on Windows a backslash at its end is left off, which names the same folder
  const folder = (k) => k === 'out' || k === 'scratch' || (k === 'repo' && typeof o.repo === 'string' && fs.existsSync(o.repo))
  /** @type {{ text: string, asItIs: boolean, of: string }[]} */
  const words = [{ text: 'node', asItIs: true, of: '' }, { text: COMMAND_FILE, asItIs: false, of: 'the path of the command' }, { text: word, asItIs: true, of: '' }]
  let shows = false
  for (const [k, name] of SWITCHES_OF[word]) {
    let v = k === key ? value : o[k]
    if (v === undefined || v === null || v === false) continue
    words.push({ text: `--${name}`, asItIs: true, of: '' })
    if (v === true) continue
    v = String(v)
    if (win && folder(k)) v = v.replace(/(?<=[^\\/:])[\\/]+$/, '')
    // (the address was looked at before anything else, see plainAddress: over ssh the name before the host is no
    // secret and stays; in every other value a name inside an address is not shown)
    if (k !== 'repo' && redact(v) !== v) shows = true
    words.push({ text: v, asItIs: false, of: `the value of --${name}` })
  }
  const shell = win ? 'PowerShell' : words.some((w) => !w.asItIs && UNSEEN.test(w.text)) ? 'bash' : 'sh'
  let there = false
  try {
    there = !!look(COMMAND_FILE)?.isFile()
  } catch {
    // it cannot be looked at: no line names it
  }
  if (!there) return { shell, line: null, why: 'the command does not lie beside this library', change: `lay the command ${NAME}.mjs into the folder above this library again, where it is looked for` }
  if (shows) return { shell, line: null, why: 'a value of the call reads as an address with a name inside it, which is not shown', change: 'write the call without that name' }
  const written = words.map((w) => (w.asItIs ? w.text : SHELL[shell](w.text)))
  const none = written.indexOf(null)
  if (none >= 0) {
    const of = words[none].of
    if (win) return { shell, line: null, why: `${of} is empty or holds a double quote, a sign below the blank (a tab, a line end and their like) or half a sign, or a blank and a backslash at its end, which the versions of PowerShell do not hand on alike`, change: `write ${of} without that (no name of a file or a folder on Windows is empty or holds a double quote or a sign below the blank)` }
    return { shell, line: null, why: `${of} holds a sign that no line can carry`, change: `write ${of} without that sign` }
  }
  return { shell, line: written.join(' '), why: null, change: null }
}
/** What a join lays beside the film that it writes, by the ending of each name: the film itself, what is unfinished, its record and its mark. */
const BESIDE_A_FILM = ['', '.unfinished', '.unfinished.json', '.unfinished.lock']
/**
 * A name as the roughest disk would compare it: without regard to the case of a letter and to the way a letter is
 * put together. No disk is rougher, so two names that any disk takes for one are one here; a name is rather taken
 * for standing than for free.
 */
const roughly = (name) => name.normalize('NFKD').toUpperCase().toLowerCase().normalize('NFKD')
/**
 * The first name beside a file that is free: <stem>.2<ext>, <stem>.3<ext>, ... in the same folder.
 * FREE IS WHAT THE DISK ITSELF FINDS FREE (from version 1.4.6 on). A disk has its own way with names: Windows and
 * macOS take no notice of the case of a letter, and Windows knows a file by a short name as well. So the disk is
 * asked at the name and at each name that a join would lay beside it (see BESIDE_A_FILM): nothing may stand at
 * any of them. And no name of the folder may be the same as the new one, or begin with it and a dot, compared
 * roughly (see roughly). A name that is taken in either way is passed over, and the next number is looked at.
 * Nothing is made, changed or taken away by this.
 */
function freeBeside(file) {
  const whole = path.resolve(file)
  const dir = path.dirname(whole)
  const ext = path.extname(whole)
  const stem = path.basename(whole, ext)
  const names = fs.readdirSync(dir).map(roughly)
  for (let n = 2; n < 1000; n++) {
    const base = `${stem}.${n}${ext}`
    const rough = roughly(base)
    if (names.some((x) => x === rough || x.startsWith(`${rough}.`))) continue
    const at = path.join(dir, base)
    if (BESIDE_A_FILM.some((ending) => look(`${at}${ending}`) !== null)) continue
    return at
  }
  return null
}
/**
 * The first place for --scratch that is not there, INSIDE the place that was named (or inside the system's own
 * folder for such things, where none was named): <place>/film-parts-place-2, -3, ... The way on never leaves the
 * folder that the caller chose: that folder is the one place known to the caller.
 */
function freePlace(named) {
  const parent = named ? path.resolve(named) : os.tmpdir()
  for (let n = 2; n < 1000; n++) {
    const place = path.join(parent, `${NAME}-place-${n}`)
    if (!look(place)) return place
  }
  return null
}
/** What the try of a new place writes: some bytes that say what they are. */
const TRY_SAYS = `${NAME}: a try whether this place takes a file and gives it a second name; it is taken away at once\n`
/**
 * A NEW PLACE IS OFFERED ONLY WHEN IT IS TRIED (from version 1.4.5 on). The try does what a join and a mark need
 * of a place: a file of some bytes is written there, through to the disk, it is given a second name (a hard link,
 * the step by which a mark and a film get their names without writing over anything), and both are taken away.
 * THE TRY WORKS IN A FOLDER OF ITS OWN (from version 1.4.6 on): <folder>/film-parts-try-<process>-<8 hex>, which
 * this call makes inside the folder in which the new place would lie, so on the same disk. The system makes a
 * folder only where nothing stands at its name, so that folder is this call's own from its first moment, and
 * nothing of the try ever stands at a name that it shares with anything: not at the new place, which stays as it
 * is (not there), and not beside a film. The first file is made only where nothing stands, the second is the
 * second name of the first.
 * ONLY WHAT THIS CALL MADE IS TAKEN AWAY. A step that failed made nothing, and nothing is taken away for it: what
 * stands at such a name is another's. Each file is looked at before it goes: it is the very file that this call
 * made, by the disk's own numbers for it, as the handle gave them by which the file was made (the way in which a
 * join knows the file that it wrote), and a plain file that holds the bytes of the try and nothing else. The
 * folder goes only where it is the very folder that this call made, and only empty, which is the system's own
 * rule for a folder. What stands at a name of the try and is not what this call made stays as it is.
 * A PLACE PASSES ONLY WHERE THE TRY AND THE TAKING AWAY BOTH PASSED. What this call made and could not take away
 * again is named whole in `stays`, and `no` says so: a join must take away what it makes, so such a place is none.
 * No mark is made, read, taken over or taken away by any of this.
 * (Carried out of this file for its tests alone.)
 * @param {string} parent the folder in which the new place would lie @param {number[]} [waits]
 * @returns {{ no: string | null, stays: string[] }} `no`: why the place does not pass, null where it passes;
 * `stays`: what this call made that is still there
 */
export function tryPlace(parent, waits = PATIENCE_MS) {
  const home = path.join(parent, `${NAME}-try-${process.pid}-${randomBytes(4).toString('hex')}`)
  const first = path.join(home, 'a')
  const second = path.join(home, 'b')
  /** What this call made: that alone is ever taken away. */
  const made = { home: false, first: false, second: false }
  /**
   * The folder and the file of the try as the disk itself knows them, by its numbers for the disk and for the
   * file, taken when this call made them; the file's through the very handle by which it was made, and once more
   * through that handle when its bytes lay on the disk: whatever a disk numbers a file by, these are its numbers
   * for the file as it stands when the handle is let go.
   * @type {{ home: any, file: any }}
   */
  const born = { home: null, file: null }
  let no = null
  try {
    // (not made with what lies above it: the system makes it only where nothing stands at the name)
    fs.mkdirSync(home, { mode: 0o700 })
    made.home = true
    born.home = look(home)
    const fd = fs.openSync(first, 'wx', 0o600)
    made.first = true
    try {
      born.file = fs.fstatSync(fd, { bigint: true })
      // (written through to the disk, as the record and the mark of a call are)
      fs.writeSync(fd, TRY_SAYS)
      fs.fsyncSync(fd)
      born.file = fs.fstatSync(fd, { bigint: true })
    } finally {
      fs.closeSync(fd)
    }
    try {
      patient(() => fs.linkSync(first, second), waits)
      made.second = true
    } catch (e) {
      no = `it gives a file no second name there (the system says ${e?.code ?? 'no'} at ${e?.syscall ?? 'link'}; exFAT and FAT32 give none)`
    }
  } catch (e) {
    no = `the system says ${e?.code ?? 'no'} at ${e?.syscall ?? 'a step'} there`
  }
  /** The very thing that this call made, by the disk's own numbers for it (see born). */
  const veryOne = (st, was) => !!st && !!was && st.ino === was.ino && st.dev === was.dev
  /**
   * Still the file of the try: the very file that this call made (both names of the try are names of that one
   * file), a plain file that holds the bytes of the try, or the beginning of them, and nothing else.
   */
  const ofTheTry = (p) => {
    const st = look(p)
    return !!st && st.isFile() && veryOne(st, born.file) && st.size <= BigInt(Buffer.byteLength(TRY_SAYS)) && TRY_SAYS.startsWith(patient(() => fs.readFileSync(p, 'utf8'), waits))
  }
  /** Still the folder of the try: the very folder that this call made. */
  const theHome = () => {
    const st = look(home)
    return !!st && st.isDirectory() && veryOne(st, born.home)
  }
  /** The names in the folder of the try that this call took away: its own two, and no other. */
  const gone = new Set()
  /**
   * The folder goes only empty. On Windows a file that was just taken away can stand in the list of its folder for
   * a moment more, while another program (a scanner, an indexer) still holds it: that moment is waited for, with
   * the tool's patience, as long as the list holds nothing but what this call took away. Anything else in the
   * list is not this call's, and the folder stays at once.
   */
  const emptied = () => {
    for (let i = 0; ; i++) {
      try {
        return patient(() => fs.rmdirSync(home), waits)
      } catch (e) {
        if (e?.code !== 'ENOTEMPTY' || i >= waits.length || fs.readdirSync(home).some((n) => !gone.has(n))) throw e
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waits[i])
      }
    }
  }
  let said = null
  for (const [p, mine, still, away] of /** @type {[string, boolean, () => boolean, () => void][]} */ ([
    [second, made.second, () => ofTheTry(second), () => (patient(() => fs.unlinkSync(second), waits), gone.add(path.basename(second)))],
    [first, made.first, () => ofTheTry(first), () => (patient(() => fs.unlinkSync(first), waits), gone.add(path.basename(first)))],
    [home, made.home, theHome, emptied],
  ])) {
    if (!mine) continue
    try {
      // (what stands at a name of the try and is not what this call made is another's: it stays as it is)
      if (still()) away()
      else if (look(p)) said ??= `what stands at ${p} is no longer what the try made`
    } catch (e) {
      if (e?.code !== 'ENOENT') said ??= `the system says ${e?.code ?? 'no'} at ${e?.syscall ?? 'a step'}`
    }
  }
  // WHAT IS STILL THERE of what this call made is asked last, when all of it was taken away as far as it went
  /** @type {string[]} */
  const stays = []
  for (const [p, mine] of /** @type {[string, boolean][]} */ ([[second, made.second], [first, made.first], [home, made.home]])) {
    if (!mine) continue
    try {
      if (patient(() => look(p), waits)) stays.push(p)
    } catch {
      // what cannot be looked at is not known to be gone
      stays.push(p)
    }
  }
  if (stays.length && no === null) no = `what the try made there could not be taken away again (${said ?? 'it is still there'}), and a join must take away what it makes`
  return { no, stays }
}
/**
 * A REFUSAL OF JOIN OR SUMS WHOSE WAY ON IS ANOTHER FILE FOR --out OR ANOTHER PLACE FOR --scratch NAMES THAT WAY
 * THREE TIMES OVER: in the field way; as a typed value in a field of its own, newOut or newScratch, a whole path;
 * and in its words as one line that can be run as it stands, for one shell, which the words name (see SHELL).
 * THE NEW VALUE LIES WHERE THE CALLER CHOSE. A new file for --out is made out of the path at which the film would
 * have stood (inside the folder, where --out named a folder) and lies in the same folder: <name>.2<ending>. A new
 * place for --scratch lies inside the one that was named. Nothing stands at the new name, and it is tried before
 * it is offered (see tryPlace).
 * WHERE NO PLACE PASSES THE TRY, NONE IS OFFERED: the way on is stop, and the words name what must be changed
 * first. So a disk that gives a file no second name is never named as the way on.
 * THE LINE IS PART OF THE OFFER (from version 1.4.6 on). Where it cannot be written whole for its shell (see
 * SHELL; or the command does not lie beside this library), no place is offered either: the way on is stop, no
 * typed value stands, and the words name what must be changed first. A typed value never stands without its line.
 * No mark is touched by any of this, and no address with a word of access can stand in it: such an address ends
 * every word with code 2 before anything else (see plainAddress).
 * @param {any} e @param {'join' | 'sums'} word @param {any} o the call @param {{ out?: string }} [seen] what the call found out before it ended
 * @param {string} [platform]
 * @returns {any} the same refusal
 */
function withNextLine(e, word, o, seen = {}, platform = o?.platform ?? process.platform) {
  if (!(e instanceof PartsError) || (e.way !== WAY.NEW_OUT && e.way !== WAY.NEW_SCRATCH)) return e
  const out = e.way === WAY.NEW_OUT
  const key = out ? 'out' : 'scratch'
  const field = NEW_VALUE[e.way]
  const add = (said) => {
    try {
      e.message = `${e.message.replace(/\.$/, '')}. ${said}`
    } catch {
      // the refusal stays as it was
    }
    return e
  }
  /** Where the caller chose: the folder of the film, or the scratch place that was named. */
  let chosen = ''
  let value = null
  /** Why no place is offered (null where one is), what the try left behind, and what must be changed first. */
  let no = null
  /** @type {string[]} */
  let stays = []
  let change = `name ${out ? 'an --out' : 'a --scratch'} in a folder that this user may write, on a disk that gives a file a second name (NTFS on Windows)`
  /** @type {{ shell: string, line: string | null, why: string | null, change: string | null }} */
  let next = { shell: '', line: null, why: null, change: null }
  try {
    if (out) {
      // (a refusal with this way on comes only after the path of the film is known)
      if (!seen.out) throw Object.assign(new Error('the path of the film is not known'), { code: 'no', syscall: 'a look' })
      chosen = path.dirname(seen.out)
      value = freeBeside(seen.out)
    } else {
      chosen = o?.scratch ? path.resolve(o.scratch) : os.tmpdir()
      value = freePlace(o?.scratch)
      if (value !== null && platform === 'win32' && path.join(value, SCRATCH_HOME, `${HOST}-${process.pid}00-00000000`, ...OF_A_SCRATCH.inside).length > WIN_GIT_MOST) {
        no = `a place inside it would lie too deep for git on Windows (this tool goes up to ${WIN_GIT_MOST} characters there)`
        change = 'name a --scratch with a shorter path'
      }
    }
    if (value === null) {
      no = 'no free name was found there'
      change = `name ${out ? 'an --out' : 'a --scratch'} in another folder`
    }
    if (no === null) {
      // THE LINE IS PART OF THE OFFER (from version 1.4.6 on): it is written before the place is tried, and where
      // it cannot be written whole for its shell, the place is not tried and not offered
      next = nextLine(word, o, key, /** @type {string} */ (value), platform)
      if (next.line === null) {
        no = `the next line cannot be written whole for ${next.shell}, because ${next.why}`
        change = /** @type {string} */ (next.change)
      } else {
        const tried = tryPlace(chosen, o?.patience)
        no = tried.no
        stays = tried.stays
      }
    }
  } catch (x) {
    no = `the system says ${x?.code ?? 'no'} at ${x?.syscall ?? 'a look'} there`
  }
  if (no !== null) {
    // NONE IS OFFERED: the way is stop, and the words name what must be changed first
    e.way = WAY.STOP
    const left = stays.length ? ` What stands at the names that the call made for its try stays as it is: ${stays.join(', ')}. The tool has no film and no mark there.` : ''
    return add(oneLine(redact(`No other ${out ? 'file for --out' : 'place for --scratch'} is offered in ${chosen}, where the call chose: ${no}.${left} Nothing more is called by itself. This must be changed first: ${change}. Then call the line again`)))
  }
  e.more = { ...e.more, [field]: value }
  // (the line stands last and as it is: no word of it is changed, so that it can be copied whole)
  return add(`${oneLine(redact(`The new value stands in the field ${field}.`))} As one line for ${next.shell}: ${next.line}`)
}
/**
 * The join that holds its mark this moment, by the mark: what a signal that ends the call would leave (see
 * leftBySignal). The mark itself is kept in HELD, as before; nothing in how a mark is made, kept or given back
 * hangs on this table.
 * @type {Map<string, { o: any, out: string }>}
 */
const JOINS_AT_WORK = new Map()
/**
 * WHAT A CALL LEAVES BEHIND THAT A SIGNAL ENDS WHICH IT CAN TAKE (Ctrl+C, SIGTERM, SIGHUP), for its last line
 * (from version 1.4.5 on). Nothing changes by this in how a mark is made, kept or given back: the call ends as
 * before, at once, and what it holds stays. What changes is the word of the exit, which names what the next call
 * will truly need.
 * A JOIN THAT HOLDS ITS MARK leaves the mark beside the target, and what it wrote under <out>.unfinished. No call
 * takes that mark over or takes it away (see takeMark), so the same line would end with code 39: the way on is
 * new-out, with the typed value newOut and the line, as after a hard end.
 * EVERY OTHER CALL leaves nothing that bars the same line: the way on is again. A send leaves its mark in a parts
 * folder that carries the tool's mark, where the next call takes it over; the scratch folder of a call is taken
 * away by its record; the mark of the sweep is held for no longer than one step that no signal can cut in two.
 * @param {string} name the signal @param {string} [platform]
 * @returns {{ error: string, way: string, more: any }}
 */
export function leftBySignal(name, platform = process.platform) {
  for (const [mark, at] of JOINS_AT_WORK) {
    if (!HELD.has(mark)) continue
    const unfinished = `${at.out}.unfinished`
    const e = new PartsError(CODE.BUSY, `the call was ended from outside (${name}) before its work was whole. It leaves its mark ${mark} and what it wrote under ${unfinished}: nothing of that is touched now, and no later call takes the mark over or takes it away. Nothing that origin holds is lost. The same line would end with code ${CODE.BUSY}: the way on is another file for --out, which is joined from the first part`, { mark, unfinished }, WAY.NEW_OUT)
    withNextLine(e, 'join', at.o, { out: at.out }, platform)
    return { error: e.message, way: e.way, more: e.more }
  }
  return { error: `the call was ended from outside (${name}) before its work was whole. It leaves nothing that bars the same line. Nothing that origin holds is lost; call the same line again`, way: WAY.AGAIN, more: {} }
}
/**
 * SUMS, with the way on as a typed value and as one line where it is another place for --scratch (see withNextLine).
 * @param {any} o @returns {Promise<any>}
 */
export async function sums(o) {
  try {
    return await summing(o)
  } catch (e) {
    throw withNextLine(e, 'sums', o)
  }
}
/**
 * JOIN, with the way on as a typed value and as one line where it is another file for --out or another place for
 * --scratch (see withNextLine).
 * @param {any} o @returns {Promise<any>}
 */
export async function join(o) {
  /** @type {{ out?: string }} */
  const seen = {}
  try {
    return await joining(o, seen)
  } catch (e) {
    throw withNextLine(e, 'join', o, seen)
  }
}
