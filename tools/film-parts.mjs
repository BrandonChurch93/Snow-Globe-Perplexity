#!/usr/bin/env node
// FILM PARTS: the finished films go from the PC to the Builder through a branch of the repository, in parts under
// 50 MB, so that no size blocks. Node's built ins and git, nothing else; the same on Windows, macOS and Linux.
// GitHub's numbers and their addresses stand at the head of tools/lib/film-parts.mjs.
//
// On the PC, after the films passed their check (the same line again after any break, and while it answers RUNNING).
// The line gives the author and the last line of every commit itself, so that a PC with no git name stops nothing:
//   node tools/film-parts.mjs send --film C:\render\snow-globe-4k\film --clone C:\render\snow-globe-4k\parts --repo https://github.com/BrandonChurch93/Snow-Globe-Perplexity --branch film/4k-parts --author "Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>" --trailer "Co-authored-by: Perplexity <noreply@perplexity.ai>"
// At the Builder's end, on Linux:
//   node tools/film-parts.mjs sums --repo https://github.com/BrandonChurch93/Snow-Globe-Perplexity --branch film/4k-parts
//   node tools/film-parts.mjs join --repo https://github.com/BrandonChurch93/Snow-Globe-Perplexity --branch film/4k-parts --name "Snow Globe Seasons - With Prompt - 3840x2160.mp4" --out /data/with-prompt.mp4
// The pushes for a size alone, no file made:
//   node tools/film-parts.mjs plan --bytes 8589934592
//
// Every word ends with one line of JSON on its output. A failure says why in one line on the error output and ends
// with a code of its own (the list: CODE in tools/lib/film-parts.mjs). Nothing here waits for a key or a window.
// The field way of that line says what the caller does next, as one word out of a closed list (WAY in the library).
import fs from 'node:fs'
import * as P from './lib/film-parts.mjs'

// The PC's line, as the help prints it. It names the author and the last line of the commits itself.
const PC_LINE = String.raw`node tools/film-parts.mjs send --film C:\render\snow-globe-4k\film --clone C:\render\snow-globe-4k\parts --repo https://github.com/BrandonChurch93/Snow-Globe-Perplexity --branch film/4k-parts --author "Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>" --trailer "Co-authored-by: Perplexity <noreply@perplexity.ai>"`

