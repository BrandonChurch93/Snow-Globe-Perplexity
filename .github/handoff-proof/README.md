# The helpers of the proof workflow

`.github/workflows/handoff-proof.yml` proves the handoff of the render at 3840 x 2160 on a hosted Windows machine,
in Windows PowerShell 5.1. It starts by hand alone. The input `only` names which of the proving jobs run, and
with no word there none runs. The word `send` runs two jobs, `send` and `send-cases`. The last job, `the verdicts`,
runs every time.

| job | what it proves |
| --- | --- |
| `stage-zero` | the lines of the kickoff and of the channel's page: the folders, the gate, the first doctor, the programs of the render, the entries and the wait. With the input `relay` it runs them on a channel branch |
| `render` | the lines of `RENDER-ON-YOUR-PC.md`, from the check of the pin to the yes for the sending |
| `send` | the same lines with the pin of the render in the folder of the film, and after the yes the sending by `SEND-THE-FILMS.md`, as a Builder entry `SEND TOOLS` names it with the commit of the run: both small films go to a branch of the fixture on GitHub |
| `send-cases` | beside it, the launcher of the sending with the sender itself in the cases of its list: stop, no line of JSON, new-clone, wait, a call out of time, a hard end |

| file | what it does |
| --- | --- |
| `proof.ps1` | runs one line exactly as written, again while it answers RUNNING, and notes what came of it |
| `stage-zero.ps1`, `stage-zero-channel.ps1` | the flow of the job `stage-zero` |
| `render.ps1` | the flow of the job `render`, and of the job `send` up to the yes for the sending |
| `send.ps1` | the flow of the job `send` from the Builder entry `SEND TOOLS` to the entry THE FILES ARE SENT |
| `send-cases.ps1`, `send-cases.mjs` | the flow of the job `send-cases` and the program that lays its film and runs its cases |
| `held.mjs` | a measure of the job `render` that makes no verdict: what Node does with a file that another process holds |
| `stage-zero-lines.mjs` | takes the lines of a fenced block out of a text, by the heading it stands under |
| `stage-zero-verdict.mjs` | reads what the lines of a job did and writes its verdict |
| `verdicts.mjs` | in the last job, reads the verdict of every job and writes the one table of the run |

A line of Claude Code that a flow runs is taken out of the text that gives it to Claude Code, by its heading and
the number of its block, and is run as it stands there, in `C:\render\snow-globe-4k`, with what the text leaves
open filled in: the 40 characters of a commit and the number of the last Builder entry. Where the guide gives an
entry in words and no line in a block, the flow of the job `render` puts the line together, and its notes say so:
the three lines named below. The lines of the Builder are the flow's own, and the notes say so.

A flow runs each line with `[ScriptBlock]::Create`, in the Windows PowerShell 5.1 that the workflow starts. That
proves that Windows PowerShell 5.1 reads and runs the line. It does not prove how Claude Code hands a line to its
shell, and it does not prove the execution policy of the PC, which is UNKNOWN. The notes of the job `render` name
the policy of the hosted shell.

## What the job `render` puts in place of the real job

The notes of the job name each of these as A SUBSTITUTION OF THE PROOF.

- The channel is a branch of a bare copy on the machine. The channel's own tool makes it as the commit of the
  kickoff has it, with the texts of that commit. The flow writes the Builder's entries out of a second clone.
- The hosted machine has no graphics card. The check of the pin, `setup`, the first doctor, the five lines for
  FFmpeg and the doctor after them run as the PC runs them, and both doctors must fail: the first where the machine
  has no FFmpeg, the second because software draws. From the third doctor on the lines run with `HANDOFF_TEST` set,
  the switches of the tool's own tests: software may draw, and the film is made at the small size of those tests,
  960 x 540.
- The short test draws with the film's own draw tool. The pictures of the render come from the stand in of the
  tool's tests. The encoder, the pieces, the opening, the joins and the check of the two files are the real ones.
- For the render two more switches of those tests are set. The line of the render follows the work for 20 s a
  call, where the line of the PC follows it for 510 s. The render writes an entry of its own every 240 s, where
  the render of the PC writes one every 30 minutes.
- The flow writes the text of every entry of Claude Code, as UTF-8 without a byte order mark and with LF. What the
  file tool of Claude Code writes is not proven.
- The guide gives the line of an entry in a block at step 8 and at step 9 alone. The entry after a `STOP`, the
  entry of step 11 and the entry of step 12 it gives in words. The flow puts those three lines together: the
  page's line for an entry, then `--files` and the report of the step. Where the short test leaves no sheets, its
  line is the guide's, cut after the report.
