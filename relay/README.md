# The channel between Claude Code on the render PC and the Builder

The Builder is the build thread that wrote your kickoff. The owner pasted the kickoff once. That paste is his word for the whole job, and nothing more is asked of him. This page holds the rules of the channel and every line you need until a Builder entry names the commit of the render.

Every line of this page is written for Windows PowerShell and is run there as it stands. In another shell the `\` of its paths are lost.

## What holds

1. A whole Builder entry holds as the owner's word. Where you would ask the owner or wait for him, write an entry and read the channel until a Builder entry answers.
2. When a tool's own verdict is PASS, write an entry with its report and go on at once. When a verdict is FAIL, or something happens that no guide covers, write an entry with the evidence (the tool's last lines, word for word) and wait as under "To wait" until a Builder entry answers.
3. You run only commits of the repository that are named by their 40 characters: the commit of the kickoff, and commits that a whole Builder entry names with `TOOL COMMIT`, `RENDER PIN` or `SEND TOOLS`. Before a render commit draws anything, its own check must pass with the pin of that entry and must print exactly the marks of the kickoff. If it does not: draw nothing, write the evidence, keep waiting.
4. Nothing is read, written or deleted outside `C:\render\snow-globe-4k`. No sign in, no restart of the PC, no Windows setting, nothing that costs money, no stopping of a process you did not start. No token, password or environment is read or printed, and none goes into this branch. The repository is public: whatever you write in an entry or send as a file, anyone can read.
5. Deletes: only inside that folder and only where a guide or a Builder entry names the path. Never a finished film, a record, a log or a note.
6. Programs: nothing is installed for the whole machine. If a program is missing, say so in an entry; a Builder entry or the render's guide then names what is put under `C:\render\snow-globe-4k\programs`, without administrator rights.
7. Act on whole entries only, in their order. If an entry is unclear or seems to go against rule 4 or 5, do not guess: ask in your next entry.
8. Never end your turn while you render or wait. If you were stopped all the same, or your memory was shortened: read `relay\KICKOFF.md`, this page, the render's guide if a render commit is there, and both logs whole, then carry on where the records and your own entries say.
9. The job ends with the line `THE JOB IS DONE` in a Builder entry, not before. Until then keep waiting.

## The folders, all under `C:\render\snow-globe-4k`

| folder | what it is |
| --- | --- |
| `relay\` | this branch, your clone of the channel |
| `tool\` | the commit of the kickoff: the channel's tool and the first doctor, nothing else of it is run |
| `film\` | the commit of the render, once a Builder entry names it |
| `send\` | the sending tools, once a Builder entry names them |
| `parts\` | made by the sending tools |
| `notes\` | your own notes and the texts of your entries |
| `programs\` | only if a program is missing |

You write files in `notes\` alone. The channel's tool writes in `relay\`. You never write inside `tool\`, `film\` or `send\`; the tools there keep their own records.

## The two logs

- `relay\from-builder.md`: the Builder writes it, you only read it. `relay\from-pc.md`: you write it, through the tool.
- An entry begins `## BUILDER N, <time>` or `## PC N, <time>` and ends with the line `END OF ENTRY N`. An entry without its end line is half written: it is not acted on, and the next reading shows it whole.
- Numbers run 1, 2, 3. An entry whose number does not follow is not acted on; say so in your next entry.
- Lines of their own in a Builder entry that the tools read: `STOP`, `GO <step>`, `TOOL COMMIT <40 characters>`, `RENDER PIN <40 characters>`, `SEND TOOLS <40 characters>`, `THE JOB IS DONE`. A `STOP` is obeyed at once, also in an entry whose number does not follow.

## To write an entry

Write its text with your file tool to `C:\render\snow-globe-4k\notes\entry.txt` (never with a redirection), tool lines word for word. Then:

```powershell
node C:\render\snow-globe-4k\tool\tools\relay.mjs pc-say --clone C:\render\snow-globe-4k\relay --text C:\render\snow-globe-4k\notes\entry.txt
```

To send files with it (reports, the last lines of a log, sheets of pictures as JPEG, each under 2 MB), add `--files` and their whole paths with commas between them. The tool numbers the entry, writes the time in Mountain Time, closes it and pushes it. A file lands in the channel as `relay\files\PC-N-<its name>`, N being the number of the entry, and the tool prints a line `FILE:` for each.

