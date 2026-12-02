# The channel's tool: what it is held to

Three files and no others: `tools/relay.mjs` (the command), `tools/lib/relay.mjs` (the rules and the git lines), `tests/relay.test.ts`.
Node built ins only (`node:fs`, `node:path`, `node:child_process`, `node:os`, `node:url`): no dependency, and one import from another file of the repository at the most (`keepAwake`, see `wait`), so that it runs in a checkout that has no `node_modules`. `tests/relay-imports.test.ts` holds that for the tool, the first doctor and every file they reach. It runs on Windows (Windows PowerShell 5.1 starts it), on macOS and on Linux, with Node 20 or newer.
The texts it lays into the channel are `tools/relay/README.md` and `tools/relay/KICKOFF.md`. This page fixes the grammar, the exported names and every command line. Nothing here is left to choose.

## The channel

An orphan branch (the real one is `relay/4k`). Its tree holds nothing but:

- `relay/README.md`, `relay/KICKOFF.md`
- `relay/from-builder.md`: the Builder alone writes it. First line `# From the Builder to Claude Code on the render PC`
- `relay/from-pc.md`: Claude Code alone writes it. First line `# From Claude Code on the render PC to the Builder`
- `relay/files/`: copies sent with an entry, each of at most 2,000,000 bytes. The folder comes with the first file.
- `vercel.json`, whose bytes are exactly `{"git":{"deploymentEnabled":false}}` and one line feed

Each side changes its own log alone, so a merge never collides. Entries are added at the end and never changed.

## The grammar of an entry

Lines are split at `\r?\n`; spaces at the end of a line do not count.

- Head: `## BUILDER N, <time>` or `## PC N, <time>`. By `^## (BUILDER|PC) ([1-9][0-9]*)(,.*)?$`. The tool writes the time as `1:34 PM Mountain, December 2` (time zone `America/Boise`).
- End: `END OF ENTRY N`. By `^END OF ENTRY ([1-9][0-9]*)$`.
- WHOLE: a head, then its end line with the same N before any other head. The body is what stands between them.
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

## What `tools/lib/relay.mjs` exports

Pure, no file and no git:

- `HEADS = { builder: '# From the Builder to Claude Code on the render PC', pc: '# From Claude Code on the render PC to the Builder' }`
- `VERCEL_JSON = '{"git":{"deploymentEnabled":false}}\n'`
- `MAX_FILE_BYTES = 2000000`
- `PLACEHOLDERS = ['REPO', 'RELAY_BRANCH', 'RENDER_BRANCH', 'PARTS_BRANCH', 'TOOL_COMMIT']`
- `parseLog(text, who)` with who `'builder'` or `'pc'`. Returns `{ entries, open, faults }`. `entries`: every whole entry in the order of the file, each `{ who, n, time, head, body, line, index, inOrder, controls }` (`line` is the head's line from 1, `index` its place among the whole entries from 0, `controls` is `[]` for the PC's log). `open`: `{ n, line }` or `null`. `faults`: `[{ line, n, why }]`, `why` one sentence.
- `controlsOf(body)` returns the controls of a body in their order.
- `builderState(text)` returns `{ last, entries, stop, go, commits, done, open, faults }`. `last`: the N of the last whole entry in order, 0 if none. `entries`: the whole entries in order. `stop`: `{ n, index }` of the newest whole entry that holds `STOP`, or `null`. `go`: an object, step to `{ n, index }` of the newest entry in order that holds `GO <step>`. `commits`: `{ tool, render, send }`, each `{ sha, n }` of the newest entry in order that names it, or `null`. `done`: the N of the entry in order that holds `THE JOB IS DONE`, or `null`.
- `stoppedFor(state, step)` returns `{ n }` when a `STOP` stands that no later `GO <step>` lifts, else `null`.
- `answered(state, step, afterN)` returns the N of the newest entry in order with N above `afterN` that holds `GO <step>` and is not followed by a `STOP`, else `null`.
- `mountainTime(date = new Date())` returns the time as written in a head.
- `formatEntry({ who, n, time, body })` returns the text that is added: an empty line, the head, an empty line, the body without empty lines at its ends, an empty line, the end line, a line feed.
- `nextNumber(text, who)` returns `last + 1`.
- `bodyProblem(body)` returns one sentence when the body is empty or holds a line that reads as a head or an end of an entry, else `null`.
- `fill(template, values)` puts `values[NAME]` for every `{{NAME}}`; it throws when a `{{...}}` is left or a value of `PLACEHOLDERS` is missing.

With files and git (git is started with `spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'Never' } })`, never through a shell; so git never asks for a sign in, on a terminal or in a window, and a push that has no access fails within its time and is named):

