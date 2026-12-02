# The channel's tool: what it is held to

Three files and no others: `tools/relay.mjs` (the command), `tools/lib/relay.mjs` (the rules and the git lines), `tests/relay.test.ts`.
Node built ins only (`node:fs`, `node:path`, `node:child_process`): no dependency, and one import from another file of the repository (`keepAwake`, see `wait`), so that it runs in a checkout that has no `node_modules`. `tests/relay-imports.test.ts` holds that for the tool, the first doctor and every file they reach. It runs on Windows (Windows PowerShell 5.1 starts it), on macOS and on Linux, with Node 20 or newer.
The texts it lays into the channel are `tools/relay/README.md` and `tools/relay/KICKOFF.md`. This page fixes the grammar, the exported names and every command line, and it says what the tool does so that neither side is ever blocked by the channel.

## The channel

An orphan branch (the real one is `relay/4k`). Its tree holds nothing but:

- `relay/README.md`, `relay/KICKOFF.md`
- `relay/from-builder.md`: the Builder alone writes it. First line `# From the Builder to Claude Code on the render PC`
- `relay/from-pc.md`: Claude Code alone writes it. First line `# From Claude Code on the render PC to the Builder`
- `relay/files/`: copies sent with an entry, each of at most 2,000,000 bytes, named after the entry that sent them: `BUILDER-N-<name>` and `PC-N-<name>`. The folder comes with the first file.
- `vercel.json`, whose bytes are exactly `{"git":{"deploymentEnabled":false}}` and one line feed

Each side changes its own log and adds files under its own names alone, so a merge never collides. Entries are added at the end and never changed.

## The grammar of an entry

Lines are split at `\r?\n`; spaces at the end of a line do not count.

- Head: `## BUILDER N, <time>` or `## PC N, <time>`. By `^## (BUILDER|PC) ([1-9][0-9]*)(,.*)?$`. The tool writes the time as `1:34 PM Mountain, December 2` (time zone `America/Boise`).
- End: `END OF ENTRY N`. By `^END OF ENTRY ([1-9][0-9]*)$`.
- WHOLE: a head, then its end line with the same N before any other head. The body is what stands between them, without the empty lines at its two ends.
- HALF WRITTEN: the last head of the file has no end line yet. It is not acted on, not printed as an entry and not counted. `open` names it.
- BROKEN: a head that is followed by another head before its end, or an end line with no head or with another number. Never acted on; named in `faults`.
- IN ORDER: a whole entry whose N is one more than the N of the whole entry in order before it; the first is 1. A whole entry with any other number (a gap, a number twice, a lower number) is OUT OF ORDER: not acted on, named in `faults`, and the count goes on from the last entry in order.
- A head of the other side's kind in a log (a `## PC` head in the Builder's log) is BROKEN.

Control lines stand in the body of a Builder entry, each on a line of its own, and are that line whole after trimming:

| line | control |
| --- | --- |
| `STOP` | `{ kind: 'stop' }` |
| `GO <step>` with step by `[a-z][a-z0-9-]*` | `{ kind: 'go', step }` |
| `TOOL COMMIT <40 hex>` | `{ kind: 'commit', role: 'tool', sha }` |
| `RENDER PIN <40 hex>` | `{ kind: 'commit', role: 'render', sha }` |
| `SEND TOOLS <40 hex>` | `{ kind: 'commit', role: 'send', sha }` |
| `THE JOB IS DONE` | `{ kind: 'done' }` |

Hex is lower case, 40 characters exactly. A line in a whole Builder entry in order that begins with a control's own words (`STOP`, `GO`, `TOOL COMMIT`, `RENDER PIN`, `SEND TOOLS`, `THE JOB IS DONE`) and is not that control whole, like `RENDER PIN abc` or `STOP now`, is no control and is named in `faults`; its entry stays whole and in order.
Controls count only in entries that are whole and in order, with one exception: a `STOP` counts in every whole entry, also one out of order. A `STOP` in a half written entry does not count.
A `STOP` is lifted by a `GO <step>`, for that step alone, in a whole entry in order that stands later in the file. The entry is the unit: a `GO` in the entry that holds the `STOP` lifts nothing and answers nothing.

