# Render the film on this PC

You are Claude Code on the render PC. A whole Builder entry named this commit with `RENDER PIN`, and you put `C:\render\snow-globe-4k\film` at it by the lines of the channel's README. This page is the guide of that commit. Read it whole before you run its first line.

The kickoff and the README hold as before: what holds, the folders, how an entry is written, how you wait, and what you do after a restart of yourself. This page adds the steps from the check of the pin to the sending of the two files. The owner is not at the PC, and no step asks him anything.

## What is made

| file | pictures | seconds |
| --- | --- | --- |
| `Snow Globe Seasons - With Prompt - 3840x2160.mp4` | 5,346 | 89.1 |
| `Snow Globe Seasons - Without Prompt - 3840x2160.mp4` | 4,608 | 76.8 |

Both are 3840 x 2160 at 60 pictures a second, with sound. The second is the cut of the film. The first is the same cut with the opening before it, 738 pictures in which the prompt is typed. The 4,608 pictures of the cut are drawn once, by the Google Chrome of this PC on its graphics card, and both files take them. The files land in `C:\render\snow-globe-4k\film\out\work\handoff\films`.

The marks of the film are those of the kickoff: plan cine-8a, plan hash f2af03666bd6ac307fce62e618dae395e2b28eab2a642dec1e8edd7ffdc1e5d8, engine mark 62116dac6f36b935.

The tool of this page makes these two files and no other film or picture for the owner.

## The rules, as the README has them