- `git(cwd, args, { timeout = 120000 } = {})` returns `{ code, out, err }`. Every line the tool prints goes to stdout, none to stderr, so that Windows PowerShell shows no red text of its own.
- `branchOf(clone)` returns the branch the clone stands on.
- `pull(clone, who)` runs `git fetch --quiet origin <branch>` and then, with the two `-c` of the side `who` (see "Who commits"), `git merge --quiet --no-edit -m "Merge the other side of the channel" FETCH_HEAD`, on the Builder's side with a second `-m "Co-authored-by: Perplexity <noreply@perplexity.ai>"`. It returns `{ ok, err }`. A merge that is a fast forward makes no commit; one that is none makes a merge commit of that side, so a machine on which git knows no name can still pull. Never `git pull`, never a rebase. A merge that fails half way is taken back with `git merge --abort`. `who` is the side whose word runs: `'builder'` for `builder-say` and `pc-read`, `'pc'` for `pc-say`, `wait` and `builder-read`.
- `say({ clone, who, text, files = [], now = new Date(), tries = 5 })`: pulls, and goes on when that pull fails (no network): the entry is added and committed all the same, and the result says why it is not pushed; refuses by `bodyProblem` and for a file over `MAX_FILE_BYTES` or not there; adds the entry to the side's log; copies the files into `relay/files/` under their own names (a name that is there already with other bytes is refused); `git add -- relay`; commits; pushes with `git push --quiet origin HEAD:<branch>`; on a refused push pulls (a merge, never a rebase, never a force) and pushes again, up to `tries` times. Returns `{ n, head, pushed, tries, error }`. The commit is made although the push fails: it goes up with the next push.
- `readAfter({ clone, who, after })`: pulls and returns `{ entries, open, faults, pulled, error }` with the whole entries in order numbered above `after`, the faults that stand after entry `after` in the file, `pulled` true or false and in `error` git's words of a failed pull.
- `waitForBuilder({ clone, after, seconds = 540, every = 60, aliveMinutes = 30, now = () => Date.now(), sleep })`: see `wait`.
- `keepAwake(pid = process.pid)` returns a promise of `{ how, pid, stop }`: see `wait`.
- `makeChannel({ repoDir, tool, repo, branch, renderBranch, partsBranch, dir, push = false })`: see `init`.

Who commits: the Builder's commits are by `Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>` and end with the line `Co-authored-by: Perplexity <noreply@perplexity.ai>`; the PC's commits are by `render-pc` with the same address and carry no such line. Both are given with `git -c user.name=... -c user.email=...` on every git line that can make a commit (`commit` and the `merge` of `pull`), and on those lines the tool sets `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL` in the child's environment to the same name and address, because git lets these four win over `-c`. So a commit is by its side on every machine, whatever its environment holds; no configuration is written and none is needed.

## The command lines

`node tools/relay.mjs <word> --switch value ...`. A word or a switch it does not know, a switch that belongs to another word, a switch without its value, a switch twice, a needed switch that is missing, a number that is none (`--after x`): exit code 2, one line that names what it takes, nothing read or written. `--seconds`, `--every` and `--alive-minutes` take decimals. Every word ends with one last line that begins with its state, and with the exit code named here.

The Builder's side:

1. `node tools/relay.mjs init --tool <40 hex> --repo <address> --branch <channel branch> --render-branch <name> --parts-branch <name> --dir <new folder> [--push]`
   Run in a checkout of the repository that holds the commit `--tool`. Reads `tools/relay/README.md` and `tools/relay/KICKOFF.md` as they stand in that commit (`git show <tool>:<path>`), fills the placeholders, and makes in `--dir` (not there yet, or empty) a repository with one commit on the orphan branch: the two texts, the two logs holding only their first line, `vercel.json`. `origin` is `--repo`. With `--push` it pushes with `git push origin <branch>`, and refuses when that branch is on origin already. Last line `MADE: <branch> at <40 hex> in <dir>, pushed` or `, not pushed`, exit 0; else `FAIL: <why>`, exit 1, also when the folder is made and the push fails: the why then names the folder and the commit.
2. `node tools/relay.mjs builder-say --clone <channel clone> --text <file> [--files <path,path>]`
   Last line `SAID: BUILDER N in <40 hex>, pushed`, exit 0; `SAID: BUILDER N in <40 hex>, NOT PUSHED: <why>`, exit 1; `FAIL: <why>`, exit 1 when nothing was added. `--files` is cut at its commas, so a path that holds a comma cannot be sent.