What the reader names, the writer does not send. `builder-say` refuses an entry with a line that is meant as a control and is none, so that the PC never waits on a control that was mistyped here: a line that begins with a control's own words and is not that control whole, and a line that is a control once its marks are taken off or its letters are made capitals (`- STOP`, `` `STOP` ``, `**STOP**`, `stop`, `Go render`, `THE JOB IS DONE.`, `> TOOL COMMIT <40 hex>`). A control that stands inside a sentence is a sentence and is sent.

## What `tools/lib/relay.mjs` exports

Pure, no file and no git:

- `HEADS = { builder: '# From the Builder to Claude Code on the render PC', pc: '# From Claude Code on the render PC to the Builder' }`
- `VERCEL_JSON = '{"git":{"deploymentEnabled":false}}\n'`
- `MAX_FILE_BYTES = 2000000`
- `PLACEHOLDERS = ['REPO', 'RELAY_BRANCH', 'RENDER_BRANCH', 'PARTS_BRANCH', 'TOOL_COMMIT']`
- `parseLog(text, who)` with who `'builder'` or `'pc'`. Returns `{ entries, open, faults }`. `entries`: every whole entry in the order of the file, each `{ who, n, time, head, body, line, end, lines, index, inOrder, controls }` (`line` is the head's line from 1, `end` the line of its end line, `lines` the file's own lines from the head to the end line, `index` its place among the whole entries from 0, `controls` is `[]` for the PC's log). `open`: `{ n, line }` or `null`. `faults`: `[{ line, n, why }]` in the order of their lines, `why` one sentence that ends with a full stop and holds the line it is about in double quotes where it is about one line.
- `controlsOf(body)` returns the controls of a body in their order; `controlLine(control)` returns the line a control is written as.
- `builderState(text)` returns `{ last, entries, stop, go, commits, done, open, faults }`. `last`: the N of the last whole entry in order, 0 if none. `entries`: the whole entries in order. `stop`: `{ n, index }` of the newest whole entry that holds `STOP`, or `null`. `go`: an object, step to `{ n, index }` of the newest entry in order that holds `GO <step>`. `commits`: `{ tool, render, send }`, each `{ sha, n }` of the newest entry in order that names it, or `null`. `done`: the N of the entry in order that holds `THE JOB IS DONE`, or `null`.
- `stoppedFor(state, step)` returns `{ n }` when a `STOP` stands that no later `GO <step>` lifts, else `null`.
- `answered(state, step, afterN)` returns the N of the newest entry in order with N above `afterN` that holds `GO <step>` and is not followed by a `STOP`, else `null`.
- `mountainTime(date = new Date())` returns the time as written in a head.
- `formatEntry({ who, n, time, body })` returns the text that is added: an empty line, the head, an empty line, the body without empty lines at its ends, an empty line, the end line, a line feed.
- `nextNumber(text, who)` returns `last + 1`.
- `bodyProblem(body)` returns one sentence when the body is empty, holds a byte of the value 0, or holds a line that reads as a head or an end of an entry; else `null`.
- `fill(template, values)` puts `values[NAME]` for every `{{NAME}}`; it throws when a `{{...}}` is left or a value of `PLACEHOLDERS` is missing.

With files and git. Git is started with `spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' } })`, never through a shell; so git never asks for a sign in, on a terminal or in a window, and a push that has no access fails within its time and is named. Where the tool prints git's words they are one line, and a name and password inside an address (`://name:word@`) are cut out of it.

- `git(cwd, args, { timeout = 120000 } = {})` returns `{ code, out, err }`; `code` is 124 when git gave no answer in its time and 127 when git could not be started. A git line that fails because a lock stands (`'<path>.lock': File exists`) is run again, up to 5 times, 0.7 s apart. A lock inside the clone's `.git` that is older than 60 seconds was left by a git that was stopped: the tool removes it and runs the line again. A younger lock is never touched. Every line the tool prints goes to stdout, none to stderr, so that Windows PowerShell shows no red text of its own.
- `branchOf(clone)` returns the branch the clone stands on, `''` when it stands on none.
- `channelProblem(clone)` returns one sentence when the folder is no clone of the channel (no `.git`, a log that is missing, no branch), else `null`.
- `pull(clone, who)` runs `git fetch --quiet origin <branch>` and then, with the `-c` lines of the side `who` (see "Who commits"), `git merge --ff --quiet --no-edit -m "Merge the other side of the channel" FETCH_HEAD`, on the Builder's side with a second `-m "Co-authored-by: Perplexity <noreply@perplexity.ai>"`. It returns `{ ok, err }`, `err` being `null` when `ok`. A merge that is a fast forward makes no commit, whatever the machine's git is set to; one that is none makes a merge commit of that side, so a machine on which git knows no name can still pull. Never `git pull`, never a rebase. A merge that fails half way is taken back with `git merge --abort`. `who` is the side whose word runs: `'builder'` for `builder-say` and `pc-read`, `'pc'` for `pc-say`, `wait` and `builder-read`.
- `say({ clone, who, text, files = [], now = new Date(), tries = 5 })`, in this order:
  1. It refuses, with nothing pulled and nothing written: a folder that is no clone of the channel; a body by `bodyProblem`; on the Builder's side a line that is meant as a control and is none; a file that is not there or over `MAX_FILE_BYTES`; two files of one entry with the same name.
  2. It pulls, and goes on when that pull fails (no network): the entry is added and committed all the same.
  3. It adds the entry to the side's log in the log's own line ends (CR LF when the log holds CR LF), with an empty line before the head, also when the log ends without a line feed.
  4. It copies each file to `relay/files/<BUILDER or PC>-<N>-<name>`, where name is the file's own name with every character outside `[A-Za-z0-9._-]` made a `-` and the dots at its end cut. N belongs to one entry of one side, so a name is never taken by other bytes of another entry, and two reports named alike never block each other.
  5. It commits with `git add -- <the log and those files>` and `git commit -- <the same paths>`: nothing else that lies in the clone or is staged there gets into the commit, so a large file that strays into the clone cannot block every later push. When git refuses the commit (a hook, a full disk), the log is put back as it was, the copies are removed, the paths are taken out of the index with `git reset --quiet -- <paths>`, and the word refuses: the same entry then goes through with the same number.
  6. It pushes with `git push --quiet origin HEAD:refs/heads/<branch>`. After a push that fails it pulls (a merge, never a rebase, never a force) and pushes again, up to `tries` pushes, with 1.5 s between when the pull brought nothing new; it stops trying when that pull fails too, because origin is away. The commit is kept although the push fails: it goes up with the next push, of any word.
  It returns `{ n, head, pushed, tries, error, files }`. Refused: `{ n: null, head: null, pushed: false, tries: 0, error: <one sentence>, files: [] }`. Else `n` is the entry's number, `head` the clone's head when the word ends (after a merge that is the merge, and it holds the entry), `tries` the count of pushes, `error` `null` when pushed and git's words when not, `files` the paths of the copies in the channel.
- `readAfter({ clone, who, after })`: `who` is the log that is read, and the pull is by the other side. After a pull that went through it pushes what the clone holds and origin has not, an entry that was `NOT PUSHED` before. Returns `{ entries, open, faults, pulled, error, unsent }` with the whole entries in order numbered above `after`, the half written entry and the faults that stand after entry `after` in the file, `pulled` true or false, in `error` git's words of a failed pull, and in `unsent` `null` or git's words when that push failed.
- `waitForBuilder({ clone, after, seconds = 540, every = 60, aliveMinutes = 30, now = () => Date.now(), sleep })` returns `{ code, lines, from, to, entries, stops }`: the exit code and the printed lines of `wait` without its `AWAKE:` line, the numbers of the last line (0 and 0 when it waits), the new entries in order, and the numbers of the printed entries that hold `STOP`.
- `keepAwake(pid = process.pid)` returns a promise of `{ how, pid, stop }`: see `wait`.
- `makeChannel({ repoDir, tool, repo, branch, renderBranch, partsBranch, dir, push = false })` returns `{ ok, head, pushed, branch, dir, error }`: `head` is the first commit, `null` when none was made; `error` is `null` when `ok`. See `init`.

Who commits: the Builder's commits are by `Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>` and end with the line `Co-authored-by: Perplexity <noreply@perplexity.ai>`; the PC's commits are by `render-pc` with the same address and carry no such line. Both are given with `git -c user.name=... -c user.email=...` on every git line that can make a commit (`commit` and the `merge` of `pull`), and on those lines the tool sets `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL` in the child's environment to the same name and address, because git lets these four win over `-c`. The same lines carry `-c commit.gpgsign=false`: a machine whose git signs its commits would start a signing program there, and that program may ask for a passphrase in a window that nobody answers. So a commit is by its side on every machine, whatever its environment and its settings hold; no configuration is written and none is needed. The subjects are `Builder entry N`, `PC entry N`, `Merge the other side of the channel` and, for the first commit, `The channel <branch>, with the tool at <40 hex>`.

## The command lines

`node tools/relay.mjs <word> --switch value ...`. A word or a switch it does not know, a switch that belongs to another word, a switch without its value, a switch twice, a needed switch that is missing, a number that is none (`--after x`), `--every 0`: exit code 2, one line that names what it takes, nothing read or written. `--seconds`, `--every` and `--alive-minutes` take decimals. Every word ends with one last line that begins with its state, and with the exit code named here.
`--text` names a text file in UTF-8. A byte order mark at its start is dropped, and a file that begins with the mark of UTF-16, as Windows PowerShell 5.1 writes one with `>` and `Out-File`, is read as UTF-16.

The Builder's side:

1. `node tools/relay.mjs init --tool <40 hex> --repo <address> --branch <channel branch> --render-branch <name> --parts-branch <name> --dir <new folder> [--push]`
   Run in a checkout of the repository that holds the commit `--tool`. Reads `tools/relay/README.md` and `tools/relay/KICKOFF.md` as they stand in that commit (`git show <tool>:<path>`), fills the placeholders, and makes in `--dir` (not there yet, or empty) a repository with one commit on the orphan branch: the two texts, the two logs holding only their first line, `vercel.json`. `origin` is `--repo`. With `--push` it asks origin first and refuses when that branch is there already, then pushes with `git push --quiet origin refs/heads/<branch>:refs/heads/<branch>`. Last line `MADE: <branch> at <40 hex> in <dir>, pushed` or `, not pushed`, exit 0; else `FAIL: <why>`, exit 1: for a `--tool` that is not 40 hex in lower case or that this checkout does not hold, a name no branch can have, a folder that is not empty, and also when the folder is made and the push fails; the why then names the folder and the commit.
2. `node tools/relay.mjs builder-say --clone <channel clone> --text <file> [--files <path,path>]`
   Prints one line `FILE: relay/files/BUILDER-N-<name>` for each file it sent and one line `CONTROL: <line>` for each control the entry holds, so that what the PC will act on is read back before it is relied on. Last line `SAID: BUILDER N in <40 hex>, pushed`, exit 0; `SAID: BUILDER N in <40 hex>, NOT PUSHED: <why>`, exit 1; `FAIL: <why>`, exit 1 when nothing was added. `--files` is cut at its commas, so a path that holds a comma cannot be sent.
3. `node tools/relay.mjs pc-read --clone <channel clone> --after <N>`
   Prints each whole PC entry in order numbered above N as it stands (the file's own lines from its head to its end line) with an empty line after it, then for what is not acted on a line `NOT WHOLE: PC N at line L` for the half written entry and a line `OUT OF ORDER: <why>` for every fault of whatever kind, with the fault's sentence, then a line `PUSH: <why>` when the clone holds commits that could not be pushed, then the last line `READ: PC a to b` or `READ: no PC entry after N`, exit 0. A failed pull: `FAIL: <why>`, exit 1.

The PC's side:

4. `node tools/relay.mjs pc-say --clone <channel clone> --text <file> [--files <path,path>]`
   As `builder-say`, into the PC's log: `FILE: relay/files/PC-N-<name>` lines, no `CONTROL:` line, no line of the text refused for reading like a control, last line `SAID: PC N in <40 hex>, pushed` and so on.
5. `node tools/relay.mjs wait --clone <channel clone> --after <N> [--seconds 540] [--every 60] [--alive-minutes 30]`
   Blocks. Every `--every` seconds it pulls, pushes what the clone holds and origin has not, and reads the Builder's log. As soon as a whole entry in order numbered above N is there it prints those entries as they stand and ends with `NEW: BUILDER a to b`, exit 0. A whole entry that holds `STOP` and was added after entry N is printed too, also when it is out of order, with a line `STOP: in BUILDER n` before the last line. Such an entry out of order that comes while the word blocks ends the wait at once: the entry, its `STOP:` line, then `WAITING: no whole Builder entry after N`, exit 3. One that is there at the word's first reading ends nothing and is printed when the wait ends by itself, or the same line run again would end at once for ever. When `--seconds` have passed with nothing new: `WAITING: no whole Builder entry after N`, exit 3. A half written or broken entry is named in a line `NOT WHOLE: ...` or `OUT OF ORDER: ...` and never printed as an entry. A pull that fails is tried again at the next round and named once in a line `PULL: <why>`; a push that fails is tried again at the next round and named once in a line `PUSH: <why>`; neither ends anything. A folder that is no clone of the channel: `FAIL: <why>`, exit 1.
   The lines in their order: `AWAKE:` first, when the word begins; at its end the `ALIVE:`, `PULL:` and `PUSH:` lines as they came, the entries, each with an empty line after it, `NOT WHOLE:`, `OUT OF ORDER:`, `STOP:`, the last line.
   Alive: at the start of every round, before its pull, when the last commit that changed `relay/from-pc.md` is older than `--alive-minutes` (0 switches it off), the word adds a PC entry of its own, `ALIVE: waiting for a Builder entry after BUILDER N.`, and pushes it: one try in each stretch of `--alive-minutes`. It prints `ALIVE: PC n in <40 hex>, pushed` for it, or `, NOT PUSHED: <why>`, or `ALIVE: no entry was added: <why>`. None of these ends anything.
   Awake: while it blocks, the word asks the machine to stay awake with its screen on, as the render does, and prints one line `AWAKE: <how>` first. On Windows a child of Windows PowerShell (`%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand <the script, UTF-16LE in base64>`) that holds `SetThreadExecutionState(0x80000003)` until the waiting process is gone and then sets `0x80000000`; on macOS `/usr/bin/caffeinate -dims -w <pid>`; on Linux nothing. The script and the way it is started are those of `keepAwake` in `tools/lib/handoff-machine.mjs` (proven on hosted Windows). The tool takes it by import (`import { keepAwake } from './handoff-machine.mjs'`, then `export { keepAwake }`); that file and all it reaches import node built ins only. A helper that cannot be started ends nothing; the line says so. No setting of the machine is changed.
   When the word is ended from outside before its last line (a time limit of the tool that started it), nothing is lost: what it had committed is in the clone and goes up with the next word, and the same line is run again.
6. `node tools/relay.mjs builder-read --clone <channel clone> --after <N>`: as `pc-read` for the Builder's log, with one line `CONTROL: <line>` under each entry for each control it holds, and `READ: BUILDER a to b`.

Known and not mended: a file that somebody stages by hand in the channel's clone stays out of every entry's commit, and git refuses a true merge beside it. The pull then fails and is named, the entries are still committed, and they wait in the clone until the staged file is taken out of the index. The two texts tell Claude Code to write nothing in that clone but through the tool.

## The tests (`tests/relay.test.ts`, vitest, against bare repositories in a temporary folder, no network)

A half written entry is not acted on, by `parseLog`, `builderState`, `wait`, `pc-read`. A `STOP` is obeyed: in order, out of order, not in a half written entry, lifted by a later `GO` for its step alone. Numbers out of order: a gap, a number twice, a lower number; the count goes on. Every control line and the lines that are almost one. `formatEntry` and `nextNumber`; a body with a head or an end line is refused. `init`: the tree holds the five files and no other, the bytes of `vercel.json`, the logs hold only their first line, no placeholder is left, a branch that is on origin is refused. `builder-say`, `pc-say`, `pc-read`, `builder-read` between two clones of one bare origin: a refused push is pulled and pushed again, the history holds a merge and no rewritten commit; the same with `GIT_CONFIG_GLOBAL` and `GIT_CONFIG_SYSTEM` pointing at an empty file, so that git knows no name: the merge is by the side that pulled, and the Builder's merge ends with the co-author line; and with `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL` set to another name in the environment: the commits and the merges of both sides are still by their side. An entry said while origin cannot be reached is committed and goes up with the next word, a reading or a wait as well as an entry. A file over the limit is refused. `wait`: `NEW` at a new entry, `WAITING` after its seconds, the alive entry when the PC's last entry is old (short times through the switches, and 59 rounds by a clock that is handed in). A word and a switch that are not known: exit 2 and nothing written. CRLF logs read as LF logs.
What keeps the channel from being blocked: the Builder's side refuses every line that is meant as a control and is none, and names the controls it sends. A commit holds the log and the files of its entry and nothing else that lies in the clone. A push that failed by itself is tried again, and a push that origin refuses is named and ends nothing. A commit that git refuses leaves the log, the files and the index as they were, and the same entry goes through afterwards. A lock that a stopped git left is removed once it is a minute old, and a fresh one never. An entry is added in the log's own line ends, and after a log that ends without a line feed. The shapes that the library returns are those of this page.