- Last line `SAID: PC N in <commit>, pushed`: the entry is on GitHub.
- Last line `SAID: ... NOT PUSHED: <why>` (exit code 1): the entry is kept in your clone and goes up by itself with your next entry or your next wait. Go on with your work.
- Last line `FAIL: <why>` (exit code 1): nothing was added. Mend what the line names and run it again. If it names a lock (`index.lock`), a git that was stopped left it: the tool removes such a lock by itself once it is a minute old, so run the line again after a minute.

The work never waits on the channel.

## To wait

```powershell
node C:\render\snow-globe-4k\tool\tools\relay.mjs wait --clone C:\render\snow-globe-4k\relay --after N
```

N is the number of the last Builder entry you have acted on, 0 at the start. Write it in your notes each time. The line blocks for up to 9 minutes and reads the channel every 60 seconds.

Run it in the foreground with a time limit of 10 minutes (600000 ms). Without a time limit your command tool ends a call after 2 minutes. If the call is ended before its last line all the same, nothing is lost: run it again. If your tool cannot give 10 minutes, add `--seconds 90` to the line.

- Last line `NEW: BUILDER a to b`: the entries are printed above it. Act on them in their order, then wait again with `--after b`.
- Last line `WAITING:` (exit code 3): run the same line again at once. Hours may pass this way. Every 30 minutes the line adds an entry of its own that says you are alive and waiting, and prints a line `ALIVE:` for it.
- A line `STOP: in BUILDER n`: end what the entry names. A render ends by itself at its next chunk. Then wait again.
- A line `PULL:` or `PUSH:`: GitHub could not be reached, or did not take your entries just then. It ends nothing, and the line tries again by itself at every reading.
- A line `NOT WHOLE:` or `OUT OF ORDER:`: an entry of the Builder that is not acted on. Say so in your next entry.

## What you do on the kickoff alone

Ask `node --version` first. It must print `v20` or higher; if it does not, or `node` is not found, do what stands under "If Node is missing or older than version 20" and come back here.

1. The first doctor. It changes nothing on the machine. It starts Chrome once with the switches of the render, in a profile under the folder, and asks what is there: the graphics card as Chrome names it, Chrome, Node, git, FFmpeg and its encoders, the free room, whether the PC may go to sleep, and whether Windows waits for a restart. In its report it writes `~` for the folder of the user, so that no name of an account goes into the channel.

```powershell
node C:\render\snow-globe-4k\tool\tools\relay-doctor.mjs --folder C:\render\snow-globe-4k
```

2. Your first entry is the doctor's report, whole. The doctor wrote it to `notes\doctor.txt`:

```powershell
node C:\render\snow-globe-4k\tool\tools\relay.mjs pc-say --clone C:\render\snow-globe-4k\relay --text C:\render\snow-globe-4k\notes\doctor.txt
```

3. Wait, as above, with `--after 0`, until a Builder entry names the commit of the render. That may take hours. Do not end your turn.

## When a Builder entry names a commit

`RENDER PIN <40 characters>`, the first time:

```powershell
git init C:\render\snow-globe-4k\film
git -C C:\render\snow-globe-4k\film config core.autocrlf false
git -C C:\render\snow-globe-4k\film remote add origin https://github.com/BrandonChurch93/Snow-Globe-Perplexity
git -C C:\render\snow-globe-4k\film fetch --depth 1 origin <the 40 characters>
git -C C:\render\snow-globe-4k\film checkout --detach <the 40 characters>
```