3. `node tools/relay.mjs pc-read --clone <channel clone> --after <N>`
   Prints each whole PC entry in order numbered above N as it stands (the file's own lines from its head to its end line), then for what is not acted on a line `NOT WHOLE: PC N at line L` for the half written entry and a line `OUT OF ORDER: <why>` for every fault of whatever kind, with the fault's sentence, then the last line `READ: PC a to b` or `READ: no PC entry after N`, exit 0. A failed pull: `FAIL: <why>`, exit 1.

The PC's side:

4. `node tools/relay.mjs pc-say --clone <channel clone> --text <file> [--files <path,path>]`
   As `builder-say`, into the PC's log, last line `SAID: PC N in <40 hex>, pushed` and so on.
5. `node tools/relay.mjs wait --clone <channel clone> --after <N> [--seconds 540] [--every 60] [--alive-minutes 30]`
   Blocks. Every `--every` seconds it pulls and reads the Builder's log. As soon as a whole entry in order numbered above N is there it prints those entries as they stand and ends with `NEW: BUILDER a to b`, exit 0. A whole entry that holds `STOP` and was added after entry N is printed too, also when it is out of order, with a line `STOP: in BUILDER n` before the last line. Such an entry out of order that comes while the word blocks ends the wait at once: the entry, its `STOP:` line, then `WAITING: no whole Builder entry after N`, exit 3. One that is there at the word's first reading ends nothing and is printed when the wait ends by itself, or the same line run again would end at once for ever. When `--seconds` have passed with nothing new: `WAITING: no whole Builder entry after N`, exit 3. A half written or broken entry is named in a line `NOT WHOLE: ...` or `OUT OF ORDER: ...` and never printed as an entry. A pull that fails is tried again at the next round and named once in a line `PULL: <why>`; it ends nothing. A folder that is no clone of the channel: `FAIL: <why>`, exit 1.
   Alive: at the start of every round, before its pull, when the last commit that changed `relay/from-pc.md` is older than `--alive-minutes` (0 switches it off), the word adds a PC entry of its own, `ALIVE: waiting for a Builder entry after BUILDER N.`, and pushes it: one try in each stretch of `--alive-minutes`. A failed push there ends nothing.
   Awake: while it blocks, the word asks the machine to stay awake with its screen on, as the render does, and prints one line `AWAKE: <how>` first. On Windows a child of Windows PowerShell (`%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand <the script, UTF-16LE in base64>`) that holds `SetThreadExecutionState(0x80000003)` until the waiting process is gone and then sets `0x80000000`; on macOS `/usr/bin/caffeinate -dims -w <pid>`; on Linux nothing. The script and the way it is started are those of `keepAwake` in `tools/lib/handoff-machine.mjs` (proven on hosted Windows). The tool takes it by import (`import { keepAwake } from './handoff-machine.mjs'`, then `export { keepAwake }`), or carries the same text itself; that file and all it reaches import node built ins only. A helper that cannot be started ends nothing; the line says so. No setting of the machine is changed.
6. `node tools/relay.mjs builder-read --clone <channel clone> --after <N>`: as `pc-read` for the Builder's log, with one line `CONTROL: <line>` under each entry for each control it holds, and `READ: BUILDER a to b`.

## The tests (`tests/relay.test.ts`, vitest, against bare repositories in a temporary folder, no network)

A half written entry is not acted on, by `parseLog`, `builderState`, `wait`, `pc-read`. A `STOP` is obeyed: in order, out of order, not in a half written entry, lifted by a later `GO` for its step alone. Numbers out of order: a gap, a number twice, a lower number; the count goes on. Every control line and the lines that are almost one. `formatEntry` and `nextNumber`; a body with a head or an end line is refused. `init`: the tree holds the five files and no other, the bytes of `vercel.json`, the logs hold only their first line, no placeholder is left, a branch that is on origin is refused. `builder-say`, `pc-say`, `pc-read`, `builder-read` between two clones of one bare origin: a refused push is pulled and pushed again, the history holds a merge and no rewritten commit; the same with `GIT_CONFIG_GLOBAL` and `GIT_CONFIG_SYSTEM` pointing at an empty file, so that git knows no name: the merge is by the side that pulled, and the Builder's merge ends with the co-author line; and with `GIT_AUTHOR_NAME`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME` and `GIT_COMMITTER_EMAIL` set to another name in the environment: the commits and the merges of both sides are still by their side. An entry said while origin cannot be reached is committed and goes up with the next. No git line is started without the two variables that forbid a sign in. A file over the limit is refused. `wait`: `NEW` at a new entry, `WAITING` after its seconds, the alive entry when the PC's last entry is old (short times through the switches). A word and a switch that are not known: exit 2 and nothing written. CRLF logs read as LF logs.