const USAGE = `film-parts ${P.VERSION}: films through a branch, in parts under 50 MB

  send  --film <render checkout> --clone <parts folder> --branch <name> [--repo <address>]
        [--part-bytes <n>] [--push-bytes <n>] [--tries <n>] [--wait <seconds>] [--gap <seconds>] [--minutes <n>]
        [--author "Name <mail>"] [--trailer "<line>"] [--pin <40 hex>] [--names "<file name>/<file name>"]
        The PC's word. Wants the PASS of "node tools/handoff.mjs pin --expect <pin>" in --film and the sums of
        out/work/handoff/check.json there. Makes --clone itself, with its mark ${P.NAME}.json, and goes on only
        in a folder that carries that mark and holds nothing but the tool's own: any other folder that is there
        (a checkout, a bare git folder, a folder with files) is refused with code 2 and not touched. Cuts every film
        of that record into parts of ${P.PART_BYTES} bytes. One push carries at most ${P.PUSH_BYTES} bytes of parts and is tried ${P.TRIES} times
        (waits of ${P.WAIT_SECONDS}, ${P.WAIT_SECONDS * 3}, ${P.WAIT_SECONDS * 9} s), then with half as many parts, down to one. Pushes start at least ${P.GAP_SECONDS} s
        apart (GitHub: at most 6 pushes a minute). Every call goes on from what origin holds. A call has ${P.MINUTES}
        minutes (--minutes): it ends by itself with RUNNING (code 3) when no further part fits into them, and at
        their end it is ended wherever it stands, with every program it started. It looks that they are gone
        for at most ${(P.END_MS + P.SEEN_MS) / 1000} s, and where it did not see that, its line says so: RUNNING if it had sent something,
        else code 15. Call the same line again. --minutes 0 lets one call run to the end.
        Without --repo the origin of --film is taken.
        The room: before the first call, run plan on the sizes of the two real films, and keep free on the
        disk of the parts folder what its line "room" prints for the sending end:
          node tools/film-parts.mjs plan --bytes <bytes of the one film>,<bytes of the other>
        That is a planning number and no ceiling: a git folder that a hard end left and that the system does
        not let go counts as used room until it is gone. The tool looks at the free room itself, before the
        head of the branch is fetched and again before every cut. Where there is too little, it ends with
        code 13 before it cuts or sends anything more, and its line names what is free and what it needs.
        Make room and call the same line again. Where the free room cannot be read, it ends with code 13 too.
        It writes only on a branch that it made itself: the branch must hold its two base files with its own
        bytes, a manifest of its format, and nothing but parts that this manifest names. Anything else there (a
        file under parts/ that it did not put there, another vercel.json, a link, another repository hung in)
        ends the call with code 24, and nothing on origin is rewritten or removed.
        The address is https or ssh, or a folder of this machine. Another way (http, git, a helper named in
        the address) and an address with a name or a word of access inside it end every word with code 2
        before git is called with it; git itself is told to take no other way either.
        Before origin is reached, and again before every push, git is asked where it would really go. A
        setting of the machine that turns the named address into another place, or names a second place
        beside it, ends the call with code 40 and a line that names both. Nothing is pushed to a place
        that was not named.
        No hook runs in a git folder of this tool, whatever the machine or the user has set, in any word:
        every call of git there is given an empty folder of the call's own as its folder of hooks, by its
        whole path, and every hook that a setting defines by itself is switched off on every call of git.
        No setting of the user or of the machine is changed for it.
        While it works, the file ${P.NAME}.at-work in the parts folder names the call, by the number of its
        process and the hour at which that process began: a second send in the same parts folder ends with
        code 39 before it changes anything there. The mark of a call that was ended hard is taken over by the
        next call, also when the system has given the number of that call to another program: that program
        began at another hour. One case is left: a mark whose hour cannot be compared (a version before
        1.4.1 wrote it, or the hour of a process cannot be read on this machine) and whose number lives
        stays closed (code 39). The same line with a new --clone goes on from what the branch holds, and no
        part is sent twice.
        The hour is read from the system: on Linux from /proc, on Windows by the system's own PowerShell,
        which the tool starts by its whole path and with no window, on macOS by /bin/ps. That is one start
        in a call, and at most one more for every mark or record it finds that names a number that lives.
        On Windows the PowerShell that the tool starts to read the hour of a process writes one small file
        of its own anew at each start: StartupProfileData-NonInteractive in the folder
        AppData\\Local\\Microsoft\\Windows\\PowerShell of the user's own folder, a file of PowerShell's that
        PowerShell writes whoever starts it, and no file of this tool.
        Measured on a hosted Windows machine, which is not the PC: that file had 64 bytes and lay there
        before; in an empty folder that a test named as the user's own, PowerShell made two folders
        (AppData and AppData\\Roaming) and no file.
        The tool itself writes nothing outside its own folders: the parts folder, its folder
        ${P.SCRATCH_HOME} there or in the scratch place, and for a join the target and the names
        beside it that begin with <path>.unfinished. A folder that a call names for these and that is not
        there is made.
        That mark and the mark of the parts folder are written through to the disk before the work they
        guard begins: under another name first, then given their name as a second name for the same file,
        which the system gives only where nothing stands. So a file that came to the name of a mark
        meanwhile is never written over: it stays as it is, and the call ends with a code. The first name
        is taken away right after; for that moment, and after a hard end in it, one file stands under both.
        A disk that gives a file no second name (exFAT and FAT32 give none, NTFS gives one) can hold no
        parts folder: the call ends with code 42 before anything is sent, and nothing of it stays there.
        The disk must be changed first, which no call does by itself (way: stop): name a parts folder on a
        disk that gives second names, NTFS on Windows.
        What a hard end leaves under that other name (<name>.<process>-<8 hex>.new) is taken away by a
        later call only when it holds what the tool writes there, whole: the mark of the parts folder, or
        the line of a call with the number that the name says. Any other file under such a name is never
        taken away, also one without a byte. In a parts folder that carries the mark it stops nothing. A
        folder without the mark that holds one is refused with code 2: name a new folder then.
        An empty file at the name of a mark of a call at work, or of the right beside it (.taking), is a
        mark in the making. For 10 s a call that finds it ends with code 39. After that it is taken for
        what a hard end left, and the call takes it over, in one place only: inside a parts folder that
        carries the mark. Everywhere else a name, no bytes and an age prove no owner: the file stays as it
        is and the call ends with a code and the way on (join: see there).
        From version 1.4.4 on the same holds for every mark that a hard end left, also one that names its
        call: it is taken over inside a parts folder that carries the mark, and nowhere else.
        Where the same line cannot go on by itself, its last words say what the caller does then by itself:
        a new folder with --clone, from where the sending goes on from what the branch holds (way: new-clone).
        Every call works in a git folder of its own, in ${P.SCRATCH_HOME} in the parts folder, with a record
        beside it. It goes when the call ends. After a hard end (the window closed, the power gone, the whole
        tree ended) it stays, with whatever git left half done in it: a lock, a half pack, the parts of one
        push. No later call works there. The next call takes it away by its record at its start, and the
        same line goes on with no act by hand. One that the system does not let go stays and goes later.
        The tool takes no lock of git's away to go on in a folder. A lock that stands in the git folder of a
        call before its fetch is named with code 39; the same line again works in a new folder.
        For the handoff of version 1.4 name a clean parts folder, one that is not there yet or an empty one,
        and let no sender of an older version work in the same folder.
        A parts folder of a version before 1.4.0 holds one git folder for all calls (.git). It is left as it
        is and is not used any more.
        On Windows git works only so deep: a parts folder or a scratch place whose deepest git folder would pass
        ${P.WIN_GIT_MOST} characters, and a render checkout deeper than ${P.WIN_START_MOST}, end the call with code 2 before git is called.
        The record and every film it names must really lie in --film, with every link followed (code 11).
        --pin names the render commit and --names the films that were asked for (more than one divided by /):
        a record of another pin or of other films ends the call with code 11 before the pin check is begun.
        The commits are by --author and end with --trailer. Without --author they are by the git name of the
        parts folder (the machine's own), and where there is none by "${P.NAME} <${P.NAME}@users.noreply.github.com>".
        The PC's line gives both, so that a PC with no git name stops nothing (one line):
          ${PC_LINE}
  join  --repo <address or folder> --branch <name> --name "<file name>" --out <path>
        [--manifest-sha256 <64 hex>] [--scratch <folder>] [--unfinished] [--keep-scratch]
        Fetches the parts one at a time, proves each against the manifest, writes it onto the end of
        <path>.unfinished and gives the file its name when size and SHA-256 are proven from the disk.
        <path>.unfinished.json beside it says which film that unfinished file is. A file at one of these names
        that this tool did not make for this film, a link there, or a file with a second name is never cut,
        written or removed: the call ends with code 36.
        While it works, <path>.unfinished.lock names it: a second join of the same target ends with code 39 and
        touches nothing. A call that ends by itself gives the mark back, and the same line goes on behind the
        last proven part.
        After a hard end (the power gone, the window closed, the whole tree ended) the same line does not go
        on: the promise of earlier versions that it does is taken back. The mark stays, and from version
        1.4.4 on no call takes it over or takes it away: it lies beside the target and in no folder of this
        tool, and another's file that came to its name in that moment would be lost with it. The same line
        ends with code 39 then (way: new-out). Its words name what was left and where, say that nothing of it
        was touched, and give the way on as one line that can be run as it stands: the same call with another
        file for --out, which is joined from the first part. What the ended call wrote stays under
        <path>.unfinished and takes room. Its scratch folder is taken away by its record.
        An empty file at the name of that mark or of the right beside it (.taking) is a mark in the making
        for 10 s (code 39, way: wait). After that nobody can tell whose it is: it is never taken over and
        stays as it is. The call ends with code 36 (way: new-out), and another file for --out is joined from
        the first part. Such a file at the mark of the tool's folder in the scratch place (sweep.lock) ends
        join and sums with code 42, and a mark that a hard end left there ends them with code 39 (way:
        new-scratch for both): another place for --scratch goes on, and the words give that line whole too.
        The scratch place is --scratch, or the system's own folder for such files. The tool works there in a
        folder of its own, ${P.SCRATCH_HOME}, where every call has a folder and a record that names
        it. By that record the folder that a hard end left is taken away; one without a record is left alone.
        Room must be free there before anything is fetched, and room for one part beside it after that
        (code 13, with the numbers in its line); plan prints what the joining end needs, as a planning
        number. What a branch brings before its manifest is known has bounds of its own
        (${P.TIP_MOST} bytes for its head, ${P.SMALL_MOST} for a small file such as the manifest): a branch past them
        is no sending of this tool (code 30), and the fetch is ended there. A bound is where a fetch is ended,
        not the last byte that arrives: what the far end sends until the end has taken hold comes on top and
        is removed with the rest. That is little where one signal ends git with all it started, and more on
        Windows, where taskkill has to be started first. The folder is looked at many times a second for
        that; a fetch that has run to its end between two looks is refused and removed in the same way,
        and its line says that it had ended by then.
        git is asked where it would really fetch from, as send asks it (code 40). A setting of the machine
        that lets git fetch missing files by itself in every folder (remote.<name>.promisor) ends the call
        with code 40 too, before anything is fetched.
        --manifest-sha256 names the sending that was handed over, by the manifestSha256 of send's last line:
        a branch that holds another manifest, however whole, ends the call with code 30 before a part is fetched.
  sums  --repo <address or folder> --branch <name> [--manifest-sha256 <64 hex>] [--scratch <folder>]
        [--unfinished] [--keep-scratch]
        The same proofs with nothing joined and nothing kept.
  plan  --bytes <size>[,<size>...] [--part-bytes <n>] [--push-bytes <n>]
        The parts and the pushes for sizes alone.

Codes: 0 done, 2 a switch is wrong, 3 RUNNING, 10 pin check not passed, 11 check.json missing or of another shape,
12 a film differs from check.json, 13 too little room, 14 a film changed while it was read,
15 the minutes were over before a push reached its end, 20 no access,
21 a push kept failing, 22 origin refused by a rule, 23 the branch moved, 24 the branch holds what the tool did not put there,
30 manifest wrong, 31 no finished mark yet, 32 part missing, 33 part too many, 34 part wrong, 35 whole file wrong,
36 the target is there already, 37 no file of that name, 38 no such branch,
39 another join is at work on the target, or a hard end left the mark of one beside it, or another send is at
work in the parts folder, or git's own lock stands in the git folder of a call before its fetch,
40 git missing or failed, or a setting of the machine sends git elsewhere than the call named,
41 fetch failed, 42 the system refused a step on the disk, or the disk gives a file no second name,
43 origin hands out no branch without its files, or no part by itself (no part was fetched).

The way on. The last line of JSON of send, join, sums and plan carries the field way at every end, good or not:
what the caller does next, as one word out of this closed list. A program reads the field and never the words.
${P.WAY_LIST.map((w) => `  ${w.padEnd(12)} ${P.WAY_SAYS[w]}`).join('\n')}
The way matches the remedy: again stands only where the unchanged line can pass by itself. Where something must
be changed first (a path, a right, a disk, a setting), the way is stop and the words in error name it.
Where the way is new-out or new-scratch, the last line carries the new value as a field of its own, ${P.NEW_VALUE[P.WAY.NEW_OUT]} or
${P.NEW_VALUE[P.WAY.NEW_SCRATCH]}, a whole path, and the words of join and sums give the next line whole after "As one line for
<shell>:". The line is written for PowerShell on Windows and for sh elsewhere (for bash where a value holds a
sign that cannot be seen), and the words name the shell. The new file lies in the folder of the film (inside
--out, where that names a folder), the new place inside --scratch: the way on never leaves the folder that the
call chose. A new place is tried before it is offered: in a folder of the try's own, which this call makes
there (film-parts-try-<process>-<8 hex>), a file of some bytes is written and given a second name, and all of
it is taken away again. Only what this call made is taken away. Where the try or the taking away does not pass,
as on a disk that gives a file no second name, no place is offered and the way is stop; what stays is named.
A name is free only where the disk itself finds nothing at it and at the names that a join lays beside it, and
where no name of the folder is the same without regard to the case of its letters.
The line is part of the offer: where it cannot be written whole, no place is offered and the way is stop. Every
name that Windows can give a file has a line, but one with half of a two-part sign alone, which no line can
carry; a value with a double quote or a sign below the blank has none.
No word of access comes that far: an address with one in --repo, and any other value that reads as an address
with a name inside it, ends the call with code 2 before anything else, unshown. What the tool does not know (a
word, a switch, what stands where a number belongs) is never said again, in the words or in the last line: the
field word carries one of the tool's own words, or null.
A call that a signal ends which it can take (Ctrl+C, SIGTERM) says in a last line, with code 128 + the signal,
what it leaves: a join that holds its mark leaves the mark and what it wrote, and the way on is another file
(way: new-out, with ${P.NEW_VALUE[P.WAY.NEW_OUT]}); every other call leaves nothing that bars the same line (way: again).
help and --version, asked for by name, are answers and carry no JSON: they print their page and no line of JSON.
A call without a word is a refusal: the page, then code 2 and the last line of JSON with way stop.
A call that is ended hard prints nothing: the same line again is the way then, and its answer names the next.

Every word ends with one line of JSON on its output. A folder of the call's own that the system did not let
go is named there in leftBehind, with a sentence in note or on the error output. The answer and its code stay
what they were, with one exception: the folder of a fetched part that stays ends join and sums with code 42
before a further part is fetched beside it.`

