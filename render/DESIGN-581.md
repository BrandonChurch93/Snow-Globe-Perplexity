# DESIGN 581: the render at 3840 x 2160 on the owner's PC, and the channel

Orders 581, 582 and 583. What Claude Code does from the paste to `THE JOB IS DONE`, where it goes on by itself (ALONE) and where it waits for a Builder entry (WAITS). It waits for the owner at no step.

## What is fixed

- The film: plan `cine-8a`, plan hash `f2af03666bd6ac307fce62e618dae395e2b28eab2a642dec1e8edd7ffdc1e5d8`, engine mark `62116dac6f36b935`, tier `final` (the tier of the delivered finals, READ in their records). They lie in `render/film/MARKS.json`, with the plan and the two sound files of the finals beside it, each held by its sum.
- The two files: `Snow Globe Seasons - With Prompt - 3840x2160.mp4` (5,346 pictures, 89.1 s) and `Snow Globe Seasons - Without Prompt - 3840x2160.mp4` (4,608 pictures, 76.8 s), 3840 x 2160, 60 pictures a second.
- The 4,608 shared pictures are drawn once and encoded once, in 47 pieces whose borders are the takes' first pictures. The 738 pictures of the opening are not drawn on the PC: they come out of a committed pack drawn at 3840 x 2160. Both films are joined from the same piece files, so their last 4,608 pictures are the same bytes.
- Encoder: the film's own (libx264, slow, two passes, one thread, closed groups of 2 s), at 50 Mbit/s, the masters' target of 500 MB a film. Sound: the WAV files of the finals, AAC at 320 kbit/s. Every picture of every piece is held against its drawn source at the floor of 36 dB.
- Folders on the PC, all under `C:\render\snow-globe-4k`: `relay\` (channel clone), `tool\` (the kickoff's commit: its folder `tools` and the files at the root), `film\` (made on the kickoff with the kickoff's commit whole, for `npm ci` and the build; from the first `RENDER PIN` on, the render commit), `send\` (made empty on the kickoff; the sending tools once a Builder entry names them), `parts\`, `notes\`, `programs\`. Claude Code writes in `notes\` alone; tools write their own records in folders that git ignores.

## The commits, and how nothing but the pin draws

1. STAGE ZERO. The kickoff carries one commit, that of the channel's tool, and the film's marks. It carries no render pin. Of that commit Claude Code runs `tools/relay.mjs`, `tools/relay-doctor.mjs` and, once on the kickoff while the owner sits at the PC, `npm ci` and the build in `film\`, which fetch and prove the programs of the render. Nothing of it is drawn.
2. Every later commit comes by a control line of a whole Builder entry: `RENDER PIN <40 hex>` into `film\`, `SEND TOOLS <40 hex>` into `send\`, `TOOL COMMIT <40 hex>` into `tool\`. Each folder fetches its one commit and nothing else, `git fetch --depth 1 origin <40 hex>`, then `git checkout --detach <40 hex>`; the lines stand in the kickoff and the README. No line clones the repository whole: on GitHub it holds 525 refs and about 6.8 GiB (READ from GitHub, December 2), one commit is 729 MiB in 22 to 25 s on the builder's line and 896 MiB as a work tree (MEASURED, for a commit that is no branch's tip; the tree was clean after the checkout). A later pin in the same folder costs the same again (MEASURED: the next commit brought another 729 MiB, with a depth and without one).
3. The check, first step of the render's guide and first act of every word that draws: `node tools/handoff.mjs pin --expect <40 hex>`. PASS only if the head is that commit, `git status --porcelain` is empty, the engine mark worked out from the source is that of `MARKS.json` and the plan hash worked out from the plan file is that of `MARKS.json`. On FAIL its one last line says what differs. On PASS the line prints both marks, and Claude Code holds them against the kickoff's. The word writes a record; `test` and `render` draw nothing without a record of a PASS for the very head they stand on, and run the same check again themselves.
4. A mend of the handoff is a new commit on `render/4k` and a new `RENDER PIN` entry. Pieces drawn before stay if their records carry the same engine mark and plan hash; each record names the head that drew it.
5. STAGE TWO reaches Claude Code by `SEND TOOLS <40 hex>` in a Builder entry. That commit is taken into `send\`; `film\` never moves from its pin. Why no picture can come from it: the sending tool is one file of node built ins with no drawing code (a test holds its imports to `node:` modules); before it cuts anything it runs the pin's own check in `film\` and wants PASS, reads the pin's record of the files' check, and works out the SHA-256 of each film again and wants the sums of that record. The manifest carries the pin, both marks, the sums and the sending commit. After sending, the pin check is run once more and its line goes into the entry.

## From the paste to THE JOB IS DONE

| step | what Claude Code does | then |
| --- | --- | --- |
| 0 | The owner does what the kickoff's line for him says (the folder, sleep, updates, the mode of Claude Code), pastes the kickoff and stays. Eight lines: the folder with `notes\`, the clone of the channel's branch alone, `tool\` with the kickoff's one commit. Reads the README whole. | ALONE, the owner at the PC |
| 1 | Node as the render needs it; if it is missing or too old, Node is put into `programs\` by the README's lines. The gate: the first entry, `After BUILDER 0. <time>, KICKOFF TAKEN. node <version>, git <version>.`, pushed and read back from GitHub. A push that is refused is told to the owner in the chat, in plain words. | ALONE, the owner at the PC |
| 2 | First doctor `node tool\tools\relay-doctor.mjs --folder C:\render\snow-globe-4k`: graphics card as Chrome names it with the render's switches, Chrome, Node, git, FFmpeg with libx264 and aac, free room, sleep, a restart that Windows waits for. Report to `notes\doctor.txt`. What only the owner can change is told to him at once. | ALONE, the owner at the PC |
| 3 | Second entry: the doctor's report (`relay.mjs pc-say`). PASS or FAIL, it is sent. | ALONE, the owner at the PC |
| 4 | The programs of the render: `film\` with the kickoff's commit whole (one fetch of about 730 MB), `npm ci` with its cache in `programs\`, the build, whose `dist\build.json` must hold the engine mark of the kickoff, and `git status` that prints nothing. `send\` is made, empty. Third entry: the last lines and the seconds. A line that failed is named there and stops nothing. | ALONE, the owner at the PC |
| 5 | Runs once the line of "After a restart of yourself" and the reading line of "If the tool itself fails", so that a check of Claude Code that asks about them asks now. Then the word to the owner in the chat: what has run, that PC 1 to 3 are pushed and read back, and that he may leave. | ALONE; the owner leaves |
| 6 | `relay.mjs wait --after N`, again and again, 9 minutes a call, an `ALIVE` entry every 30 minutes by the tool. N is kept in `notes\builder-n.txt`; every entry begins `After BUILDER N.` with the time and its seconds. | WAITS for `RENDER PIN` |
| 7 | Takes the render commit into `film\`, reads its guide. `pin --expect`. | PASS: ALONE. FAIL: entry, WAITS |
| 8 | `setup` (packages, build), `doctor` (the machine with the film's own page). | PASS: ALONE. FAIL: entry, WAITS |
| 9 | `test`, the short test: twelve reference pictures drawn on the card at 3840 x 2160 and held against the committed references, 180 pictures in two stretches of the cut drawn, encoded and each held against its source, the rate of the render chosen, seconds a picture, forecast of hours and room, three sheets as JPEG. Entry with the report and the three sheets. | PASS: ALONE. FAIL: WAITS for `GO render` |
| 10 | `approve render --relay C:\render\snow-globe-4k\relay`: takes the kickoff when the test passed, a whole Builder entry with `GO render` after the failed verdict otherwise, and records which of the two, with the entry's number. This was "2.2 Brandon's yes, then the render". | ALONE |
| 11 | `render --relay C:\render\snow-globe-4k\relay`, again and again. The work runs in a process of its own; the line watches up to 9 minutes, then says RUNNING. Between chunks of 30 pictures the worker reads the Builder's log and ends at the next chunk on `STOP`. Every 30 minutes the line writes an entry: pictures done, seconds a picture, the hour it expects to end. A new Builder entry ends the watching at once so that it is read. | ALONE. `STOP` or FAIL: entry, WAITS for `GO render` |
| 12 | `check`: both files decoded whole: size, rate, counts, sound, every picture's time, the last 4,608 pictures of the one against the other, SHA-256. Entry with the report. | PASS: ALONE. FAIL: WAITS for `GO send` |
| 13 | `approve send --relay ...`: the kickoff when the check passed, a Builder entry with `GO send` otherwise, recorded. This was "2.5 Send the files to the remote team, only when Brandon says yes". | ALONE |
| 14 | Sending, with the tools of `SEND TOOLS`: parts under 50 MB, manifest, pushes of about 400 MB to `film/4k-parts`, retry and resume. Entry with the manifest's sums. | ALONE. No `SEND TOOLS` entry yet: WAITS |
| 15 | Waits. The Builder joins, proves the sums, shows the owner, and writes `THE JOB IS DONE`. A new `RENDER PIN` instead starts again at step 7. | WAITS |

After a restart Claude Code reads the kickoff, the README, the guide, both logs and `notes\builder-n.txt`, and looks with one line whether a line of the session before is still alive; its own entries say by their first words, `After BUILDER N.`, what was done already. From the render pin on `node tools/handoff.mjs status` names the step the records stand at and the next line.
A Builder entry may order the loop and the screenshot: `extras`, a word of a later render pin; the two films do not wait for it.

## The channel

Grammar, exported names, every command line, what the tool holds by itself (one line at a time in a clone, no entry twice, the push read back, no name of the user, one author and one trailer on both sides) and what is known and not mended, with the readers' names: `tools/relay/SPEC.md`. The texts: `tools/relay/README.md`, `tools/relay/KICKOFF.md`. The Builder's commands (point 8), run in a checkout of the repository:

```
node tools/relay.mjs init --tool <40 hex> --repo https://github.com/BrandonChurch93/Snow-Globe-Perplexity --branch relay/4k --render-branch render/4k --parts-branch film/4k-parts --dir <new folder> --push
node tools/relay.mjs builder-say --clone <channel clone> --text <file> [--files a,b]
node tools/relay.mjs pc-read --clone <channel clone> --after <N>
node tools/relay.mjs builder-read --clone <channel clone> --after <N>
node tools/film-parts.mjs join --repo <address or folder> --branch film/4k-parts --name "<file name>" --out <path>
node tools/film-parts.mjs sums --repo <address or folder> --branch film/4k-parts
```

`relay/4k` and `film/4k-parts` each carry a `vercel.json` of exactly `{"git":{"deploymentEnabled":false}}` from their first commit, written by the tool that makes the branch and held by a test and before every push.
`pc-read` ends with the age of the PC's last entry (`AGE:`), by which the Builder sees a PC that has gone quiet. A rehearsal of stage zero is run with `tools/relay/stand-in.mjs`, which takes its lines out of the two texts as they stand in the channel; the proof for Windows PowerShell is the hosted flow of `.github/handoff-proof`.

## For the helpers (order 583, FOUR)

- A, the parts: points 6 and 8 of order 581. `tools/film-parts.mjs`, `tools/lib/film-parts.mjs`, `tests/film-parts.test.ts`, node built ins only. Words: `send --film <render checkout> --clone <parts folder> --repo <address> --branch <name>` (the PC), `join` and `sums` as above (the Builder). `send` wants the PASS of `node tools/handoff.mjs pin --expect <pin>` run in `--film`, and the sums of `out/work/handoff/check.json` there: `{ pin, engine, planSha256, verdict, files: [{ name, path, bytes, sha256 }] }`.
- B, the reference pictures. At the commit that holds this page, on a machine with the repository's pinned browser and lavapipe (the tool says in one line if either is missing), after `npm ci` and `npm run build`, once for each F of 0, 500, 1098, 1500, 1728, 2268, 2800, 2952, 3300, 3744, 4200, 4607:
  `node tools/animatic.mjs --plan render/film/plan-cine-8a.json --format uhd --tier final --step 1 --join no --first F --last F --frames out/work/refs-581`
  Wanted back: the folder `out/work/refs-581` as it is (twelve PNG files and `frames.json`), with the SHA-256 of each PNG. The same line runs on the builder's own machine since 20:32 UTC; the two sets are held against each other.
- C, the opening at 3840 x 2160. Same commit, same machine, with the skills `synthetic-ui` and `synthetic-query-typing` loaded: `node tools/opening.mjs --master`. Wanted back: `out/work/opening/master/` and `out/work/opening/checks-master.json`.
- D, the channel's tool: `tools/relay/SPEC.md`, whole. The first doctor (`tools/relay-doctor.mjs`) is not part of D.

## The Mac

The same commands under `~/render/snow-globe-4k`. What does not hold there: Windows PowerShell and `npm.cmd`; the question whether the PC may sleep is asked of `pmset`; the card is the M4 Pro through Metal, on which nothing of this film is measured; the room is smaller, so the doctor's count of free room decides.

## Decided alone, and UNKNOWN

- Tier `final`, not the earlier masters' count of 96 samples for slow pictures: that rule lives in the earlier master tool and was not in the delivered finals. The frozen picture is the finals' picture.
- The rate of 50 Mbit/s for all pieces. If the weakest of the test's 180 pictures lies under 37 dB, the test takes 65 and then 80 Mbit/s and the render uses the rate the test recorded.
- Three folders of one commit each, not three clones and not one clone with three work trees: a folder then holds nothing that another commit brought, and what else lies on GitHub (the parts, the rehearsals) is never fetched.
- The plan and the sound lie under `render/film/`: `cut/` is frozen and they were tracked on no branch.
- MEASURED on hosted Windows (run 47012169669, Windows PowerShell 5.1, the pushes against a bare copy on the runner): 47 s from the kickoff's first line to PC 1 read back, 192 s to PC 3 read back; of these the fetch of the commit 15 s, `npm ci` 61 s and the build 51 s. UNKNOWN until his PC runs it: the same on his line and at the pace of Claude Code.
- UNKNOWN until his card draws: seconds a picture, the distance of his card's pictures from the references, the floor at 50 Mbit/s for pictures of this size.