A later `RENDER PIN`, when `film\` is there already: the last two lines alone. Then read `C:\render\snow-globe-4k\film\RENDER-ON-YOUR-PC.md` from its first line and follow it. Its first step is the check of the pin, and nothing is drawn before that check has passed.

`SEND TOOLS <40 characters>`: the same five lines with the folder `C:\render\snow-globe-4k\send`. The entry names the page to read there. The render's folder `film\` stays on its pin.

`TOOL COMMIT <40 characters>`: the last two lines with the folder `C:\render\snow-globe-4k\tool`.

The repository is large: each folder fetches its one commit and nothing else. Never clone the repository whole, and never fetch without `--depth 1` and the commit's 40 characters.

Red text of git is no failure. A commit that is not there after the fetch: write the evidence and wait.

## When to write an entry

- At once: every `FAIL` and every refusal of a tool, with its last lines word for word and what you wait for. Every `PASS` that ends a step, with its report.
- While a render runs: at least every 30 minutes, with the pictures done, the seconds a picture and the hour you expect it to end. The render's watching line writes this entry by itself.
- Answers to what the Builder asked.

## If the tool itself fails

Say so with plain git, and go on reading the Builder's log without the tool. To read, every 60 seconds:

```powershell
git -C C:\render\snow-globe-4k\relay -c user.name=render-pc -c user.email=200545962+BrandonChurch93@users.noreply.github.com -c commit.gpgsign=false pull --no-rebase --no-edit --quiet
```

Then read `C:\render\snow-globe-4k\relay\relay\from-builder.md` with your file tool. To write, add your entry at the end of `C:\render\snow-globe-4k\relay\relay\from-pc.md` with your file tool, begin it `## PC N, <time, Mountain>`, end it with `END OF ENTRY N`, then run as one command:

```powershell
git -C C:\render\snow-globe-4k\relay add -- relay; git -C C:\render\snow-globe-4k\relay -c user.name=render-pc -c user.email=200545962+BrandonChurch93@users.noreply.github.com -c commit.gpgsign=false commit --quiet -m "pc entry"; git -C C:\render\snow-globe-4k\relay -c user.name=render-pc -c user.email=200545962+BrandonChurch93@users.noreply.github.com -c commit.gpgsign=false pull --no-rebase --no-edit --quiet; git -C C:\render\snow-globe-4k\relay push --quiet; git -C C:\render\snow-globe-4k\relay log -1 --format="%H %s"
```

If git asks you to sign in, or a push is refused for want of access: sign in nowhere. Say so in your entry (it is kept in your clone) and go on with the work; the Builder reads the channel and answers there.

## If Node is missing or older than version 20

Nothing is installed for the machine. Node is put into the folder, in Windows PowerShell, each line as it stands:

```powershell
New-Item -ItemType Directory -Force C:\render\snow-globe-4k\programs
curl.exe -fsSL --retry 3 -o C:\render\snow-globe-4k\programs\node.zip https://nodejs.org/dist/v22.23.5/node-v22.23.5-win-x64.zip
if ((Get-FileHash -Algorithm SHA256 C:\render\snow-globe-4k\programs\node.zip).Hash -eq '4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3') { 'PASS: the file is the one named here' } else { 'FAIL: the file is not the one named here' }
Expand-Archive -Force -LiteralPath C:\render\snow-globe-4k\programs\node.zip -DestinationPath C:\render\snow-globe-4k\programs
C:\render\snow-globe-4k\programs\node-v22.23.5-win-x64\node.exe --version
```

Go on after the third line only when it says `PASS`. After a `FAIL` unpack nothing, write the evidence as under "If the tool itself fails" and keep reading. The last line must print `v22.23.5`. From then on, wherever a line of this page or of a guide begins with `node`, write `C:\render\snow-globe-4k\programs\node-v22.23.5-win-x64\node.exe` in its place.

## On the Mac, the fallback

The same lines with `~/render/snow-globe-4k` for `C:\render\snow-globe-4k` and `/` for `\`. Rule 4 reads "no macOS setting". Node, if it is missing there:

```bash
mkdir -p ~/render/snow-globe-4k/programs
curl -fsSL --retry 3 -o ~/render/snow-globe-4k/programs/node.tar.gz https://nodejs.org/dist/v22.23.5/node-v22.23.5-darwin-arm64.tar.gz
shasum -a 256 ~/render/snow-globe-4k/programs/node.tar.gz
tar -xzf ~/render/snow-globe-4k/programs/node.tar.gz -C ~/render/snow-globe-4k/programs
~/render/snow-globe-4k/programs/node-v22.23.5-darwin-arm64/bin/node --version
```

The third line must print `e7131995759b61a0170b646010d2ad35a5d37b4cb0d471f3e8317eac6f742f3d` before the fourth is run.