const WORDS = {
  send: { film: 'text', clone: 'text', repo: 'text', branch: 'text', 'part-bytes': 'count', 'push-bytes': 'count', tries: 'count', wait: 'count', gap: 'count', minutes: 'count', author: 'text', trailer: 'text', pin: 'text', names: 'text' },
  join: { repo: 'text', branch: 'text', name: 'text', out: 'text', 'manifest-sha256': 'text', scratch: 'text', unfinished: 'flag', 'keep-scratch': 'flag' },
  sums: { repo: 'text', branch: 'text', 'manifest-sha256': 'text', scratch: 'text', unfinished: 'flag', 'keep-scratch': 'flag' },
  plan: { bytes: 'list', 'part-bytes': 'count', 'push-bytes': 'count' },
}
const WANTED = { send: ['film', 'clone', 'branch'], join: ['repo', 'branch', 'name', 'out'], sums: ['repo', 'branch'], plan: ['bytes'] }

/**
 * The switches of a word. A switch the word does not know ends the call: nothing is guessed.
 * WHAT THE TOOL DOES NOT KNOW IS NOT SAID AGAIN (from version 1.4.6 on): the words of a refusal here name the
 * tool's own words and switches and the place at which something else stood, and never what stood there. So
 * nothing that was written by mistake, be it a word of access, stands in the error or in the last line of JSON.
 */