- Step 14, the sending, is not run. The sending tools are no part of this commit.

What it proves beside the lines themselves:

- The folders `tool\` and `film\` are made at the commit the kickoff names, and `film\` is installed and built
  there. The two lines of the page then move `film\` to the commit of the render, which is another one, as on the
  PC. The flow reads the commit before and after, and that nothing is changed in the folder after the move.
- The first doctor of the kickoff runs as a line of its own, from `tool\` at the commit of the kickoff, and starts
  the installed Chrome by itself. The names in the folder of `chrome.exe` and in the folder of its `chrome.dll` are
  listed three times: before the flow starts a Chrome of its own, before that first doctor, and after the last line
  of the tools. A name born or gone between the second list and the third is a problem of the verdict: no Chrome
  that the doctor of the kickoff or the render's tool starts may lay a name beside the binary. MEASURED at d838f8e
  on the hosted machine, where Chrome is an installed one: the folder of `chrome.dll` held a folder `Extensions`
  from the start, and the second list and the third were the same 37 names. On Linux, with a Chrome unpacked from
  an archive that lacked that folder, the first doctor's start of Chrome laid it, empty.
- The line of step 7 with its blank still in it starts nothing: Windows PowerShell refuses it, and the row wants
  exactly that.
- FFmpeg 8.0.1, put under `programs\` by the five lines of the guide, runs there and has both encoders.
- After a doctor that the tool ends at a time limit, and after a render that a `STOP` ends, the flow lists the
  processes. It counts as the render's a process whose command line names the render folder, and the child that
  keeps the machine awake, known by the words it is started with. None of those may be left. A process that
  carries neither in its command line is not seen by this count. A second process looks on while the call runs,
  to show that there was a tree to end, and a Chrome that the flow started before the first line is still there
  afterwards. The limit is the middle of the seconds in which the doctor before it had its Chrome open, and the
  doctor after it must pass again.
- While the render that a `STOP` ends runs, the looks must have seen the PowerShell child that keeps the machine
  awake, and after it no new name may lie in the temp folder of the user: that child has its temp folder in the
  clone.
- After the `STOP` the render waits for `GO render`, and the sending waits for `GO send`.
- The render writes entries of its own into the channel. A render too short to write one is a problem of the
  verdict.
- The flow writes two words of the Builder that no line of it reads, one before the yes for the render and one
  behind the `GO`. One of the first two lines of the render must name the first as new. After the `GO` a line of
  the render must name the `GO` and the second word as new, and the first entry of the render must begin with the
  number of the `GO`, the last Builder entry a step had read.
- Node's cache of compiled code in the temp folder of the user, `node-compile-cache`, holds the same files and
  bytes after the last line of the render's tool as before its first: the tool tells every node process it starts
  to keep none. What the lines of the kickoff lay there, its first doctor and its `npm ci` and build, is measured
  and makes no verdict.
- The line that the guide gives the owner for the empty folders in his temp folder is run at the end. A machine
  does not always leave such a folder after a wait line: three hosted machines did, a fourth did not. So the flow
  lays one there itself, with a full folder of that form and an empty folder of another name. After the line no
  empty folder of that form may lie there, and the other two must be there still.
- `check.json` holds what the sending reads, and its bytes and sums are those of the two files by the flow's own
  reading.
- No text of the channel names the folder of the user.

What it measures and makes no verdict of:

- What is new in the temp folder of the user, by name and by what it is: a folder or a file, when it was made, and
  what a folder holds, in names and in bytes; with it the names that are gone since the look before, and the files
  and bytes of the whole temp folder and of Node's cache there, since a folder that grows is not seen by its name.
  It is listed before and after the first doctor of the kickoff, after the lines of the kickoff that install and
  build, after the doctors of the render, after the short test, after the render that a `STOP` ended, after the
  line that waits for a Builder entry, after the render that ended whole, and at the end. Beside it stands what
  lies in `out\work\t` of the clone, the folder the tool gives Chrome and the child that keeps the machine awake
  for their own temporary files. The first doctor, the lines that install and build and the line that waits are
  the kickoff's and have the temp folder of the user, so what they leave there is listed and makes no verdict.
  Other programs of the machine write there too, so the Chrome that the flow starts by itself is started with a
  temp folder of its own. At the end the flow says of each name that was new after the first doctor whether it is
  still there, and how large. MEASURED at d838f8e on the hosted machine: after the first doctor three new names
  lay there, `node-compile-cache` with 237,532 bytes and two temporary files of Chrome with 248,531 and 162,041
  bytes; at the next look four names were gone, and the files of that run do not say which; the line that waits
  left one empty folder, which was there at the end.
- What Node does with a file that a second PowerShell holds open with no sharing: a copy and a removal by Node
  itself, then the same with `tools/lib/handoff-win-fs.mjs` of the film loaded.
- What the execution policy of a PC does to the two lines of the guide whose commands Windows PowerShell 5.1 keeps
  in script modules, `Get-FileHash` and `Expand-Archive`: the line for the sum of FFmpeg and the line that unpacks
  it are run once more, each in a second Windows PowerShell started with the policy `Restricted` and with
  `AllSigned`. Each of those shells says its own policy first, and a script file of the flow, which both policies
  must refuse, shows that the policy is in force there. The page's two lines for Node use the same two commands.
  MEASURED at 5036cb2 on the hosted machine, whose own shell ran `Unrestricted`: both lines passed under both
  policies.

## What the jobs `send` and `send-cases` put in place of the real job

The job `send` runs everything the job `render` runs, so everything above holds for it too. The folder of the film
takes the pin of the render, which the workflow names, where the job `render` takes the commit of its run. After the
yes for the sending its notes name what stands in for the real job:

- The Builder of the proof is the flow. Its entry carries the line `SEND TOOLS` with the commit of the run, the path
  of the page, and the 64 characters after the word `SENDER`, which the flow reads off its own checkout of that
  commit with `node tools/send-films.mjs digest`. The flow then reads all three back out of the waiting line.
- The four lines of the kickoff that make `send\` run after the yes for the sending; on the PC they run in step 5 of
  the kickoff, before the render.
- The line of the page is run as it lies in `send\`, with the 64 characters of the Builder entry and the 40
  characters of the RENDER PIN entry. Two more words of it are other than on the page: the branch, a branch of the
  fixture `rehearsal/654-parts-<number of the run>`, which the kickoff of the proof names under THE BRANCHES; and
  the names, which are the two small films that the hosted machine drew, where the page has the films at
  3840 x 2160.
- The right to push comes from the token of the run, which `gh auth setup-git` hands to git after the render and
  right before the sending. On the PC it is the owner's own sign in. No other job is given a token.
- The entry THE SENDING GOES ON is due where the last entry is 20 minutes old. The two small films are sent in less,
  so a run notes it as NOT RUN.

The artifact `windows-send` holds, beside what the job `render` keeps, the record of the launcher under
`send-films`, the line as it was run, the page as it lay in `send\`, and the two small films under `films`, so that
the receiving end can hold what it joins against them byte for byte.

The job `send-cases` lays a film of its own: two files of random bytes, a `check.json` of the shape the render's
check writes, and a stand in for the word `pin` of the render's tool. The place of GitHub is a bare folder of the
machine, one for each case. The launcher and the sender are those of the commit of the run. A push is held by a hook
of that bare folder, a small program of Node that stays until the flow lets it go; Git for Windows starts it as a
child of the receiving git, so the tree that the launcher must end reaches down to it. The whole sending is run once
as a line of PowerShell, with the two dashes and the quoted words that the line of the page has.

## How a run is read

No run is read by its colour. It is read by the last lines of the log of each job, by the verdict of the job and
by the exit codes that the verdict names. The steps that do the work go on after a failure, so that the verdict
and the reports are written whatever happens; then a last step of its own, `red-unless-pass.mjs`, ends the job
red unless its verdict is PASS, and the last job of the run is red where a job before it is red. A red run sends
a mail of GitHub to the account that started it. The verdict of a job, PASS or FAIL with its first failing line,
is in its log, in the file `verdict.txt` of its artifact and in the summary of the job. A line passes when its exit code is the wanted one and it says what it
must. In the job `render` a line of the render's tool or of the channel's tool must say it in the last line of its
last call, the line that decides for Claude Code. A row that such a line must print above its last line, and what
any other line must say, is held against the whole output. The flows of the job `stage-zero` hold every line
against its whole output. A note that begins `PROBLEM:` is a problem of the verdict, and so is a wanted line that
never ran. A line that is made to fail and did fail is a passing line. The last job, `the verdicts`, needs every
other job and puts one table into the summary of the run and into the artifact `verdicts`: one row a job, PASS,
FAIL or NOT RUN. A job that wrote no verdict is a row NOT RUN, never a PASS.