1. You write and delete nothing outside `C:\render\snow-globe-4k`, and the tool writes its files inside it. No sign in by you, no restart of the PC, no Windows setting, nothing that costs money, no stopping of a process you did not start. No token, password or environment is printed or written.
2. This page names no path for you to delete, so you delete nothing. The tool removes the pictures of a piece once the piece is encoded and proven; what it keeps, it needs. Never a finished film, a record, a log or a note.
3. Nothing is installed for the whole machine. What the render misses is put under `C:\render\snow-globe-4k\programs`, by the lines under "If a program is missing".
4. You write files in `notes\` alone, and nothing inside `film\` by hand.
5. Never end your turn while you render or wait.

Two things lie outside the folder and are not the tool's to move: the installed Google Chrome, which draws the film where it is installed and of which the tool changes nothing, and the caches that the driver of the graphics card keeps for shaders, where it will, for every program that draws; whether the drawing of this film adds to those caches on this PC, and how much, is UNKNOWN on Windows.

The tool itself writes inside the folder alone, and it tells the programs it starts to do the same where it can: the temporary files of every Chrome it starts, the profile of that Chrome and the temp folder of its helper that keeps the PC awake lie inside `film\`, npm and the build are told to keep no cache of compiled code, and no Chrome it starts lays a name beside the installed Chrome. The hosted Windows proof holds the tool to that with its verdict in four places: it fails when the temp folder of that helper is not there inside `film\` while the render runs, when a name is new in the temp folder of the user after a render that a STOP ended, when Node's cache of compiled code in that folder holds another count of files or of bytes after the last line of the tool than before its first, and when the folders of the installed Chrome hold other names after the last line of the tools than before the first doctor of the kickoff. Its other looks at the temp folder of the user fail nothing and only note what they count: those around the lines of the kickoff, after setup and the doctors, after the short test, after a wait line, after the whole render and at the end.

While you follow this page one thing more may be laid outside the folder, and you leave it there. Each wait line of the README starts a helper that keeps the PC awake. Where a wait ends within its first seconds, as it does when a Builder entry is there already, an empty folder of that helper may stay in the temp folder of the user, named with eight small letters and digits: on three hosted Windows machines one stayed for each such wait, on a fourth none. A job without a stop would leave about two of them, each of 0 bytes. What the kickoff's own lines laid in that folder before this page, the README names. The render's own helper has its temp folder inside `film\` and leaves none there. You remove none of them: rule 1 stands. The owner can, with this line in a PowerShell of his own, which takes away the empty folders of that kind in his temp folder and nothing else: `Get-ChildItem -LiteralPath $env:TEMP -Directory | Where-Object { $_.Name -cmatch '^[a-z0-5]{8}$' -and -not (Get-ChildItem -LiteralPath $_.FullName -Force) } | Remove-Item` The line knows that kind by the form of the name alone: it takes every empty folder in his temp folder whose name is eight characters long, each a small letter or a digit from 0 to 5, whoever left it; it takes no file and no folder that holds anything. Where no such folder was left, that line finds nothing to take and ends with code 0, as it did on the hosted machine that left none, and that is no fault.

## How every line of this page behaves

1. Every line is Windows PowerShell, run with your PowerShell tool as it stands, one line a call. No line leans on the folder you stand in. Give every line of this page a time limit of 10 minutes (600000 ms).
2. If the README had you put Node under `programs\`, write the whole path of that `node.exe` in place of the word `node` at the head of a line, as the README says.
3. The render's tool is `C:\render\snow-globe-4k\film\tools\handoff.mjs`. Each of its words ends with one last line, and that line and the exit code decide: `PASS:` with exit code 0, `FAIL:` with exit code 1, `RUNNING:` with exit code 3. Red text above it is no failure.
4. `RUNNING:` is no failure. The words `setup`, `test`, `render` and `check` do their work in a process of their own in the background. The line you ran follows that work for up to 9 minutes and then ends with `RUNNING:`. Run the same line again at once, and again, until its last line is `PASS:` or `FAIL:`. Nothing is started twice, and nothing finished is done again.
5. After every `FAIL:` write an entry with the last line word for word and the report of the word as a file. Then do what the last line says. Where it gives a line of this tool, run that line as it stands. Where it says to wait, or gives no line, wait for a Builder entry as the README says under "To wait".
6. Every word writes its report to `C:\render\snow-globe-4k\film\out\work\handoff\report-<word>.txt`. The lines above the last line name every file by its whole path.
7. This line may be run at any time, also while a word works in the background. It starts nothing. It prints the step the records stand at and the line that is next:

```powershell
node C:\render\snow-globe-4k\film\tools\handoff.mjs status
```

The steps are numbered 7 to 15, as `status` numbers them. Steps 0 to 6 were the kickoff's.

## Step 7. The check of the pin

Write the 40 characters of the `RENDER PIN` entry in place of `<the 40 characters>`:

```powershell
node C:\render\snow-globe-4k\film\tools\handoff.mjs pin --expect <the 40 characters>
```

Left as it stands, with `<the 40 characters>` in it, the line cannot run: Windows PowerShell refuses the `<` before anything starts, and the tool takes nothing but the 40 characters of a commit. The line that `status` names for this step holds the same blank.

The last line must be `PASS: pin <the 40 characters> engine 62116dac6f36b935 plan f2af03666bd6ac307fce62e618dae395e2b28eab2a642dec1e8edd7ffdc1e5d8`: the commit of the entry and the marks of the kickoff. Nothing is drawn before this line has passed. If it ends with `FAIL:`, or names other marks, draw nothing, run no other line of this page, write an entry with the last lines word for word, and wait.

## Step 8. The packages, the build and the machine

```powershell
node C:\render\snow-globe-4k\film\tools\handoff.mjs setup
node C:\render\snow-globe-4k\film\tools\handoff.mjs doctor
```

`setup` fetches the packages of this commit from npm's registry into `film\node_modules`, with npm's cache under `programs\`, and makes the build. Its `PASS:` names the engine mark 62116dac6f36b935. `doctor` reads this machine with the film's own page: Node, git, FFmpeg with its encoders, Google Chrome, the graphics card as Chrome names it, the free room on the drive, of which the render needs about 35 GB at its fullest, and one picture of the film drawn and read back. It changes nothing on the machine.

If the doctor's `FAIL:` says that a program is missing or too old, do what stands under "If a program is missing" and run the doctor again.

When both have passed, write one entry. Its first line: `After BUILDER N. <time>, PIN, SETUP AND DOCTOR PASSED.` Send the three reports with it:

```powershell
node C:\render\snow-globe-4k\tool\tools\relay.mjs pc-say --clone C:\render\snow-globe-4k\relay --text C:\render\snow-globe-4k\notes\entry.txt --files C:\render\snow-globe-4k\film\out\work\handoff\report-pin.txt,C:\render\snow-globe-4k\film\out\work\handoff\report-setup.txt,C:\render\snow-globe-4k\film\out\work\handoff\report-doctor.txt
```

Then go on at once.

## Step 9. The short test

```powershell
node C:\render\snow-globe-4k\film\tools\handoff.mjs test --relay C:\render\snow-globe-4k\relay
```

The test draws about 200 pictures of the film at 3840 x 2160 on the card. Twelve of them it holds against the reference pictures that travel with this commit. 180 of them, two stretches of the cut, it encodes, and it holds every encoded picture against its source. It chooses the rate of the render: the first of 50 and 65 Mbit/s at which the weakest picture lies 37 dB or more from its source, and 80 Mbit/s where neither reaches that. At 80 Mbit/s the test passes when the weakest picture lies 36 dB or more from its source, the floor that every piece of the render is held to, and fails under it. It measures the seconds a picture costs on this PC, and from them it says the hours the whole render will take, the size of the two files and the room on the drive. How long the test itself takes here is not known before it has run. Run the same line again while it says `RUNNING:`.

At its end write an entry, after a `PASS:` and after a `FAIL:` alike. Its first line: `After BUILDER N. <time>, THE SHORT TEST PASSED.` or `After BUILDER N. <time>, THE SHORT TEST FAILED.`, and under it the last line of the test word for word. Send the report and the three sheets of pictures with it:

```powershell
node C:\render\snow-globe-4k\tool\tools\relay.mjs pc-say --clone C:\render\snow-globe-4k\relay --text C:\render\snow-globe-4k\notes\entry.txt --files C:\render\snow-globe-4k\film\out\work\handoff\report-test.txt,C:\render\snow-globe-4k\film\out\work\handoff\test\test-sheet-1.jpg,C:\render\snow-globe-4k\film\out\work\handoff\test\test-sheet-2.jpg,C:\render\snow-globe-4k\film\out\work\handoff\test\test-sheet-3.jpg
```

On the sheets every reference picture stands beside what this PC drew. The lines above the last line name them as `SHEET 1 OF 3` to `SHEET 3 OF 3`. If they are not named there, the test ended before it could make them: send the report alone, with the line above up to `report-test.txt`, and say so in the entry. After a `PASS:` go on at once to step 10; the Builder looks at the sheets while the render already runs. After a `FAIL:` wait for a Builder entry.

## Step 10. The yes for the render

```powershell
node C:\render\snow-globe-4k\film\tools\handoff.mjs approve render --relay C:\render\snow-globe-4k\relay
```

Where the short test passed, the kickoff is the owner's word for the render, and this line records that. Where it did not pass, the line passes only when a whole Builder entry written after the test says `GO render`, and it records the number of that entry. If it ends with `FAIL:`, wait for a Builder entry, and run it again after one has come.

## Step 11. The render

```powershell
node C:\render\snow-globe-4k\film\tools\handoff.mjs render --relay C:\render\snow-globe-4k\relay
```

Run this line again and again while it ends with `RUNNING:`. The render takes hours; the short test said how many. Run no other line of this page while it works, but `status`.

What the work in the background does by itself:

- It draws the cut chunk by chunk, a chunk being a few minutes of drawing, the hardest takes first. It encodes each take beside the drawing as soon as its pictures are there. A take that is encoded and proven is a piece, and its pictures are removed then. What is whole is never made again, so a render that was ended goes on where it stood.
- Between two chunks, and every 5 minutes, it reads the Builder's log from GitHub. A `STOP` in a Builder entry ends the render at the next chunk. When GitHub gives no answer within 20 seconds, the render goes on and asks again after 10 minutes, then every 15 minutes, until GitHub answers.
- Every 30 minutes it writes an entry of its own into the channel: the pictures drawn, the seconds a picture, the pieces done, and the hour it expects to end. Its first words name the last Builder entry that a step has read, not one that only lies in the clone. While the line says `RUNNING:` you write no entry about the progress. An answer to a Builder entry you do write, as the README says under "When to write an entry".
- After the cut it makes the opening, joins the two files and ends.

One word in the records may look wrong and is not. The record of each folder of pictures, `frames.json`, names a software renderer. That field is written by the film's own draw tool, which is frozen with the film and names what it would start by itself. The pictures are drawn by the installed Chrome on the card: the report of the doctor names it in its row `what draws`, the reports of the test and the render in their line `draws on`, and those are the lines that count.

What you do at each last line:

- `RUNNING:` that names a new Builder entry, or several: the render goes on in the background. Read what is new with the README's line of "To wait", with the N of `notes\builder-n.txt`. Write the new N to that file and act on each entry; where one asks something, write your answer as an entry. Then run the render line again.
- `RUNNING:` otherwise: run the render line again at once.
- `PASS:`: both files are joined. Write an entry, first line `After BUILDER N. <time>, THE RENDER IS WHOLE.`, with the last line word for word, and with `C:\render\snow-globe-4k\film\out\work\handoff\report-render.txt` as a file. Go on at once to step 12.
- `FAIL:` that names a `STOP`: the render has ended as the Builder asked. Write the entry and wait. After a Builder entry that says `GO render`, run the render line again. It goes on where it stood.
- Any other `FAIL:`: as point 5 above says. Nothing finished is lost.

## Step 12. The check of the two files

```powershell
node C:\render\snow-globe-4k\film\tools\handoff.mjs check --relay C:\render\snow-globe-4k\relay
```

The check reads both files whole: the size, the pictures a second, the count of pictures, the sound, every picture decoded and each at its time, the last 4,608 pictures of the one file against the 4,608 of the other, and the SHA-256 of each file. It writes the record that the sending reads, `C:\render\snow-globe-4k\film\out\work\handoff\check.json`.

Write an entry at its end. First line: `After BUILDER N. <time>, THE CHECK OF THE FILES PASSED.` or `After BUILDER N. <time>, THE CHECK OF THE FILES FAILED.`, with the last line word for word, and with `C:\render\snow-globe-4k\film\out\work\handoff\report-check.txt` as a file. After a `PASS:` go on at once. After a `FAIL:` wait for a Builder entry.

## Step 13. The yes for the sending

```powershell
node C:\render\snow-globe-4k\film\tools\handoff.mjs approve send --relay C:\render\snow-globe-4k\relay
```

Where the check passed, the kickoff is the owner's word for the sending. Where it did not, the line passes only when a whole Builder entry written after the check says `GO send`. A `STOP` holds every step after it, each until a later Builder entry says `GO` for that step: after a `STOP` that a `GO render` answered, this line still fails until an entry says `GO send`. Its last line says so. Then write an entry and wait.

## Step 14. The sending

The two files go to GitHub in parts, by the sending tools. They are in `C:\render\snow-globe-4k\send` once a Builder entry has named their commit with `SEND TOOLS` and you have taken it by the lines of the README. If no entry has named it yet, wait for it; the films are finished and nothing is lost.

This is the line of the sending. It names the pin and the two files of this render, so that nothing else can be sent. Write the 40 characters of the `RENDER PIN` entry in place of `<the 40 characters>`. The repository and the branch are those of your kickoff, under THE REPOSITORY and THE BRANCHES, the parts of the finished films; if your kickoff names others than this line, write those of your kickoff. If the Builder's entry itself gives a line for the sending, that line rules.

```powershell
node C:\render\snow-globe-4k\send\tools\film-parts.mjs send --film C:\render\snow-globe-4k\film --clone C:\render\snow-globe-4k\parts --repo https://github.com/BrandonChurch93/Snow-Globe-Perplexity --branch film/4k-parts --author "Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>" --trailer "Co-authored-by: Perplexity <noreply@perplexity.ai>" --pin <the 40 characters> --names "Snow Globe Seasons - With Prompt - 3840x2160.mp4/Snow Globe Seasons - Without Prompt - 3840x2160.mp4"
```

This tool runs the check of the pin itself before it cuts anything and once more after the sending, and it sends only the two files that `check.json` names, with the sums that stand there. A call works for up to 8 minutes. Its last line is one line of JSON, and its exit code decides:

- 3 means `RUNNING`: run the same line again at once, as often as it takes.
- 15 means that the 8 minutes ended before a push did: run the same line again. If 15 comes three times running, write an entry with the last line and wait.
- 0 means that every part is on GitHub and proven.
- Any other code is a failure: write an entry with the last line and the line of red text above it, word for word, and wait.

After exit code 0 write an entry. First line: `After BUILDER N. <time>, THE FILES ARE SENT.` Under it the last line of the sending, word for word. It holds the sum of the manifest, by which the Builder proves at its end that it joins this very sending.

## Step 15. The end

Wait, as the README says under "To wait". The Builder joins the parts, proves the sums and shows the owner. The job ends with the line `THE JOB IS DONE` in a Builder entry, not before. A new `RENDER PIN` entry instead means a mend: take the new commit into `film\` by the lines of the README, read its guide from the first line, and begin again at step 7. Pieces that were proven stay where the new commit has the same marks.

## After a restart of yourself

Do first what the README says under "After a restart of yourself". If its line shows a `node.exe` whose command line holds `film\tools\handoff.mjs`, that is the render or another long word at work: stop nothing. Then run `status`, the line of point 7 above. Its last line names the step the records stand at and the line that is next, or says which word is at work in the background and gives the line that follows it. Run that line. A render that was ended by a restart of the PC goes on where it stood with the render line of step 11.

## If a program is missing

Nothing is installed for the whole machine. A program that the doctor misses is put under `C:\render\snow-globe-4k\programs`, without administrator rights, and the tool looks there first.

FFmpeg, when the doctor says that `ffmpeg` or `ffprobe` is missing, is older than 7, or lacks the encoder libx264 or aac. Each line as it stands, the second and the fourth with a time limit of 10 minutes (600000 ms):

```powershell
New-Item -ItemType Directory -Force C:\render\snow-globe-4k\programs
curl.exe -fsSL --retry 3 -o C:\render\snow-globe-4k\programs\ffmpeg.zip https://github.com/GyanD/codexffmpeg/releases/download/8.0.1/ffmpeg-8.0.1-essentials_build.zip
if ((Get-FileHash -Algorithm SHA256 C:\render\snow-globe-4k\programs\ffmpeg.zip).Hash -eq 'e2aaeaa0fdbc397d4794828086424d4aaa2102cef1fb6874f6ffd29c0b88b673') { 'PASS: the file is the one named here' } else { 'FAIL: the file is not the one named here' }
Expand-Archive -Force -LiteralPath C:\render\snow-globe-4k\programs\ffmpeg.zip -DestinationPath C:\render\snow-globe-4k\programs
C:\render\snow-globe-4k\programs\ffmpeg-8.0.1-essentials_build\bin\ffmpeg.exe -version
```

Go on after the third line only when it says `PASS`. After a `FAIL` unpack nothing, write an entry and wait. The first line of what the last line prints must begin with `ffmpeg version 8.0.1`. Then run the doctor again; it names FFmpeg as found in the folder programs of the render.

Node: the README has the lines, under "If Node is missing or too old".

git: this PC has git, since the kickoff ran with it. If the doctor says that it is too old, write an entry with the doctor's report and wait for a Builder entry. The lines of the README and the sending tools take the git of the machine, so a git under `programs\` would not reach them.

Google Chrome cannot be put under `programs\`: the film starts the installed Chrome alone. If the doctor misses it, write an entry that says so and wait for a Builder entry.

## On the Mac, the fallback

The same lines with `~/render/snow-globe-4k` for `C:\render\snow-globe-4k` and `/` for `\`, as the README says. If a program is missing there, write an entry and wait for a Builder entry.