function read(word, args) {
  const known = WORDS[word]
  const o = {}
  const usage = (line) => {
    throw new P.PartsError(P.CODE.USAGE, `${line}. The words and their switches: node tools/film-parts.mjs help`)
  }
  const count = (key, text) => {
    if (!/^[0-9]{1,15}$/.test(text ?? '')) usage(`--${key} wants a whole number of at most 15 digits; what stood there is not shown`)
    return Number(text)
  }
  for (let i = 0; i < args.length; i++) {
    const key = args[i].startsWith('--') ? args[i].slice(2) : null
    if (!key || !Object.hasOwn(known, key)) usage(`${word} does not know what stands at place ${i + 1} after the word, which is not shown; its switches are ${Object.keys(known).map((k) => `--${k}`).join(', ')}`)
    if (key in o) usage(`--${key} stands twice`)
    if (known[key] === 'flag') {
      o[key] = true
      continue
    }
    const value = args[++i]
    if (value === undefined) usage(`--${key} wants a value`)
    // (no value but that of --repo may read as an address with a name inside it: the library says so of every
    // value it is handed, and the command says it here of one that it cuts apart before the library sees it)
    if (key !== 'repo' && P.redact(value) !== value) throw new P.PartsError(P.CODE.USAGE, P.notShown(key))
    o[key] = known[key] === 'count' ? count(key, value) : known[key] === 'list' ? value.split(',').map((v) => count(key, v.trim())) : value
  }
  for (const key of WANTED[word]) if (o[key] === undefined) usage(`${word} wants --${key}`)
  return o
}

const say = (line) => process.stdout.write(`${line}\n`)
/**
 * The word of the call as the last line of JSON names it: one of the tool's own words, or null. Anything else
 * that was written in its place is not shown at all (from version 1.4.6 on), so that nothing the tool does not
 * know stands anywhere in the last line.
 */
const shown = (word) => (typeof word === 'string' && Object.hasOwn(WORDS, word) ? word : null)
// A call that is ended from outside takes with it what it started: git runs in a group of its own (run, in the
// library), which a key press at the terminal does not reach by itself. On Windows the library waits here until
// taskkill has ended git with all that git started, and the tool goes after that (endAll, in the library).
// It says so in a last line of JSON of its own, written at once by the system's write. THE WORD OF THAT EXIT NAMES
// WHAT THE NEXT CALL WILL TRULY NEED (from version 1.4.5 on): a join that holds its mark leaves the mark, which no
// call takes over, so its way on is another file for --out, with the typed value; every other call leaves nothing
// that bars the same line, and its way on is the same line again (leftBySignal, in the library). Nothing changes
// by that in how a mark is made, kept or given back. (A call that is ended hard, with no signal that it can take,
// prints nothing.)
for (const [name, n] of [['SIGINT', 2], ['SIGTERM', 15], ['SIGHUP', 1]])
  process.on(name, () => {
    P.endAll()
    let left
    try {
      left = P.leftBySignal(name)
    } catch {
      // what is not certain stays closed: nothing is called again by itself on a guess
      left = { error: `the call was ended from outside (${name}) before its work was whole, and what it leaves could not be read. Look at the folder before the line is called again`, way: P.WAY.STOP, more: {} }
    }
    try {
      fs.writeSync(1, `${JSON.stringify({ tool: P.NAME, version: P.VERSION, word: shown(process.argv[2]), ...left.more, ok: false, code: 128 + n, error: left.error, way: left.way })}\n`)
    } catch {
      // the output is gone or takes nothing this moment: the code says it alone
    }
    process.exit(128 + n)
  })
// a reader that stops reading early ends nothing here
process.stdout.on('error', () => {})

async function main() {
  const [word, ...args] = process.argv.slice(2)
  if (word === 'help' || word === '--help' || word === '-h') {
    say(USAGE)
    return P.CODE.DONE
  }
  if (!word) {
    // A CALL WITHOUT A WORD IS A REFUSAL (from version 1.4.5 on): the page as before, then one line on the error
    // output and the last line of JSON, with the way on at stop. Help that is asked for by name is an answer.
    say(USAGE)
    const error = 'film-parts was called without a word, and nothing was done; its words are send, join, sums, plan and help'
    process.stderr.write(`film-parts: ${error}\n`)
    say(JSON.stringify({ tool: P.NAME, version: P.VERSION, word: null, ok: false, code: P.CODE.USAGE, error, way: P.WAY.STOP }))
    return P.CODE.USAGE
  }
  if (word === '--version') {
    say(P.VERSION)
    return P.CODE.DONE
  }
  try {
    // (a word of the tool is one of its own list, and nothing that every object carries by itself)
    // (what stood in the place of the word is not said again: see read)
    if (!Object.hasOwn(WORDS, word)) throw new P.PartsError(P.CODE.USAGE, 'film-parts was called with a word that is none of its own, and nothing was done; what stood there is not shown. Its words are send, join, sums, plan and help')
    const o = read(word, args)
    let r
    if (word === 'send') r = await P.send({ film: o.film, clone: o.clone, repo: o.repo, branch: o.branch, partBytes: o['part-bytes'], pushBytes: o['push-bytes'], tries: o.tries, wait: o.wait, gap: o.gap, minutes: o.minutes, author: o.author, trailer: o.trailer, pin: o.pin, names: o.names === undefined ? undefined : o.names.split('/'), log: say })
    if (word === 'join') r = await P.join({ repo: o.repo, branch: o.branch, name: o.name, out: o.out, manifestSha256: o['manifest-sha256'], scratch: o.scratch, unfinished: o.unfinished, keepScratch: o['keep-scratch'] })
    if (word === 'sums') r = await P.sums({ repo: o.repo, branch: o.branch, manifestSha256: o['manifest-sha256'], scratch: o.scratch, unfinished: o.unfinished, keepScratch: o['keep-scratch'] })
    if (word === 'plan') {
      r = P.plan({ bytes: o.bytes, partBytes: o['part-bytes'], pushBytes: o['push-bytes'] })
      for (const f of r.files) say(`file ${f.file}: ${f.bytes} bytes, ${f.parts} parts of ${f.partBytes}, the last of ${f.lastBytes}`)
      for (const p of r.pushes) say(`push ${p.push}: ${p.what}, ${p.parts} ${p.parts === 1 ? 'part' : 'parts'}, ${p.bytes} bytes`)
      say(`room: ${r.roomSendBytes} bytes in the parts folder of the sending end, ${r.roomJoinBytes} bytes at the joining end (the largest file, one part, ${P.ROOM_MARGIN} beside)`)
    }
    say(JSON.stringify({ ...r, way: P.wayOfAnswer(r) }))
    if (r.state === 'RUNNING') return P.CODE.RUNNING
    if (r.state === 'UNDER WAY') {
      process.stderr.write(`film-parts: the sending is under way: ${r.partsProven} of ${r.parts} parts are there and proven\n`)
      return P.CODE.UNFINISHED
    }
    return P.CODE.DONE
  } catch (e) {
    const known = e instanceof P.PartsError
    // an error of the tool itself is one line too; where it arose stands in the last line of JSON, not on the error output
    const error = known ? e.message : `an error of the tool itself: ${P.redact(String(e?.message ?? e)).replace(/\s+/g, ' ')}. Nothing that origin holds is lost. Whether the same line would end otherwise is not known, so nothing more is called by itself: hand on the last line of the output`
    process.stderr.write(`film-parts: ${error}\n`)
    const where = known ? {} : { where: P.redact(String(e?.stack ?? '')).split('\n').slice(1, 9).map((l) => l.trim()) }
    say(JSON.stringify({ tool: P.NAME, version: P.VERSION, word: shown(word), ...(known ? e.more : {}), ok: false, code: known ? e.code : P.CODE.ERROR, error, ...where, way: known ? e.way : P.WAY_OF_CODE[P.CODE.ERROR] }))
    return known ? e.code : P.CODE.ERROR
  }
}

main().then((code) => {
  process.exitCode = code
})
