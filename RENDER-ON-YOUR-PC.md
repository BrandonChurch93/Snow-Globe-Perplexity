# Render the film on this computer

This file is for a coding agent working on Brandon's own computer. Follow it from the top, alone.
Another agent leads the project from far away and cannot see this machine.

The film is Snow Globe Seasons. Its release files are drawn at 3840 x 2160, 60 frames a second, on the
graphics card of this computer. This file makes four files on the Desktop:

| file | what it is |
| --- | --- |
| `Snow Globe Seasons - With Prompt - 3840x2160.mp4` | the film with its opening, 4,338 frames, with sound |
| `Snow Globe Seasons - Without Prompt - 3840x2160.mp4` | the film alone, 3,600 frames, with sound |
| `Snow Globe Seasons - Portfolio Looping Video - 3840x2160.mp4` | the loop, 480 frames, no sound |
| `Snow Globe Seasons - Portfolio Screenshot - 3840x2160.png` | the first frame of the loop |

With Brandon's yes, step 2 also sends copies of them to the remote team (2.5).

On Windows, Chrome draws the film through Direct3D 11. Before this file existed, the film's pictures had been
measured on Linux only, drawn in software. Step 1 is the first time this film is drawn by a Windows graphics
card. That is why step 1 draws a little, compares it, reports and stops.

## What Brandon says to the agent

Brandon saves this file into a folder of his choice, starts the agent in that folder and says: "Follow the file
RENDER-ON-YOUR-PC.md in this folder from the top, alone and exactly as written. Do step 1 only, then stop and give
me its report."

If an agent ends in the middle of the work (its window was closed, it stopped answering, the computer was
restarted), nothing is lost. Brandon starts a new agent in the same folder and says: "Read the file
RENDER-ON-YOUR-PC.md in this folder. Do what its part If you are started in the middle says, and nothing else."

Which copy of this file rules. Brandon's saved copy starts you. The clone of 1.2 holds its own copy, in the folder
`Snow-Globe-Perplexity`. Once the clone is there, its copy rules: read it there, and read it again after the pull
of 2.1, which may bring a newer one. Carry on in the newer copy at the step you had reached.

## Rules for the agent

1. Do not edit any file of the repo. Do not repair code, shaders, settings or tests. A fault is mended by the remote
   team. A shader that does not compile is such a fault: copy its message whole into what you give Brandon.
2. Do not commit and do not push. One line of this file writes to GitHub: the upload of 2.5. Run it only after
   Brandon has said yes to it and his yes is recorded by the approve line of 2.5.
3. Run only the commands written in this file, exactly as written, one line at a time. Use no other switches,
   set no variables, and do not join lines with `&&` or `;`. Two lines hold the place `<his words>`, the approve
   lines of 2.2 and 2.5: there you put the words Brandon wrote in the chat, and nothing of your own. Beyond these
   lines you do one thing only: you may open a report file this file names with your own file reader, to give
   its text to Brandon.
4. Ask Brandon only for a password, a sign in, or a system prompt that asks for his leave, and for what this file
   tells you, word for word, to ask him. Ask him nothing else and decide nothing for him.
5. When a line ends in `FAIL:`, look for its sentence in the table of the step you are in, and then in the table
   "What every line can say" of "Stop and recovery, one rule". Do the one thing that row names, as often as the
   row says and no more. If no row fits, or the row says stop: stop. Give Brandon the report whole, from the file
   whose whole path the tool printed in its line `THE REPORT`, and wait. Do not try another way.
6. Do step 1, then stop. Do step 2 only when Brandon says so in his own words, after step 1 has passed. You never
   decide that for him and you never write his words for him.
7. While a line answers `RUNNING:`, do not end your turn and do not start another line beside it. Run the same line
   again until it answers `PASS:` or `FAIL:`. If your turn ends against your will, that need not end the work,
   which has a process of its own: the part "If you are started in the middle" brings a new agent back to it.
8. Change no setting of Windows, of the graphics driver or of Chrome, and no registry value. Where a report names a
   setting, it is for Brandon to change.
9. Never mix the work of two computers. Copy nothing from another machine into the clone's folder `out`. The tool
   refuses frames that another graphics card drew. The folder `out` of the clone and every folder inside it are
   the tool's own: neither you nor Brandon puts a file or a link of his own into them.

## How every command here behaves

- Work in Windows PowerShell: it is on every Windows machine. Git Bash does as well once Git is installed, and
  every line is the same in both.
- Give every command a time limit of 10 minutes (600000 ms). No command here needs more in one go.
- Each `node tools/handoff.mjs` line answers inside that limit, and its last line is one of three words and a
  sentence:

| last line starts with | exit code | what it means | what to do |
| --- | --- | --- | --- |
| `PASS:` | 0 | the step is done and good | go to the next line of this file |
| `RUNNING:` | 3 | the work was alive in the background when the line answered | run the very same line again, as often as it takes. Start nothing else in between. Where its sentence says `Give Brandon this sentence, once, and go on`, write it to him too |
| `FAIL:` | 1 | the step did not pass | rule 5: the row that fits, or stop and give Brandon the report |

- Just above its last line each line prints where its files are, each by its whole path: always `THE REPORT`, and
  after the short test also `THE TEST FILM`, `THE SHEET OF PICTURES` and, when it failed, `THE FOLDER TO SEND`.
  When you tell Brandon where a file is, give him the path as it was printed. Never give a name or a folder you
  assume.
- The report is also printed, between `===== REPORT: ... =====` and `===== END OF REPORT =====`. The tool writes
  its reports itself, as plain UTF-8 text. Do not send a command's output into a file of your own.
- Long work (setup, test, render, check, upload) is started in a process of its own, so that a command that is
  cut off need not end it. What holds after a cut off is said in "Stop and recovery, one rule". Nothing is started
  twice and nothing finished is done again, but for the chunks 2.2 names: those of another build, and those of
  the opening where the opening pack of this clone is not the one they were made from.
- Every `node tools/handoff.mjs` line is run inside the clone's folder `Snow-Globe-Perplexity`. If node answers
  `Cannot find module` with a path that ends in `tools\handoff.mjs` or `tools/handoff.mjs`, you are not inside
  the clone. Do what "If you are started in the middle" says; it finds the folder or tells you to stop. If your
  shell forgets the folder between two commands, name the clone's folder as the working folder of each command
  in your own tool. Do not join lines to get there.
- Do not use WSL. The tool refuses to run in any Linux layer on Windows, because the film must be drawn by the
  Windows graphics driver.

### Stop and recovery, one rule

A word was stopped when its last line says `FAIL: "<word>" was stopped before it ended` (the computer slept or
restarted, a window was closed, a process was ended), or when your own command was cut off before any last line
came.

The rule is said here and at no other place of this file. After a stop, read the last sentence of the stop and
run the line it names, and no other. That sentence ends in one of three ways:

| the last sentence of the stop ends with | what you do |
| --- | --- |
| `Run the same line again` and the line of the word | run that line. Of the render the sentence adds that the line asks this machine again before it draws, and that it refuses with its reason and draws nothing where the machine does not pass. Such a refusal is a `FAIL:` of the render line, and 2.2 has its row |
| `Run the status line, which says where the work stands and which line comes next, if any: node tools/handoff.mjs status` | run the status line. Only the stop of a render ends so, and it says why before that sentence, which the status says again beside `WHERE THE WORK STANDS:`. The status names the next line beside `NEXT LINE:`. That can be the setup line, the doctor line, the test line, the render line, or none. Where it is the setup line, the doctor line or the test line, the stop has named it already before its last sentence, with the words `The line that mends this is ..., and the status will name it as the next line`: that tells you which line is coming, and not to run it from there. Run the status line all the same. Run the line it names, by the rules of its step, and not the render line in its place. Where it names none, do what its sentence beside `WHERE THE WORK STANDS:` says |
| `Do not run the line again: stop and give Brandon the report` | run no line. Stop and report. `status` then names no next line |

Where your own command was cut off before any last line came, there is no last sentence yet. Run the same line
again: it answers `RUNNING:` (the process of the work lives: follow it), the `FAIL:` of a stop (the rule above
holds), or the end of the work.

The tool counts the stops of a word itself, so you do not count them, and it never starts stopped work again in
silence: the line that finds the work gone says so with this `FAIL:`. The table of this part says at which stop
of each word the sentence names no line.

When a line finds stopped work, it first ends what that work left behind, and says so in a line that begins
`MEASURED: ended` and holds the words `left by the handoff`. When the tool clears stopped work, it only ends a
tool it started itself, what that tool had started, and a browser it recorded with this clone's own profile,
each known by its number and the time it was started. Do not close another Chrome window or process yourself.

Every start of the tool ends with one last line, `RUNNING:`, `PASS:` or `FAIL:`, inside ten minutes. Work that
died without a last word of its own leaves a `FAIL:` too, and the line `THE REPORT` beside it names a report that
holds the last lines the work wrote. A word that does its work inside the line itself (doctor, approve, deliver,
clean) and has not ended after 9 minutes ends itself with `FAIL: "<word>" did not end within 9 minutes ...`. Its
sentence ends with `Stop and give Brandon the report`: do that.

| word | its line | at which stop the sentence names no line | stop and report also when |
| --- | --- | --- | --- |
| `setup` | `node tools/handoff.mjs setup` | the second in a row | its `FAIL:` has no row in 1.3 |
| `doctor` | `node tools/handoff.mjs doctor` | it works inside the line and has no stop sentence. Cut off: run it again, once | it is cut off a second time, or its `FAIL:` has no row in 1.4 |
| `test` | `node tools/handoff.mjs test` | the second in a row | it ends in any other `FAIL:`. A test that ended in any other `FAIL:` is not run again, but for the one case 1.5 names, and then only on Brandon's word |
| `approve` | `node tools/handoff.mjs approve render <his words>` or `node tools/handoff.mjs approve upload <his words>`, with the words Brandon wrote in the chat (2.2, 2.5). Before it records a yes for the render it runs the doctor of 1.4 again: a Chrome window opens on the page of the build, draws one frame of the film as the doctor's probe, reads it back and closes by itself. No picture and no film is saved by that, and 1.4 names what the doctor writes. It starts no render. Before it records a yes for the upload it asks GitHub which repository this is and whether it is private, and it sends no file | it works inside the line and has no stop sentence. It is run once for each yes of Brandon's, and once more where it was cut off | it is cut off a second time, or its `FAIL:` has no row in 2.2 or 2.5 |
| `render` | `node tools/handoff.mjs render` | a second stop in a row with no more frames done since the stop before. The tool measures that itself at every stop: it counts what lies on disk for this render, the frames of the finished chunks and the whole frames in work that the next start keeps. A frame that was written just before the work was ended is counted too. Where the tool cannot count at a stop, that stop is not the last one | a row of 2.2 says stop |
| `check` | `node tools/handoff.mjs check` | the second in a row | it ends in any other `FAIL:` |
| `deliver` | `node tools/handoff.mjs deliver` | it works inside the line and has no stop sentence. Cut off: run it again, once. It is run once more after Brandon has closed a player (2.4) | any other `FAIL:` |
| `upload` | `node tools/handoff.mjs upload`. It sends only what is missing | the third in a row. After a `FAIL:` that is no stop it is run up to two more times | it fails three times in a row, or a row of 2.5 says stop |
| `clean` | `node tools/handoff.mjs clean` | it works inside the line and has no stop sentence. Cut off: run it again, once. It is run once more after the delivery line when a row of 2.6 says so | any `FAIL:` that has no row in 2.6 |
| `status` | `node tools/handoff.mjs status`. It may be run at any time, beside work in the background too. It draws no frame of the film and changes no record of the work: the one file it writes is its report, `out/work/handoff/report-status.txt`. It opens Chrome only where all of this holds: the records would name the render line, no work is alive, the stamp is whole, says that the film is released and lacks no reference frame, and what the doctor asks without a picture passes (the place and the machine, read from the system; node, npm, git, ffmpeg, ffprobe and Chrome; the stamp, the engine and the build; the room on the drive of the clone and on the drive of the Desktop). Then it opens Chrome for a moment on an empty page to ask which card draws, and closes it again: a Chrome window may open and close by itself, do not touch it. Where one of these does not hold it opens no Chrome: with no yes of Brandon's on record for the short test that passed here (the records do not name the render line then), beside work that is alive, with a stamp that does not say that the film is released, with a stamp that says so and still lacks reference frames (the status then says `the film is not released for its final render yet; step 1 only (the stamp still lacks the references of ...)`), and where a tool is missing or another of those rows of the doctor does not pass. The folder it makes for that Chrome among the temporary files is taken away before the line ends. Where the tool cannot take it away, the folder stays where it is, and the status says so in its sentence beside `WHERE THE WORK STANDS:` with the words `the folder of this look could not be taken away` and the path of the folder: leave it there, and give Brandon that sentence. What Chrome itself keeps in the home folder stays there (measured on Linux, where the tool's own tests run: caches of fonts and of the graphics library, and a few small files of Chrome's own; not measured on Windows or macOS) | it has no stop sentence, and is run as often as needed | it answers `Cannot find module` inside the folder `Snow-Globe-Perplexity` |

Two answers are no stop:

- `RUNNING:` is the answer of work whose process was alive when the line answered. Run the same line again.
  Its sentence says what the tool knows of that work then and no more, and the table below has its rows.
- `FAIL: "<word>" is still at work in the background` says that another word of the tool is still at work, which
  can happen after a restart of the agent. It is no failure of the line you ran. Run the line that sentence names
  until it ends, then go on where you were. This is the one `FAIL:` that needs no report.

What a `RUNNING:` says of the work. The work in the background writes a heartbeat every 20 seconds and at every
start and end of a tool, and the sentence says what the last one holds and how old it is (`by its heartbeat of
... ago`): that was so then. The last look is the last `RUNNING:` of this work or, where there was none yet,
the start of the line that answers:

| the RUNNING says | what the tool knows | do this |
| --- | --- | --- |
| `and nothing is wrong: by its heartbeat of ... ago the tool at work, ..., has moved since the last look` | a tool that is watched has moved since the last look: it was started, wrote a line that tells of work, finished a frame, or a file of the work grew. The heartbeat that says so is a minute old at most | run the same line again |
| `By its heartbeat of ... ago the tool at work, ..., has moved since the last look`, with no word that nothing is wrong | the same by a heartbeat that is older than a minute: the work has written none since | run the same line again. A line that finds the heartbeat 15 minutes old does not answer `RUNNING:` any more: it says a `FAIL:`, the one of a stop or one that has its row in the table below |
| `the tool at work, ..., has not moved since the last look, ... ago: it had not moved for ... at that heartbeat` | a tool that is watched did none of these since the last look. That alone is no fault: one frame can take longer than one look. The sentence names the time after which the tool ends such work by itself, and the part on the one stop the tool makes itself, below, says how | run the same line again |
| `the tool at work, ..., is not watched, so no time ends it, and it had written no line for ...` | the process of the work lives, and the tool it started is one that is not watched: the encode of a whole film and the collecting of its chunks, which read a whole film and write no line meanwhile, npm and the build in the setup, and ffmpeg where it makes the sound of the short test. The tool knows no more of it than for how long it has written no line | run the same line again |
| `no tool that it started is at work: it does a part of its own, which is not watched, so no time ends it, and it had written no line for ...` | the process of the work lives and does a part itself, between two tools: it asks what the doctor asks, reads and compares files, or sends files. The tool knows no more of it than for how long it has written no line | run the same line again |
| one of the last two, and then `That is as long as watched work may stand still on this machine (...). Give Brandon this sentence, once, and go on` | the same, and that silence has reached the time after which a watched tool would have been ended. The tool does not know whether this work is well | write the whole sentence to Brandon in the chat, word for word, and run the same line again without waiting for his answer. Do that once for each part of the work that says so, not at every answer. End no process yourself. If Brandon tells you to stop following, stop and wait for him |
| `its process lives, and no heartbeat of this start says yet what it does` | the work was started a moment ago and has written no heartbeat of its own yet | run the same line again |

What every line can say. These sentences can come from any line of the tool, in every step, and each has its
row here:

| the FAIL says | do this |
| --- | --- |
| `the packages are not installed yet. Run this line first: node tools/handoff.mjs setup` | run the setup line as 1.3 says, until it passes, then the same line again |
| `"<word>" is still at work in the background` | no stop, as said above: run the line that sentence names until it ends, then the same line again |
| `... Run the same line once more: ... If it says this again, stop and report` (the work could not be started in the background, or the printed lines of the run before this one could not be put away) | run the line that sentence names once more. If it says the same again, stop and report |
| `... Brandon moves or renames what lies at ..., then the same line is run again` (something that is not the tool's lies at a place of the tool) | stop and give Brandon the sentence word for word. Do not move, rename or delete what lies there yourself. When he writes that he has done it, run the same line again, once |
| `the last "<word>" gave no sign of life for ... min. Process ... lives under the number of its record and is left alone ...` | stop and report. Start no line and end no process yourself |
| `process ..., on record as ..., lives and is left alone: ... Its record stays. Nothing is started beside ...` (a process on the tool's records that the tool could not show to be its own, or that lived on after the tool sent it the end) | stop and report. Start no line and end no process yourself |
| `"<word>" did not end within ...` | stop and give Brandon the report |
| `the tool itself stopped on an error ...` | stop and report |

One stop the tool makes itself. Work in the background that stands still is ended by the tool: when a tool it
started has written no line, finished no new frame and written no file of the work for 45 minutes (longer on a
machine whose short test showed that a frame of the film takes long there or that healthy work is silent for
long; the report of that test names the time), the work ends that tool, all that the tool had started and the
browsers it recorded, and the last line says `FAIL: "<word>" was stopped before it ended: it stood still`, with
how long nothing moved, which tool stood still and the last line that tool wrote, if it wrote one. A line in
which a tool says that it waits for another render of this clone, or that a frame is overdue, does not count as
a line here, and a file that another program writes does not count as a file of the work. It is a stop like
every other: it is counted, nothing finished is lost, and the rule above holds for it. Work that is not watched
is never ended so: the table of `RUNNING:` above names it, and says what you do when it is silent for as long.

The tool says an end only after it has looked and found the process gone. Each process is ended by its own
number and the time it was started, and so is each one that a tool on the records had started: the tool reads
what hangs under that tool before it ends it. Where a process on its records, or one that such a tool had
started, still lives and the tool cannot show that it is the tool's own, the tool leaves it: the last line gives
the number of that process and why it was left, and its record stays. A stop that left such a process names no
line: it ends with `Do not run the line again: stop and give Brandon the report`, at the first stop too. For as
long as that process lives, the status names it again and names no next line, and no work is started beside it:
a line that would start work is refused with the row above (`Nothing is started beside ...`). Stop and report
then. Where the process under a number is shown to be another one than the record means, the tool says so with
the number, leaves that process alone and takes the record away.

A Chrome that the tool opened and that does not close when the tool asks it to is ended by the tool itself.
The tool ends the one process it started itself directly, and each process which that Chrome started by its
number and the time it was started. In a render, a test or the doctor that is after 20 seconds, and the tool
then writes a line that begins
`Chrome (process <number>) did not close within 20 s when the tool asked it to, so the tool ended it itself`,
with what was ended and what was left. Where the status or a stop opened a Chrome for one question it is after
5 seconds. A Chrome that has not opened after 150 seconds (30 seconds for that one question) is ended the same
way, and so is one that is still open when a tool of the handoff ends by an error or is interrupted. A Chrome
that opened and then does not answer what the tool asks it about itself within 150 seconds is given up: the
tool asks it to close, ends it as said above where it does not, and says so in a sentence that begins
`Chrome (process <number>) opened and did not answer the tool's questions about itself`. One limit stays, at
the start of a Chrome. The library that starts Chrome for the tool can give a start up by itself while that
Chrome still runs. It then asks that Chrome to close, and where it has not closed after 30 seconds the library
ends it its own way, before the tool can. On Windows that way is the program taskkill with /T and /F on the
number of that Chrome: it ends every process that Windows lists as started under that number, and what those
started, and the library does not ask when each of them was started. On macOS and Linux it is a signal to the
group of processes that the library made for that Chrome alone.

When the stop of a render names the status line. Before the stop of a render names the render line, the tool
asks what the render line itself asks before it draws, as far as that can be known without drawing a picture:
whether the build and the opening pack are still the ones of the short test (the tool measures whether they
differ; it does not measure why, and names no cause), whether the pack on disk may be used, whether a yes of
Brandon's for the short test that passed here is on record, whether the tools the doctor asks for are there,
and whether the stamp, the card that draws, its driver, Chrome, the final mixes and the room on the drive are
what the line needs. Where one of them says no, the sentence says `Its line is not the
next one` or `Its line would be refused now`, then why and what mends it in the words the status says beside
`WHERE THE WORK STANDS:`, and it ends with the status line. Where the status will name the setup line, the
doctor line or the test line, the stop names that line too before its last sentence, as the line that is
coming: you run the status line first all the same. The stop is counted like every
other. The status line asks the same before it names the render line, and it names the line that comes next as
the rule above says. Where the tool could not look at all of it (Chrome could not be opened for the question
or did not answer in time, or another step of the look failed), the stop and the status say so, with the reason
and with how long the look waited. Where nothing else refuses the render line, they name it by the records and
say what could not be looked at. Where something else refuses it, they say both, and they do not say that what
they name is all that stands in the way.

## If you are started in the middle

Do this when you are a new agent and the work was begun before you (Brandon tells you so), or when you do not
know where the work stands. Start nothing by a guess: not the render, not the setup.

```
node tools/handoff.mjs status
```

- It ends with `PASS: this is the clone of the film, at ...`. You are inside the clone. Its report says how each
  word last ended here, and its line `NEXT LINE:` names the line that comes next. Read the clone's copy of
  this file, go to the step that holds that line, and carry on there by its rules. If it says `NEXT LINE: none`,
  do what the sentence beside `WHERE THE WORK STANDS:` says. Mostly that is: give Brandon a report and wait.
- Its sentence beside `WHERE THE WORK STANDS:` names `the opening pack` of a word and says that `the stamp of
  this clone names` another one. The film here was tested or rendered with another opening pack than the stamp
  names now. That is what the tool measured: the two differ. It does not measure why, and names no cause. A
  pull that brought another pack is one example of how that can come about, and not the only way. That is no
  failure. Follow its `NEXT LINE:`. It names the short test where the test on record passed with the other
  pack (1.5 and 1.6 hold, with their stop), and the render line where the short test has passed with the pack
  of this clone and Brandon's yes for that test is on record (2.2). Where a render was stopped before that, the
  sentence begins `"render" was stopped before it ended, and its line is not the next one`: that is the status
  after a stop, and "Stop and recovery, one rule" says what is done with its `NEXT LINE:`. The check, the
  delivery, the clean and the upload say
  `another opening pack` in a `FAIL:` for the same reason, and their sentence names the status line: run it and
  follow it. (Of a film whose record names no pack at all they say that it `does not name the opening pack`, and
  name the same line.)
- Its sentence says that the line of a word `was refused before anything was drawn or compared`. That is no
  test that failed, and the sentence holds the words of the refusal, which say what to do. A line that is
  refused writes its report into a file of its own name (its `THE REPORT` line names it) and leaves the report
  and the records of the line that passed before it as they were, so a yes of Brandon's that was given on a
  passed test still counts. When the reason is gone (for the opening pack: the pack in the clone is the one the
  stamp names again), the status line says what is true then and names the next line.
- node answers `Cannot find module`. You are not inside the clone. Run the line below once, then the status line
  again.

```
cd Snow-Globe-Perplexity
```

- The `cd` line fails because there is no such folder: nothing was cloned here. Begin at 1.1.
- The status line answers `Cannot find module` inside that folder too: the folder is no whole clone. Stop and
  report. Delete nothing.

## Step 1 on Windows: install, check, short test, report, stop

Step 1 draws about two seconds of the film and nothing more. It may be run before the film is released.

### 1.1 The two programs everything else needs

```
git --version
node --version
```

Good: `git version 2.25` or newer, and `v20.19` or newer of 20, `v22.12` or newer of 22, or `v24` and up.

Bad, and what to do:

- git is not found or too old. Run:

```
winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements
```

- node is not found or too old. Run:

```
winget install --id OpenJS.NodeJS.LTS -e --source winget --accept-package-agreements --accept-source-agreements
```

A winget line is good when its last line is `Successfully installed`, or
`No newer package versions are available from the configured sources.` (the program was there already; winget
ends with an exit code that is not 0 then, and that is no failure). Windows may show a prompt that asks for leave
to install: that is for Brandon to answer.

After a good winget line, ask for the version again. A program installed a moment ago is found only by a terminal
opened after the install. If `git --version` or `node --version` still finds nothing, or still answers with a
version that is too old, do not install again and do not look for another copy. Stop and tell Brandon, word for
word: "Git or Node was installed just now, and this terminal does not see the new one yet. Close this terminal
window, open a new one, start the agent again and give it the same task. Nothing is lost." Then wait.

If the version is still not found or still too old after that new start, an older copy on this machine comes
first. Stop and report the line and its answer. Do not remove or move anything.

If a winget line ends in anything else than the two good last lines, stop and report its last lines. If `winget`
itself is not found, stop and report that.

### 1.2 The clone

First find out where you stand:

```
node tools/handoff.mjs status
```

- node answers `Cannot find module` with a path that ends in `tools\handoff.mjs` or `tools/handoff.mjs`: you are
  not inside a clone yet. At a first start that is the answer to expect. Go on with the three lines below.
- It ends with `PASS: this is the clone of the film, at ...`: you are inside the clone already, because you were
  started again. Skip the three lines below and go to 1.3.

```
git clone --filter=blob:none --single-branch --branch main https://github.com/BrandonChurch93/Snow-Globe-Perplexity.git Snow-Globe-Perplexity
cd Snow-Globe-Perplexity
node tools/handoff.mjs status
```

Good, all three together: the clone line ends with exit code 0 (it takes a minute or two), the `cd` line gives
no error, and the status line ends with `PASS: this is the clone of the film, at ...` and the folder. That last
line is the proof that the tool stands in the folder. The clone is not judged by the words git prints.

Bad, each with the one thing to do:

| what you see | do this |
| --- | --- |
| the clone line says `fatal: destination path 'Snow-Globe-Perplexity' already exists and is not an empty directory` | the folder is here from an earlier start. Run the `cd` line and the status line. The status line says whether it is whole |
| the status line, run inside the folder, answers `Cannot find module` | the folder holds no tool: a clone that did not end, or a folder of another kind. Stop and report. Delete nothing and do not clone again |
| the clone line says `fatal: Authentication failed`, `fatal: repository ... not found` or `fatal: could not read Username` | the sign in, below |
| the clone line ends with any other `fatal:` line or any other exit code than 0 | stop and report its last lines. Delete nothing |
| the `cd` line fails | there is no folder, so the clone did not happen. Stop and report |

Run the clone in the folder you were started in. A folder with spaces in its name is fine. Everything the render
writes goes into the clone, so the clone must lie on a drive with room: the doctor of 1.4 says how much is needed
and how much is free there. If it is too little, that is for Brandon: he starts you again in a folder on a larger
drive, and you begin at 1.2 there.

The sign in. The repo may be private by the time you read this. Then git needs Brandon's GitHub account once:

- Git for Windows opens a small window by itself that says `Connect to GitHub`. Tell Brandon, word for word:
  "A GitHub sign in window has opened. Please sign in." Wait for the clone to end. Git keeps the sign in, and no
  later line asks again.
- If no window opens and the clone ends with one of the three `fatal:` lines of the table, stop and tell Brandon,
  word for word: "The clone needs your GitHub sign in and no window opened here. Please open a PowerShell window
  of your own in this folder, run the clone line below, sign in when it asks, and tell me when it has ended."
  Give him the clone line and the whole path of the folder you are in. When he says it is done, run the `cd` line
  and the status line, and judge them as above.
- After a sign in that failed, git takes its unfinished folder away by itself. If a folder is left all the same,
  the first two rows of the table say what you see and what to do. You delete nothing; a broken folder is for
  Brandon to remove.
- What is known of this: the clone of the public repo was run on Windows and macOS test machines and asked for no
  sign in. The sign in of a private repo was tried on no test machine, because it needs Brandon's own account.

### 1.3 Setup: the packages and the build

```
node tools/handoff.mjs setup
```

Good: `PASS: the packages are installed and the build is made, engine <16 signs>, the stamp's`. A few minutes.
The 16 signs are the engine hash: a sum over everything that draws the film. `the stamp's` says it is the same
hash that `render/STAMP.json` in the clone records, so this clone draws the film the references were made from.

The setup works in the background. While it works it answers `RUNNING:`: run the same line again each time,
until its last line is `PASS:` or `FAIL:`.

Bad, each with the one thing to do:

| the last line says | do this |
| --- | --- |
| `FAIL: "setup" was stopped before it ended` (sleep, a restart, a closed window), or your command was cut off | a stop: "Stop and recovery, one rule" is the whole rule for it |
| `this is Node ..., and the build needs ... Install it with this line, open a new terminal and run setup again: ...`, or `npm was not found beside ... install Node again with: ...` | run the line that sentence names, which is the node line of 1.1, and go on as 1.1 says after a winget line. When `node --version` answers with a version that is new enough, run the setup line again |
| any other `FAIL:` with the reason | stop and report |

### 1.4 The doctor: what this machine is

```
node tools/handoff.mjs doctor
```

It reads the processor, the memory, every video card with its driver, the system, the tools, the free disk on the
drive of the clone and on the drive of the Desktop, and whether Windows waits for a restart, from the machine
itself and prints them. It opens Chrome in a window, as the render will, and prints what draws the page.
A Chrome window opens and closes by itself. Do not touch it.

On that page the doctor draws one frame of the film as its probe and reads it back: frame 0 of film B, with one
sample. The row `one picture` of its report says so. It saves no picture and no film. What it writes beside its
report, its record and its log: what the shader compiler said, in `out/work/handoff/shader-messages-doctor.txt`
(and, where a shader wrote a message, the shaders in the folder `shaders-doctor` beside it), and the cache of the
simulation that the page fills, in `out/work/simcache`. Like every line but `status`, it also keeps the list of
the folders that the tool made, or took for its work where nothing lay: `out/work/handoff/trees.json`. By that
list the doctor, the short test, the render and the clean know a folder as the tool's own before they empty, move
or remove it. A folder at one of their places that the list does not name is not touched: the line ends with
`FAIL:` and names its path.

Good: `PASS: this machine can draw the film: ...` with the name of the graphics card that draws.

The doctor reads the video cards from Windows and the name of what draws from the page itself. The page must draw
on the strong card of this machine (an NVIDIA card before an AMD one, and of two cards of one maker the one with
more memory), named by the model words the system gives it. Nothing about the card is written into the tool.
Intel graphics stand last: the page is held to them only on a machine that has no NVIDIA, AMD or Apple card. Where
two cards carry one name, the doctor counts them one by one and says so in a `LOOK` line: the name of what draws
cannot tell them apart.

A report may end with a block `TO LOOK AT`, each of its lines beginning with `LOOK`. That is no failure and you go
on. Give the block to Brandon with the report, as it is.

Four of these lines bear on a render of hours. You mend none of them and change no setting for them. Brandon
reads them, and his yes for the full render (2.2) covers the ones that are still open then:

- `this machine runs on its battery now ...`. A render of hours needs mains power.
- `Windows waits for a restart ...`. A restart in the middle stops the render. Brandon restarts the computer when
  he chooses. After a restart a new agent begins at "If you are started in the middle".
- `the Desktop of this machine is inside OneDrive ...`. The test film, the sheet of pictures and the four files
  are written into a folder that OneDrive copies to the cloud.
- `the version of the card's driver could not be read ...`. The tool then cannot see a driver that is updated
  between the test and the render.

Under its table the doctor also prints what the shader compiler of this machine wrote about the film's shaders,
and what the graphics card answers to a list of small sums (the maths probe). Both are for the remote team. They
are marked `noted` and fail nothing: a shader that warns still compiles and draws. Only a shader that does not
compile fails the doctor, and then its message is in the report in full.

Bad, each with the one thing to do:

| the FAIL says | do this |
| --- | --- |
| ffmpeg or ffprobe is missing or too old (`ffmpeg ... Install it with this line, then run the doctor again: ...`, or `ffprobe ... Install it with this line, then run the doctor again: ...`) | run the ffmpeg line below, then the doctor again |
| Chrome is missing or too old (`chrome ... Install it with this line, then run the doctor again: ...`) | run the Chrome line below, then the doctor again |
| git or node is missing or too old (`git ... Install it with this line, then run the doctor again: ...`, or `node ... Install it with this line, then run the doctor again: ...`) | run the line of 1.1 for that program, which is the line the sentence names, and go on as 1.1 says after a winget line. Then run the doctor again |
| `the build is not made for this engine yet. Run this line first, then the doctor again: node tools/handoff.mjs setup` | run the setup line as 1.3 says, until it passes, then the doctor again |
| the page draws in software (`the page draws in software ...`) | stop and report. The film is never drawn in software |
| the page draws on another card than the strong one (`the page draws on ... The film must be drawn on ...`) | stop and report. The report says which Windows setting Brandon can change. When Brandon says he has changed it, run the doctor line again and go on from there |
| too little free disk, on the drive of the clone or on the drive of the Desktop (`... GB free on the drive of the clone, and ... GB at its fullest ...`, or `the drive of the Desktop ... has ... GB free ...`) | stop and report. The report says how much is needed and on which drive. When Brandon says he has made room, run the doctor line again |
| the engine hash differs from the stamp's (`the engine here is ... and the stamp was made for ...`) | stop and report. Do not pull, reset or edit anything |
| this is WSL or another Linux layer (`this terminal is a Linux layer inside Windows (WSL) ...`, or `this machine runs ...`) | stop and report. Open PowerShell or Git Bash on Windows itself |
| `"<word>" is still at work in the background` | no stop: run the line that sentence names until it ends, then the doctor again |
| `the machine could not be read ...`, `npm: not found beside this node`, `the stamp is not whole ...`, `the room on the drive of the Desktop ... could not be read ...`, `Chrome could not open the page of the build ...`, `the page got no WebGL at all ...`, `this card draws no picture of ...`, `the page wrote ... while it loaded and drew ...`, `the page could not draw its first picture ...`, `the first picture came back wrong ...`, or `the graphics context of the page was lost ...` | stop and report. The tool names no line for these, and you try none |
| anything else | stop and report |

```
winget install --id Gyan.FFmpeg -e --source winget --accept-package-agreements --accept-source-agreements
winget install --id Google.Chrome -e --source winget --accept-package-agreements --accept-source-agreements
```

The doctor names one missing program at a time. If both are missing, it names ffmpeg first and Chrome after it:
install what it names, then run the doctor again, each time.

The tool looks in the places winget installs to, so after a good winget line run the doctor again in the same
terminal. If the doctor says the same thing again after a good winget line (the program is still not found, or an
older copy still comes first), do not install a second time: stop and report. A winget line that ends in anything
else than the two good last lines of 1.1 is also a stop and report.

### 1.5 The short test

```
node tools/handoff.mjs test
```

It draws a few single frames and about two seconds of the film at 3840 x 2160, at the quality of the final
render and through the same code. It compares the frames with reference pictures, joins the two seconds into a
short film, and measures how long the whole render will take here. Before it draws it prints how long the test
itself is expected to take. Chrome windows open and close by themselves. Do not touch them. The tool keeps the
computer awake by itself while it draws; you change no power setting.

It answers `RUNNING:` every few minutes: run the same line again each time.

Before you run it, tell Brandon, word for word: "The test opens Chrome windows for some minutes. Please do not
minimize them, do not lock the screen and do not start a game until I say it is done."

How the frames are compared, and why so:

- The reference pictures were drawn on a Linux machine in software. A graphics card under Direct3D 11 (Windows)
  or Metal (macOS) rounds its sums a little differently, so the same frame comes out a level or two apart in many
  pixels and further apart along thin bright edges. A frame is therefore never asked to be equal to its reference.
- Each frame is measured three ways. The whole picture at half size, and two cuts of 960 x 540 at full size, must
  each reach a floor in PSNR (how close the pixels are, in dB, higher is closer). The same pieces must reach a
  floor in a coarser measure, the PSNR of the means of 8 x 8 pixel blocks, which a shift of one pixel hardly
  moves. A region of the glass must keep its mean brightness and must not turn white.
- The floors are written in `render/STAMP.json` and printed in the report beside every number: 38 dB for the
  whole picture and 40 dB for it in blocks, 40 dB for a cut and 44 dB for it in blocks. The glass region may lie
  0.01 from its reference in brightness (on a scale of 0 to 1) and may hold half a percentage point more of near white
  (of every 1,000 pixels of the region, 5 more than in the reference).
- Why these: the same frames were drawn at 3840 x 2160 on two test machines, through Direct3D 11 on Windows and
  through Metal on macOS, and compared with the references. Each of the four floors in dB is the midpoint,
  rounded to a whole dB, between a wrong picture and the careful case of a right one, both at film B frame 720:

  | measure, in dB | wrong picture | careful case | midpoint | floor |
  | --- | --- | --- | --- | --- |
  | the whole picture | 36.83 | 39.15 | 37.99 | 38 |
  | the whole picture in blocks | 38.44 | 42.08 | 40.26 | 40 |
  | a cut | 38.42 | 41.84 | 40.13 | 40 |
  | a cut in blocks | 40.68 | 46.99 | 43.84 | 44 |

  The wrong picture is that frame from an engine one small mend apart. It fails all four floors. The careful case
  is a card that stands as far from one test machine as the other test machine does, with that distance on top of
  the one measured to the reference. On the two test machines themselves a right picture reached 40.5 dB or more
  for the whole picture, 43.1 in blocks, 43.1 for a cut and 47.9 for a cut in blocks, and its glass lay within
  0.001 of the reference. A frame that is wrong in a bigger way (a layer missing, white glass, a flat or empty
  picture) falls far under the floors. Every measure behind the table, the run that made it and how the careful
  case is worked out stand in `render/STAMP.json` under `floorsFrom`, so the floors can be worked out again.
- Some fine noise in the film (the runs of water on spring's glass, the grain of moss, the lumps of the table,
  sparkles) is worked out by the graphics card itself, and each kind of card works it out a little differently.
  Such a place looks the same in kind on every machine and has its streaks and grains at other places. So the
  film this computer renders carries its own card's pattern there, not the cloud's. Of the frames measured, the
  one with spring's wet glass stood nearest its floors, on both test machines.
- Those two test machines have no real graphics card, so no NVIDIA card was measured. No real graphics card has
  drawn a reference of this film yet: step 1 on this computer is the first time, and that is not known to go well.
- Which frames this test compares is written in `render/STAMP.json`, and the test prints it in two lines of its
  report, which begin `references kept:` and `what a pass of this test rests on:`. Give Brandon those two lines as
  they are printed. Put no number of your own in their place.
- On the two test machines these frames were measured: film B frame 120, film B frame 720, and the first frame
  of the loop on macOS alone. Every other frame was compared on Linux alone, or stands under `still to be drawn`
  in those lines and was compared nowhere. When a frame fails here by a little, the floor may be at fault and not
  the picture. You do not decide that: do what stands under `Bad` below, and the remote team reads the numbers
  and the sheet of pictures.
- What was run where. The Windows and macOS test machines last ran the commands of this file in run 46173757954
  of the workflow `handoff-proof`, at commit 7c769ac5 of the repo, whose engine hash is 7dbb2c54aa42b34a. The
  setup line of 1.3 prints the engine hash of this clone. If it prints that same hash, this very build ran
  there. If it prints another, this clone holds a newer build, which was drawn and compared on Linux only and
  ran on no Windows and no macOS test machine. The remote team has said that it runs the test machines once more
  on the final build before it releases the full render.
  A green run there means only that the machines ran. The verdicts named here are read from the table of the
  run or from the reports of its jobs, never from its colour. In that run each of its ten jobs wrote the
  verdict PASS. The Windows test machines drew in software and the macOS ones on a virtual device, so no
  real graphics card has drawn this film yet, and no real card has been measured.
- What that run did and did not run. With a small picture it ran, on Windows and on macOS: step 2 begun in
  the folder that holds the clone (the status line, the `cd` line, the status line again, then the pull), the
  approve line of the render with stand-in words, once with the words inside quotes, the render that refuses
  without a recorded yes, a new yes after a test in the middle of the render, the reading of the card's
  driver, and the refusals of the two upload lines. It did not run: the `LOOK` lines for a restart that
  Windows waits for and for a Desktop inside OneDrive (no test machine was in that state; they were run on
  Linux only, with made up facts), a finished chunk of another build that is refused (Linux only), and the
  `PASS:` of the approve line of the upload (2.5).
- The report also says, for every frame, how far the picture stands from its reference: the largest and the mean
  difference in levels of 255, how many pixels are more than 8 levels apart, and where in the picture they lie.
  These lines are marked `noted` and fail nothing. They tell the remote team where to look.
- What this machine drew is kept in `out/work/handoff/compared`, and a sheet of pictures shows each frame beside
  its reference: the reference on the left, this machine on the right, with a row of cuts at full size.
- While the frames are drawn the test asks the NVIDIA card every two seconds how busy it is (with `nvidia-smi`,
  which comes with the driver) and prints the busiest reading and the most memory in use. A card that stayed idle
  while the page says it draws there is written as a `LOOK` line.
- The report says how long healthy work was silent in this test. For each kind of tool that the test started and
  watched, a row `silence of healthy work: ...` holds the longest time in which that tool wrote no line and no
  file of the work and then ended well. The row `work that stands still in the full render` holds the time after
  which the full render ends work that has not moved on this machine: the largest of 45 minutes, 4 frames by the
  test's time estimate and 4 times the longest of those silences. These rows are marked `noted` and fail nothing.
  What the full render does and this test did not run is named in a `LOOK` line that begins
  `how long healthy work can be silent is UNKNOWN for what this test did not run`. Brandon reads it with the
  report before he gives his word.
- After the two seconds of film are drawn, the test reads from each chunk's own record what drew it. It must be the
  card the doctor named. So a test that drew nothing, or drew elsewhere, cannot pass as proof of the card.
- The calibration picture. Before the test draws anything else it looks for one still picture that this machine
  draws once for a build of the film and keeps in `out/work/master`. Every finished piece of the film (a chunk)
  names that picture, and the films are joined only from chunks that all name the same one. So it is drawn once,
  by the first test, and kept. No later test and no render draws it anew or replaces it, however often the lines
  of this file are run, in whatever order, and after a restart of the computer too. You never delete it.
- The test also says, in one line of its report, whether this machine draws that picture the same twice. It draws
  a second one into its own folder, compares it with the kept one, and prints how many pixels differ and the
  largest difference in levels of any channel. The line is marked `noted`. It is no pass and no fail, and the
  second picture never replaces the kept one. What is known of it:
  - Measured: on the Windows test machines (Direct3D 11, in software) the picture came out the same every time,
    24 drawings on ten machines. On the macOS test machines (Metal) it came out another one every time, 8
    drawings and 8 different pictures. That is why it is kept and not drawn again.
  - Measured: on both kinds of test machine the short test was run again in the middle of a render, with
    finished chunks on disk, and the render line then went to its end and its films were joined and proven. On
    Windows the row for a Chrome that updated itself (2.2) was followed the same way, with chunks on disk.
  - Not known: whether an NVIDIA card or the MacBook's own card draws it the same twice. The line of this test
    says it for this machine. Whatever it says, the film is whole, because the kept picture is the one in use.

Good: the last line is one of these two.

- `PASS: the short test passed on <the graphics card>: ...`. The picture is proven and nothing stands in the way
  of the render but Brandon's word.
- `PASS: the picture passed on <the graphics card>: ... and the render is not ready: ...`. The picture is proven,
  and the full render could not start yet. The sentence says why: the film is not released yet, references are
  still to be drawn, or a final sound mix is not in the clone or is not the one the stamp names. Before the
  remote team has released the film this is the answer to expect. Say the sentence to Brandon as it is.

Above the last line the tool prints `THE TEST FILM` and `THE SHEET OF PICTURES`, each with its whole path. They
are on the Desktop. If an older one was open in a player, or a file that this tool did not put there lies at that
name, the new one lies beside it with `(new)` in its name, and the printed path names it. The tool replaces only a
file that it put there itself, and never writes into a file in its place.

The sound. The two final sound mixes come with the clone: the remote team puts them into the repository when it
releases the film. The test checks both against the stamp and prints one line for each, and its film says which
sound it carries. You never ask Brandon to put a file into the clone, and you put none there yourself.

Bad, each with the one thing to do:

| the last line says | do this |
| --- | --- |
| `FAIL: "test" was stopped before it ended` (sleep, a restart, a closed window), or your command was cut off | a stop: "Stop and recovery, one rule" is the whole rule for it |
| `FAIL: "<word>" is still at work in the background` | no stop: run the line that sentence names until it ends, then the test line |
| any other `FAIL:` | the test has failed. Do what stands under this table. Change no floor and no file. Do not run the test again to see whether it passes. Step 1 ends here, and you do not go on to 1.6 |

When the test has failed, the tool has put what the remote team needs into one folder and printed its whole path
in the line `THE FOLDER TO SEND`. It is one folder on the Desktop, `Snow Globe Seasons - Test - Failed`. If the
Desktop could not be written, it is the folder `out/work/handoff/test-failed` inside the clone, and the printed
path says which of the two it is. The report says the same in its block `TO SEND`. The folder holds the report,
the numbers of the test (`test.json`) and, when the test got as far as drawing, the sheet of pictures and what
this machine drew. If the tool printed no line `THE FOLDER TO SEND`, no folder could be written: give Brandon
the report alone.

In that folder the tool replaces only the files it wrote there itself, each known by its sha256. If the named
folder already holds other files or a file has changed, the tool leaves it alone, says
`left ... alone: it has other or changed files: ...` with their names, and puts the new report into the folder
`out/work/handoff/test-failed` inside the clone. The line `THE FOLDER TO SEND` then names that folder. Give
Brandon the path the test printed. Do not remove or rename the old folder.

Give Brandon the whole text of the report (its path is the line `THE REPORT`) as one block. Then say to him,
word for word, with the printed path in the place of the three dots: "The short test failed. No full render was
started. Please bring this folder into the build thread: ... Whether the picture or the floor is at fault is
ruled on there." Then stop and wait.

One thing Brandon may try himself first, and it is his act and not yours. Settings of the NVIDIA app that are
forced for all programs change what the card draws, and can bring a drawn frame under its floor. If the first
line of the report names a frame and a number in dB (a drawn frame is too far from its reference), say to him
also, word for word: "If the NVIDIA app on this computer has 3D settings that are forced for all programs, such
as image sharpening, antialiasing or anisotropic filtering, you can set them to application controlled, or back
to their defaults, and tell me. Then I run the short test once more." When he writes that he has done so, run
`node tools/handoff.mjs test` once more and judge it as the first one. This is the one case in which a failed
test is run again, and only on his word. It was tried on no test machine: none has an NVIDIA card.

### 1.6 Report and STOP

Give Brandon the whole text of the report of the test (its path is the line `THE REPORT`) as one block, with its
`TO LOOK AT` block if it has one. Its first three lines say in plain words whether the test passed, what that
means and what he does next. Then give him the two printed paths, of `THE TEST FILM` and of
`THE SHEET OF PICTURES`, and ask him to open both and look. Say to him, word for word: "The short test is done.
No full render was started."

On the sheet each frame stands twice: on the left the picture drawn in the cloud, on the right the one this
computer drew. Tell Brandon what to look for, word for word:

"Left is the cloud's picture, right is what this computer drew. Some things differ and that is expected: where
the runs of water stand on spring's glass, and the fine grain of the moss, of the lumps on the table and of the
sparkles. They look the same in kind and stand at other places. Four things are not expected: stripes or blocks
in that grain, an area that is flat or blank, a thing that is missing, a colour cast over the picture. If you see
one of the four, the render is not started: bring the sheet and the test film into the build thread."

If Brandon says he sees one of the four, do not go on to step 2. Whether the render is started is then ruled on
in the build thread, and you wait for his word after that.

Tell Brandon also what step 2 does first, so that he does not walk away from it. Say to him, word for word:
"When you tell me to do step 2, the render does not start at once. I first bring the clone up to date and run the
checks and the short test once more, which takes about as long as it did just now. Then I stop and ask you
whether the full render may start. No frame of the full render is drawn before you have written yes to that."

If the report holds a line that begins `MORE THAN 10 HOURS`, say that line to Brandon first, before the block.
The test has passed all the same. Whether a render that long is started on this machine is for the remote team
to decide, not for you.

If the test could not put the test film or the sheet of pictures where it names them, it ends in `FAIL:` and
says which one. That is the last row of the table in 1.5.

STOP here. Do not go on to step 2 by yourself, whatever the report says.

## Step 2 on Windows: the full render, only on Brandon's word

Run step 2 only when Brandon has said to, and only after step 1 passed on this machine.
The render takes hours. The report of the short test says how many. Keep the computer on mains power.

### 2.1 Bring the clone up to date, then check again

First find the clone. You may have been started in the folder that holds it, and not inside it:

```
node tools/handoff.mjs status
```

- It ends with `PASS: this is the clone of the film, at ...`: you are inside the clone. Go on with the four lines
  below. The same line may say that step 1 ends here, and name no next line: that is how the work stands until
  Brandon's word for step 2, and you have his word now. One thing first: if its line `at work` names a word and
  does not say `nothing`, work is going on here already. Then do not pull, and do what "If you are started in
  the middle" says.
- node answers `Cannot find module` with a path that ends in `tools\handoff.mjs` or `tools/handoff.mjs`: you are
  not inside the clone. Run the line below once, then the status line again, and judge its answer by these rows.

```
cd Snow-Globe-Perplexity
```

- The `cd` line fails because there is no such folder: the clone of step 1 is not in the folder you were started
  in. Stop and tell Brandon so. Do not clone here: step 2 is run in the clone that step 1 passed in.
- The status line answers `Cannot find module` inside that folder too: the folder is no whole clone. Stop and
  report. Delete nothing.

Then the four lines, inside the clone:

```
git pull --ff-only
node tools/handoff.mjs setup
node tools/handoff.mjs doctor
node tools/handoff.mjs test
```

Good: the pull ends with exit code 0, the setup line and the doctor line each end with `PASS:`, and the test
line ends with `PASS: the short test passed on ...`. The setup line prints the engine hash of the build the pull
brought; the test is then a test of that build.

After the pull, read the clone's copy of this file again from "Step 2" on, and follow that copy from here. The
pull may have brought a newer one than the copy you were reading.

When the pull brought a new build of the film, this test draws the calibration picture (1.5) for that build,
once, and keeps it. When it brought none, the test keeps the one it has.

Every run of the test takes away a yes for the full render that was recorded before it. Brandon's yes covers one
test and its report, so after this test 2.2 asks him again.

Bad, each with the one thing to do:

| what you see | do this |
| --- | --- |
| the pull ends with another exit code than 0 (it says `fatal`, `error`, `Not possible to fast-forward`, or it asks to merge) | stop and report its last lines. Do not merge, stash, reset or pull in another way. The remote team mends a clone that has gone apart from the repo; you do not |
| git asks for a sign in | that is for Brandon, as in 1.2 |
| setup, doctor or test end in `FAIL:` | the tables of 1.3, 1.4 and 1.5 hold here too |
| the test ends with `... and the render is not ready: ...` | do not run 2.2. Say that sentence to Brandon as it is, and that the remote team has not released the film or has not put the sound mixes into the repository yet. Wait for his word. When he says the remote team has done it, begin 2.1 again |

If the test film of step 1 is still open in a player, or a file that this tool did not put there lies at its
name, this test writes its film beside it with `(new)` in the name and says so in a `LOOK` line. That is no
failure.

### 2.2 Brandon's yes, then the render

The render starts only on Brandon's own yes, written in the chat after the test of 2.1. First give him the whole
report of that test as one block (its path is the line `THE REPORT`), with its `TO LOOK AT` block if it has one,
and the two printed paths of `THE TEST FILM` and `THE SHEET OF PICTURES`. Then ask him, word for word: "The test
passed again on this machine. Its report says how many hours the full render takes and how much disk it needs.
May the full render start now?"

Only when he has written in the chat that it may, copy what he wrote into the line below, in the place of
`<his words>`. Copy his own words and change none. Leave out every sign that is no letter, no digit and no space.
The words go on one line, with no quotes around them and one space between them. If he wrote them on two lines,
join the second line to the first with a space.

```
node tools/handoff.mjs approve render <his words>
```

You never write these words for him. Do not run this line on a yes he gave before the test of 2.1, on a yes he
gave for something else, or on what you think he would say. If he has not written it, wait.

The line starts no render. Before it records the yes it runs the doctor of 1.4 again, as the render line does: a
Chrome window opens on the page of the build, draws one frame of the film as the doctor's probe, reads it back
and closes by itself. Do not touch it. No picture and no film is saved by that, and 1.4 names what the doctor
writes. Where the doctor does not pass now, the line refuses and records no yes. Then it
prints a block that begins `WHAT THIS YES COVERS`: the machine, the graphics card, its
driver, the browser, the engine, the report of the test and its two previews (the test film and the sheet) by
path and sha256, the projected hours, the disk, and every `LOOK` line that is still open. It writes a record of
all that, and the render line refuses without a record that fits this machine, this build and this test. Give
Brandon the printed block as it is.

Good: `PASS: the full render is approved on this machine, by Brandon's words "..." ...`.

Bad, each with the one thing to do:

| the FAIL says | do this |
| --- | --- |
| `the film is not released for its final render yet; step 1 only` | stop and tell Brandon. The remote team releases the film; nothing here can |
| the approve line `carries the words Brandon wrote in the chat ... and it was given none`, or its words `are letters, digits and spaces only` | run the line again with his words as he wrote them, without the other signs. If he has written no yes, wait for it |
| `this is new since the test, and the report Brandon read does not say it: ...` | give Brandon the printed `LOOK` lines word for word. If he then writes that the full render may start, copy his words into the same line and run it again. If he does not, stop |
| `the build changed since the test: run step 1's test again, give Brandon its report, stop` | run `node tools/handoff.mjs test` once, give Brandon its report as in 1.6, and stop |
| `the opening pack changed since the test: run step 1's test again, give Brandon its report, stop`, or the same sentence with the first words `the build and the opening pack changed since the test` | the same: run `node tools/handoff.mjs test` once, give Brandon its report as in 1.6, and stop |
| `the short test has not passed on this machine ...`, or the report, the test film or the sheet of the short test `is not ... any more` | run `node tools/handoff.mjs test` once, give Brandon its report as in 1.6, and stop |
| `the doctor does not pass on this machine now: ...` | the table of 1.4 holds |
| `the drive of the clone has ... GB free, and what is still to do of the render needs ...` | stop and report. When Brandon says he has made room, run the same line again |
| `"<word>" is still at work in the background` | no stop: run the line that sentence names until it ends, then the approve line |
| `the render line would be refused now and would draw nothing: ...` with words that no row above names | the sentence goes on with what the render line would say. Look for those words in the table of the render line below, and do the one thing its row names. If it names none, stop and report |
| anything else | stop and report |

Then the render:

```
node tools/handoff.mjs render
```

It answers `RUNNING:` every few minutes: run the same line again each time, for as long as it takes. An answer
names a count of frames and an end only when a heartbeat of this start holds them, and then they stand in
brackets in its sentence: `(heartbeat: ..., N of M frames done, L left, ...)`. A start of the render first asks
this machine what the doctor asks, reads its records and judges the chunks that lie on disk, and its heartbeats
hold no count until that is done. An answer that rests on such a heartbeat names no count and no end: it says
which tool is at work, or that the work does a part of its own. An answer that rests on a later heartbeat names
the frames done and the frames left. It names a pace only once this start has drawn frames of its own, and says
`no pace yet` until then. It names the end it expects, by the short test's time estimate or by that pace, and
says `no end to name yet` where it has neither. Do nothing else on this machine with the graphics card
meanwhile, and leave the Chrome windows alone.

Before you run it, tell Brandon, word for word: "The render opens Chrome windows for hours. Please do not minimize
them, do not lock the screen and do not start a game until I say it is done. If Chrome asks to restart for an
update, choose later. Do not switch off or unplug a monitor while it renders. Do not close and reopen your own
Chrome windows while it renders. If you can, pause Windows updates for tonight, so that Windows does not restart
the computer in the middle. If I stop answering, nothing is lost: start a new agent in this folder and say to it:
Read the file RENDER-ON-YOUR-PC.md in this folder. Do what its part If you are started in the middle says, and
nothing else."

The tool keeps the computer awake by itself while it draws and lets it sleep again when it ends. It changes no
power setting. If it cannot keep the computer awake, it says so in a `LOOK` line that Brandon's yes must cover.
It draws no finished frame twice, but for the chunks named below, and it never joins frames of two graphics
cards, two drivers or two versions of Chrome into one film.

Before the first frame of every part it draws, the tool reads the card, its driver and the browser from the
machine again and holds them against the test Brandon said yes to. A finished chunk counts only when its own
record names that build and its bytes have the sha256 its record names.

The render draws no new calibration picture: it uses the one the test kept (1.5), on every start. Three lines of
its output say that it mended something by itself. They are no failures and need nothing from you. Give each to
Brandon in the report of 2.7 if you see it:

- `the record of the calibration picture was gone or could not be read ...: the record is written again from them`.
  The record was lost while finished chunks lay on disk. The tool wrote it again from what those chunks say and
  drew no new picture, so every chunk goes on naming one picture.
- `... finished chunks (...) on disk name another build or another calibration picture, and are drawn again
  before the films are joined`. This is the one case in which finished chunks are drawn again: they do not
  belong to this build and its kept picture. It costs their time once more, and the film comes out whole.
- `... on disk did not count for this render and ... drawn again`, with a line `the chunk ... on disk is not
  taken: ...` for each. A finished chunk was not drawn by the build the approved test passed on (the engine, the
  calibration picture, the card, its driver, Chrome), or its bytes are not the ones its record names. The tool
  lists it in `out/work/handoff/chunk-ledger.json`, deletes its film and draws it again, and it says `Its film
  is deleted` only after the film is gone. Where the film could not be removed, the render ends before it draws
  with `FAIL: the chunk ... on disk is not taken: ... Its film is not deleted: ...`, and the table below has its
  row. A chunk the tool has rejected is never taken again. Where the opening pack of this clone is not the one the opening was made from,
  this is said of every chunk of the opening (`it was made from another opening pack ...`): the render makes
  the opening again from the pack of this clone, which is read from the pack and not drawn by the card, and
  encodes film A again. Every finished chunk of film B and of the loop is kept, and film B and the loop are not
  encoded again.

Each time the render line starts its work, it first runs the doctor of 1.4, as the approve line does: a Chrome
window opens on the page of the build, draws one frame of the film as the doctor's probe, reads it back and
closes by itself. No picture and no film is saved by that. So where the line is refused after its doctor (by the
doctor itself, the record of the short test, the room on the disk, the opening pack, the build, or Brandon's
yes), its `FAIL:` does not say that nothing was drawn. It says: `The full render did not start and saved no new
render frames or films. The doctor may have drawn a probe; see the report`. The report is the one the line
`THE REPORT` names, and where the probe was drawn its row `one picture` says so. Those words name nothing to do:
the row of the table below that fits the other words of the sentence holds. A refusal that comes before the
doctor keeps its own words: a stamp that is not whole says `Nothing was drawn`, and a film that is not released
says that.

Good: `PASS: the two films, the loop and the screenshot are made in ...`.

Bad, each with the one thing to do:

| the FAIL says | do this |
| --- | --- |
| `the film is not released for its final render yet; step 1 only` | stop and tell Brandon. The remote team releases the film; nothing here can |
| `the full render is not approved on this machine ...` | do the first half of 2.2: Brandon's yes in the chat, the approve line, then the render line |
| `the full render is not started: ...` (the short test was run again since his yes, his yes was given for another machine or another build, it was given before the film was rendered, delivered and cleaned here, or something `is new since his yes`) | give Brandon the report of the short test and that sentence, word for word. If he then writes that the full render may start, do the first half of 2.2 with his new words. If he does not, stop |
| `the build changed since the test: run step 1's test again, give Brandon its report, stop` (the tool measured that the engine, the stamp's references and floors, the calibration picture, the card that draws, its driver or Chrome is not the one the short test passed on; after `What changed:` it names which, with what it is now and what the test passed on, and it names no cause) | run `node tools/handoff.mjs test` once, give Brandon its report as in 1.6, and stop. Nothing drawn is deleted by you. The render starts again only on a new yes |
| `the opening pack changed since the test: run step 1's test again, give Brandon its report, stop`, or the same sentence with the first words `the build and the opening pack changed since the test` (the stamp of this clone names another opening pack than the one the short test passed on) | the same: run `node tools/handoff.mjs test` once, give Brandon its report as in 1.6, and stop. Nothing drawn is deleted by you. The render starts again only on a new yes |
| `the chunk ... that was just drawn is not taken: ...` | stop and report. Do not run the render line again |
| `the chunk ... on disk is not taken: ... Its film is not deleted: ...` | a finished chunk does not count for this render, and the tool could not delete its film. The sentence names what still lies there and why, and its last words name the one thing to do. Where they are `Brandon moves or renames what lies at ..., then the same line is run again`: stop and give Brandon the sentence word for word, do not move, rename or delete what lies there yourself, and when he writes that he has done it, run the render line again, once. Where they are `Run the same line once more: ... If it says this again, stop and report`: run the render line once more, and if it says the same again, stop and report |
| a final mix is missing or is not the one the stamp names (`the sound of ... is not here ...`, or `... is not the final mix the stamp names ...`) | stop and tell Brandon that the remote team has not put the sound mixes into the repository yet, or that the file in the clone is not the one the stamp names. Do not ask him for the files |
| `the doctor does not pass on this machine now: ...` | the table of 1.4 holds: do the one thing it names for what the sentence says. Where that is an install line, the sentence names it. When the doctor passes again, run the status line and then the line it names |
| `the short test has not been run on this machine`, `the short test did not pass on this machine`, `the short test passed on another machine ...` or `the short test here was a run of the tool's own tests, not the real one` | run `node tools/handoff.mjs test` once, give Brandon its report as in 1.6, and stop. The render starts again only on a new yes |
| `the engine here is ... and the stamp was made for ...` | stop and report. Do not pull, reset or edit anything |
| `"render" was stopped before it ended` (sleep, a restart, a closed window) | a stop: "Stop and recovery, one rule" is the whole rule for it |
| `the render stopped at ...` with `browser has been closed`, `the browser went away` or `the page crashed or closed` (a Chrome window was closed or Chrome ended) | run the same line again, once. The line asks this machine again before it draws. Where the machine passes, the work takes up what is finished, and nothing finished is drawn again but for the chunks 2.2 names. Where the machine does not pass, the line refuses with a `FAIL:` that says why and the full render does not start: rule 5 holds for that sentence, and this table has its row. If the render stops a second time with no more frames done in between, stop and report. Change no setting (rule 8) |
| `the render stopped at ...` with `the WebGL context was lost ... (the graphics card dropped the drawing: close other programs that use the card and run the same line again, it carries on where it stopped; if it happens twice in a row, stop and give Brandon the report)` | the card dropped the drawing and the tool refused that frame, which is right. Tell Brandon in the chat that other programs that use the card are best closed; close none yourself and do not wait for his answer. Run the same line again, once. The words of that sentence on where the line goes on are those of the program that draws, and they hold only where the line is let through. The line asks this machine again before it draws. Where the machine passes, the work takes up what is finished, and nothing finished is drawn again but for the chunks 2.2 names. Where the machine does not pass, the line refuses with a `FAIL:` that says why and the full render does not start: rule 5 holds for that sentence, and this table has its row. If the context is lost twice in a row, stop and give Brandon the report. Change no setting (rule 8) |
| `Chrome is now version ...: the browser was updated` | Chrome updated itself in the middle. Run `node tools/handoff.mjs test` once, give Brandon its report as in 1.6, and stop. The render starts again only on a new yes (the first half of 2.2). It then draws again what the older Chrome drew, because one film is drawn by one tested browser, and the test keeps the calibration picture (1.5) for it |
| the page draws in software, or on another card (`the short test here was drawn in software ...`, or `before the next chunks the page draws ...`) | stop and report. Nothing drawn is lost |
| too little free disk (`... GB of disk is free where the clone is, and the render needs ... GB`, or `only ... GB of disk is free ...`) | stop and report. Nothing drawn is lost. When Brandon says he has made room, run the same line again |
| `"<word>" is still at work in the background` | no stop: run the line that sentence names until it ends, then the render line |
| the stamp is not whole (`render/STAMP.json is not a stamp`, `the stamp is version ...`, `the stamp does not say whether the film is released`, `the stamp holds no ...`, `the stamp names no reference frame`, or `the stamp's frame counts do not add up ...`, each with `Nothing was drawn`) | stop and tell Brandon, with those words. The stamp comes with the commit and the remote team makes it; nothing on this machine can. Do not pull, reset or edit anything, and do not run the line again |
| `the machine could not be read ...`, `the small pack of the opening could not be made ...`, `the calibration picture could not be drawn ...`, `the calibration picture left no record`, `the card and its driver could not be read before the next chunks ...`, `Chrome could not be opened before the next chunks ...`, `the chunk ... left no record`, `the chunk ... does not count for this render after everything was drawn ...`, `the chunks are drawn and their check before the encode fails ...`, `... could not be encoded and proven ...`, `the screenshot ... was not written by the encode of the loop`, or `... was encoded and is not made of the chunks that passed ...` | stop and report. Nothing drawn is deleted by you. The tool names no line for these: do not run the render line again |
| `the opening pack in render/opening-pack is not the pack the stamp names ...` or `... does not fit the film of this commit ...` or `there is no opening pack in render/opening-pack ...` (the short test of step 1 can say the same) | stop and report, with those words. The pack and the stamp come with the commit and the remote team makes them; nothing on this machine can. Do not run the line again. A line that says a chunk of the opening `on disk is not taken` because it was made from another pack is no stop: the tool draws that chunk again by itself |
| anything else | stop and report |

The tool itself tries nothing a second time: when a picture cannot be drawn it stops at once, keeps every
finished frame and says where it stopped. The second try is yours, by the rows above, and never more than they
say.

### 2.3 Check the four files

```
node tools/handoff.mjs check
```

The check reads the whole screenshot, makes sure it has the size and bit depth the stamp names, and compares it
against the first frame in the encoded loop.

Good: `PASS: the two films, the loop and the screenshot pass every check ...`.

Bad, each with the one thing to do:

| the FAIL says | do this |
| --- | --- |
| `the stamp is older than the plan and must be made again by the remote team` | stop and tell Brandon, word for word: "The remote team needs to remake the stamp for the screenshot check. Nothing was delivered." Do not make a stamp yourself |
| the checks that fail name `screenshot: against the loop film's first frame is MEASURED: ... dB in luma (brightness)` | stop. Give Brandon the report of the check (its path is the line `THE REPORT`) and say to him, word for word: "The check stopped at one measure. The screenshot and the first frame of the loop film are less alike than the floor in the stamp asks. That floor comes from one measure on a Linux test machine, so this does not say that the render is bad. Everything that was drawn is kept. Please bring the report of the check into the build thread, where the floor is ruled on." Do not run the clean line, delete nothing and do not render again |
| `"check" was stopped before it ended`, or your command was cut off | a stop: "Stop and recovery, one rule" is the whole rule for it |
| `"<word>" is still at work in the background` | no stop: run the line that sentence names until it ends, then the check line |
| any other `FAIL:` with the checks that failed | stop and report. Do not render again by yourself |

What the screenshot row measures. The screenshot is the first frame of the loop as this machine drew it, a PNG.
The loop film holds the same frame after it was encoded twice by the FFmpeg of this computer. The check decodes
both and measures how alike they are in brightness (PSNR in dB, higher is closer). The floor is 44.74 dB. It was
set from one measure of 47.74 dB, on a Linux test machine that draws in software, on a loop of four frames
encoded by FFmpeg 8.0.1, less a margin of 3 dB that was chosen and not measured. On this computer the whole loop
is encoded, by another build of FFmpeg, from frames that carry this card's own fine noise. A pair that falls
under the floor here may therefore have nothing wrong in what was drawn. A `FAIL:` of this row is a question for
the remote team and no verdict on the render. On the Windows and macOS test machines the same measure was taken
at a small size only (960 x 540), where the row holds no floor: 44.93 dB on Windows, 44.91 dB on macOS, and
44.97 dB on Linux at that size. What it reads on those machines at 3840 x 2160 is not known.

### 2.4 Deliver to the Desktop

```
node tools/handoff.mjs deliver
```

Good: `PASS: the four files and the report are in ...` with the whole path of the folder `Snow Globe Seasons` on
the Desktop. Give Brandon that path as it is printed.

Bad, each with the one thing to do:

| the FAIL says | do this |
| --- | --- |
| a file on the Desktop `could not be written, because another program holds it open` | tell Brandon, word for word: "A film from an earlier run is open in a player on your Desktop. Please close the player and tell me." When he has, run the same line again, once |
| `nothing is delivered, and nothing on the Desktop and no record is changed: the record of the delivery that passed here before this one stays at ...` | nothing was copied. The tool keeps a second copy of that record before it writes to the Desktop, and something that is not the tool's lies at the path the sentence names. Give Brandon the sentence word for word. Do not delete, rename, or move what lies there yourself. When he writes that he has moved or renamed it, run the same line again, once |
| `the drive of the Desktop ... has ... free, and the four files and their report need ...` | stop and report. Nothing was copied. When Brandon says he has made room on that drive, run the same line again |
| `left the Desktop folder alone at ... It contains other or changed files: ...` | stop and give Brandon the full folder path and the files the tool named. Do not delete, rename, or replace them. Where the sentence goes on with `These are the files of your delivery of ...`, the tool found in the folder exactly the files its record of that delivery names, each by its name and SHA-256. Where it then names the opening pack they were made with, that is another pack than this clone names now. Where it says `Its record does not name the opening pack they were made with`, the tool does not know whether the film With Prompt among them is of the pack this clone names. Give Brandon that part word for word. When he writes that he has moved or renamed the folder himself, run the same line again, once. Where it goes on with `The record of your delivery of ...`, the tool did not find exactly those files there and does not say whose files these are: give Brandon that part word for word too, and stop. Where the sentence ends with `What else was so when the line stopped, and is not recorded either: ...`, the delivery had stopped for another reason too when the tool found that file: give Brandon that part word for word as well. Three names are not counted as other files where a plain file lies there: `.DS_Store`, `desktop.ini` and `Thumbs.db`, in upper or lower case. A file manager writes such files into a folder that was opened in a window. The tool does not read, change or remove them, they are no part of the delivery, and no line of this tool sends them: a delivery that passes beside them says so in a line that begins `left as`. A folder or a link under one of these names is named like every other file |
| `nothing is delivered: ... is where the tool makes the folder of the delivery ...` | nothing was copied. At the name of the delivery folder on the Desktop lies a link, a file, or something else that is not a folder, and the sentence says which. The tool does not follow it and does not remove it. Give Brandon the sentence word for word. Do not delete, rename, or move what lies there yourself. When he writes that he has moved or renamed it, run the same line again, once |
| `the delivery stopped and wrote nothing more: what lies at the path of its folder on the Desktop is not what lay there at the first look ...` | while the delivery ran, the folder on the Desktop was moved, renamed or replaced, or a folder above it was. The sentence names the path, what lay there at the first look and what lies there now, and the files this run had put into its folder. Nothing was deleted. Stop and give Brandon the sentence whole. Do not delete, rename, or replace anything in either place. When he writes that he has put the folder back or has moved away what lies at that path, run the same line again, once |
| `stopped in the middle of the delivery to ...` | a file that this run did not put there appeared in the Desktop folder after the copies began. The sentence names that file first, then the copies this run put there. Or the sentence says `at the last look a file was not as the tool had read it back`: a copy or the report in the folder was changed or taken away after the tool had read it, and that file is the one named first. Those copies stay, nothing was deleted, and no record of the tool was changed. One exception, where the sentence names it: the record of the report that this run wrote into the folder, and that report stays too. Stop and give Brandon the full folder path and the file named first. Do not delete, rename, or replace anything in the folder. When he writes that he has taken that file out of the folder himself, run the same line again, once. Where the sentence says `Brandon looks at the folder himself`, the file is not there any more: run the same line again, once, when he writes that he has looked. Where the line finds nothing else in its way, it holds each copy that lies there against the checked file, copies none of them again, and writes the report; where a report of the tool lies there already, it holds that report against the record of it and writes no second one. Where it does not, its `FAIL:` says why, and the row of that sentence holds. Where the sentence ends with `What else was so when the line stopped, and is not recorded either: ...`, the delivery had stopped for another reason too when the tool found that file: give Brandon that part word for word as well |
| `the check has not passed here ...`, `the check that passed was of another kind of run than this one ...`, or a file `is not the file that was checked any more` | run the line of 2.3 again, then the delivery line. If it says the same again, stop and report |
| `nothing is delivered: ... Run the status line (node tools/handoff.mjs status) ...` (the films here were checked with another opening pack than the stamp of this clone names now, or their record names none) | run the status line, then the line it names beside `NEXT LINE:`, by the rules of its step. Where it names none, do what its sentence beside `WHERE THE WORK STANDS:` says |
| your command was cut off before a last line came | "Stop and recovery, one rule" says what holds for a line that was cut off, and its table has the row of this word |
| anything else | stop and report |

This line does its work inside itself and does not answer `RUNNING:`.

The tool writes into the folder `Snow Globe Seasons` only when every file in it is one it delivered there
itself, known by its sha256. A file of the same name that is not the checked copy is never replaced.

What the files weigh: each film at most 500 MB, the loop under 2,000 MB (2.3 checks it), the screenshot some tens
of MB. They stay in that folder. 2.5 sends copies of them, and only if Brandon says yes.

### 2.5 Send the files to the remote team, only when Brandon says yes

The upload writes to Brandon's repo on GitHub. Before anything is run, ask Brandon, word for word: "The files are
on your Desktop. May I send the two films, the loop, the screenshot, the file sums, and the render records as a
draft release in this private repository? Everyone with write access to the repository can see the draft. Its
name and description use the platform and the graphics card when known, not the computer name. The records can
still name the computer, card, driver, browser and folders outside your home. Your home folder is written as ~
in the records text, and the local approval records are left out." If he says no, go on with 2.6.

Only when he has written yes in the chat, copy what he wrote into the line below, in the place of `<his words>`.
Copy his own words and change none. Leave out every sign that is no letter, no digit and no space. The words go
on one line, with no quotes around them and one space between them. If he wrote them on two lines, join the
second line to the first with a space. You never write these words for him.

```
node tools/handoff.mjs approve upload <his words>
```

The line sends no file. It asks GitHub which repository this clone belongs to and whether it is private, and
prints a block that begins
`WHAT THIS YES COVERS`: the repository by owner and name, that it is private, who can see the draft, the four
files with their sizes and sha256, and what goes with them: a file of sums and one zip of the records. The block
says what the draft is named by and what the records can still name. It writes a record of that, and the upload
line refuses without a record that names this repository and these very files. It refuses too before 2.4 has
passed. Give Brandon the printed block as it is. The record of his yes stays on this computer: it is in no file
that is sent.

Good: `PASS: the upload is approved on this machine, by Brandon's words "..." ...`. Then:

```
node tools/handoff.mjs upload
```

It makes a draft release in the repo, named for the day, the engine hash, the platform and the graphics card
when it is known. The name of the computer is not in it. Into it go the two films, the loop, the screenshot, a
file of sums (sha256, bytes, frames, seconds and size in pixels of each) and the records of the render as one
zip. A draft is published to no one and makes no tag. The line answers `RUNNING:` while it sends; run the same
line again each time.

The upload downloads each file from the draft and checks its SHA-256 against what was sent. If any file cannot
be verified, it says FAIL.

Good: `PASS: the draft release "..." holds the files`. The same line says how many files were downloaded and
that their SHA-256 sums matched, and it ends with the address of the draft. Give Brandon the draft address.

Bad, each with the one thing to do. The table holds for the approve line and for the upload line; "the same
line" is the one that gave the answer. The approve line begins these sentences with
`no yes for the upload is recorded:`.

| the FAIL says | do this |
| --- | --- |
| `the four files are not delivered to the Desktop yet ...` | run the line of 2.4, then the same line again |
| `nothing is sent and no yes for the upload is taken: ... Run the status line (node tools/handoff.mjs status) ...` (the films here were made with another opening pack than the stamp of this clone names now, or their record names none) | run the status line, then the line it names beside `NEXT LINE:`, by the rules of its step. Where it names none, do what its sentence beside `WHERE THE WORK STANDS:` says |
| `the upload is not approved on this machine ...` | do the first half of 2.5: Brandon's yes in the chat, the approve line, then the upload line. After the clean of 2.6 his yes is gone too, and is asked for again |
| `the upload is not started, and nothing is sent: ...` (his yes names another repository or other files) | ask Brandon the question of 2.5 again. If he writes yes, do the first half of 2.5 with his new words. If he does not, go on with 2.6 |
| a file `is not on the Desktop any more as it was delivered` | run the line of 2.4, then the same line again |
| the approve line `carries the words Brandon wrote in the chat ... and it was given none`, or its words `are letters, digits and spaces only` | run the line again with his words as he wrote them, without the other signs. If he has written no yes, wait for it |
| `gh, the GitHub program that sends the files, is not on this machine` | run the install line below, then the same line again |
| `gh, the GitHub program, is not signed in on this machine` | tell Brandon, word for word: "The upload needs your GitHub sign in. Please open a terminal yourself, run `gh auth login`, answer what it asks, and tell me when it is done." Then run the same line again |
| the sign in `does not see the repo` or `may not write to it` | the same words to Brandon, and add: "It must be the account that owns the repo." Then run the same line again |
| `the repo ... is not private, so nothing is sent` | stop and tell Brandon. The remote team makes the repo private; nothing here can |
| `the check has not passed`, `the check that passed was of another kind of run than this one`, or a file `is not the file that was checked` or `is not on this machine any more as it was checked` | run the line of 2.3 again, then the upload line. If it says the same again, stop and report |
| a file `did not go through`, or GitHub `could not be asked` (the connection dropped) | run the same line again. Where the line is not refused, it sends only what is missing or short. Where it is refused, its `FAIL:` says why, and the row of that sentence holds. If it fails three times in a row, stop and report |
| a file is 2,000 MB or more | stop and report. The remote team names another way |
| `the release read back is not what was sent (...)` | stop. Give Brandon the upload report and the draft address if there is one (it ends that sentence). Do not publish it or remove it, and do not run the upload line again |
| `the earlier draft has an old or changed name or description. It is left alone and nothing is sent ...` | stop and give Brandon the upload report and the draft address if it was printed. Do not change or delete the draft. Ask the remote team to review it |
| anything else | stop and report |

```
winget install --id GitHub.cli -e --source winget --accept-package-agreements --accept-source-agreements
```

This winget line is judged as those of 1.1 are. It is good when its last line is `Successfully installed`, or
`No newer package versions are available from the configured sources.` (gh was there already; winget ends with an
exit code that is not 0 then, and that is no failure). After a good line run the same line of 2.5 again, in the
same terminal: the tool looks in the places winget installs to, and its answer decides. If it says again that gh
is not on this machine, do not install a second time: stop and report. A winget line that ends in anything else
is also a stop and report.

What was tried: sending, carrying on after a cut connection, and downloading each file again to compare its
SHA-256 were run with stand-in files of a few bytes, on Linux and on a hosted Windows machine. The refusal for a
missing sign in was run on the hosted Windows and macOS machines, after a small render there. The refusal for a
repo that is not private was run on Linux only, while the repo was public. `gh auth login` was run on no test
machine, and no whole film was sent by this line before Brandon's own run. The approve line of the upload was
run on the hosted Windows and macOS machines, where it refused before the delivery and then for the missing
sign in, and on Linux, where it refused because the repo was public. Its `PASS:` was run on no machine, because
the repo of the tests is public.

### 2.6 Clean up, only after the delivery passed

```
node tools/handoff.mjs clean
```

Good: `PASS: the work files are deleted and ... GB of disk is regained ...`. The files on the Desktop, the reports
and the clone stay.

The clean takes away both of Brandon's recorded yeses. After it the render line does not begin the film again
from nothing by itself: it refuses, and the approve line of 2.2 first prints that the film was rendered,
delivered and cleaned here already, as a `LOOK` line for Brandon. Do not render a second time unless Brandon
asks for it in the chat.

Before it deletes render work, the tool reads the copies on the Desktop again and checks their SHA-256. If a
copy does not match the delivery, the work stays. It stays too where the record of the render holds a start of
the render that is later than the last delivery that passed: that delivery is of an earlier render, not of the
one in the work folders. The tool then names both times and the status line.

Then the tool writes the list of what it will delete to `out/work/handoff/clean-list.json`, before it deletes
anything, and its report holds the same list. It deletes what stands on that list and nothing else, and it
follows no link: a link is taken away as a link, and what it leads to is not touched. Where the `PASS:` goes on
with `Not deleted, because what lies there was not on the list ...`, something came into the work folders while
the line ran, or a folder of the list was moved. Give Brandon that part word for word and delete nothing by
hand. Do not run the clean line again before he says so: those folders are the tool's own (rule 9), and a
second clean line takes what lies in them then.

Bad, each with the one thing to do:

| the FAIL says | do this |
| --- | --- |
| a file `does not match the last delivery by SHA-256, so the work files stay. Run the delivery again`, or `the last delivery does not name all the checked files` | run the delivery line once more (`node tools/handoff.mjs deliver`), then the clean line. If the tool leaves the folder alone or the delivery still fails, stop and give Brandon the report. Do not remove or replace files yourself |
| `nothing is deleted before the delivery has passed` | run the line of 2.4, then the clean line |
| `... so the work files stay. ... Run the status line (node tools/handoff.mjs status) ...`, or `nothing is deleted, and the work files stay: ... Run the status line (node tools/handoff.mjs status) ...` (the films here were made with another opening pack than the stamp of this clone names now, or their record names none, or a render was started here after the last delivery passed) | run the status line, then the line it names beside `NEXT LINE:`, by the rules of its step. Where it names none, do what its sentence beside `WHERE THE WORK STANDS:` says |
| your command was cut off before a last line came | "Stop and recovery, one rule" says what holds for a line that was cut off, and its table has the row of this word |
| any other `FAIL:` | stop and report. Delete nothing by hand |

This line does its work inside itself and does not answer `RUNNING:`.

### 2.7 Report

Give Brandon the whole text of `Snow Globe Seasons - Render Report.txt` as one block. It lies in the folder
whose path the deliver line printed. Give him the last line of each command of 2.1 to 2.6 that was run. If 2.5
was run and passed, give him the address of the draft release too. If 2.5 was not run because Brandon said no,
say so in these words: "The files were not sent, by your word." A skipped upload is no failure. If 2.5 was run
and did not pass, say that its last line was a `FAIL:` and give him its report: what was sent so far stays in
the draft release, which only the remote team removes.

## macOS: the fallback, same commands

Use this only if Brandon says to render on the MacBook Pro. The rules, the two steps, the tables and the answers
are the same as on Windows. What differs stands here. Work in Terminal.

### What a prepared Mac has

Five things. Check them in this order, one line at a time:

```
git --version
brew --version
node --version
```

| what | its check | good | if it is missing or too old |
| --- | --- | --- | --- |
| the Command Line Tools of macOS, which bring git | `git --version` | `git version 2.25` or newer | see "The Command Line Tools" below |
| Homebrew, which installs the rest | `brew --version` | a line that begins `Homebrew` | see "Homebrew" below |
| Node | `node --version` | `v20.19` or newer of 20, `v22.12` or newer of 22, or `v24` and up | `brew install node` |
| ffmpeg with the picture encoder libx264 and the sound encoder aac | the doctor of 1.4 reads it | the doctor's row for ffmpeg passes | `brew install ffmpeg`, then the doctor again |
| Google Chrome | the doctor of 1.4 reads it | the doctor's row for Chrome passes | `brew install --cask google-chrome`, then the doctor again |

The install lines, one for each thing that is missing or too old:

```
brew install git
brew install node
brew install ffmpeg
brew install --cask google-chrome
```

A brew line is good when it ends with exit code 0. After it, ask for the version again (or run the doctor
again). If the version is still not found or still too old, an older copy on this Mac comes first, or this
terminal was opened before the install. Do not install again and do not look for the other copy. Stop and tell
Brandon, word for word: "A program was installed just now, and this terminal does not see the new one yet.
Close this Terminal window, open a new one, start the agent again and give it the same task. Nothing is lost."
If it is the same after that new start, stop and report the line and its answer. A brew line that ends with
another exit code than 0: stop and report its last lines.

The Command Line Tools. On a Mac that never had them, `git --version` opens a window of macOS that says the
command needs the command line developer tools. That is a system prompt, and it is for Brandon. Tell him, word
for word: "macOS asks to install the command line developer tools. Please click Install, wait until it says it is
done, and tell me." Then run `git --version` again.

Homebrew. If `brew --version` answers `command not found`, Homebrew is not on this Mac. Installing it is
Brandon's own act, with his password, and you do not run its install line. Stop and tell him, word for word:
"This Mac needs Homebrew. Its install line stands at the top of the page https://brew.sh, under the words
Install Homebrew. Please copy that line from the page into a Terminal window of your own, give your password
when it asks, and do what its last lines under Next steps tell you. Then open a new Terminal window, start the
agent again and give it the same task." Then wait.

### What of the Windows part does not hold on the Mac

- 1.1: the winget lines and the sentences about winget. The brew lines above stand in their place.
- 1.2: the window `Connect to GitHub` of Git for Windows. The sign in on the Mac stands below.
- 1.4: the rows for WSL and for a Windows graphics setting. A MacBook with Apple's own chip has one card. If the
  doctor says the page draws in software or on another card there: stop and report.
- 1.4: the line `restart` says that it is not read on a Mac. The line `driver` names the version of macOS,
  because on a Mac the driver is a part of the system. An update of macOS between the test and the render is
  therefore a changed build (2.2). The `LOOK` line for a Desktop in the cloud reads
  `the Desktop of this Mac is kept in iCloud Drive ...` there.
- 1.5: the reading of an NVIDIA card with `nvidia-smi`. The test prints no such reading on a Mac.
- 2.2: the words to Brandon about Windows updates. Say in their place: "Please keep the MacBook on its charger
  and its lid open until I say it is done."
- 2.5: the winget line for `gh`. On the Mac the line is `brew install gh`.

The line for `gh` on the Mac, in the place of the winget line of 2.5:

```
brew install gh
```

It is judged as the brew lines above are: it is good when it ends with exit code 0, and it ends so too when `gh`
was on the Mac already. After a good line run the same line of 2.5 again, in the same terminal. If it says again
that gh is not on this machine, do not install a second time: stop and report.

The sign in on the MacBook, if the repo is private: the first clone can fail in the agent's own shell, because no
sign in window can open there. If the clone line below ends with `fatal: Authentication failed`, with
`fatal: repository ... not found` or with `fatal: could not read Username`, stop and tell Brandon, word for word:
"The clone needs your GitHub sign in. Please open Terminal yourself, run `gh auth login`, then `gh auth setup-git`,
and tell me when both are done." If he says `gh` is not found, he runs `brew install gh` first. Then run the clone
line again. This was tried on no test machine, because it needs Brandon's own account.

### The lines, in their order

Step 1, with the same good and bad answers as in 1.2 to 1.6:

```
node tools/handoff.mjs status
git clone --filter=blob:none --single-branch --branch main https://github.com/BrandonChurch93/Snow-Globe-Perplexity.git Snow-Globe-Perplexity
cd Snow-Globe-Perplexity
node tools/handoff.mjs status
node tools/handoff.mjs setup
node tools/handoff.mjs doctor
node tools/handoff.mjs test
```

STOP here and report as in 1.6. Then, only on Brandon's word, step 2 as in 2.1 to 2.7. It begins, as 2.1 does,
with the status line that finds the clone. If node answers `Cannot find module` there, you are not inside the
clone: run `cd Snow-Globe-Perplexity` once and the status line again, and only then the pull.

```
node tools/handoff.mjs status
git pull --ff-only
node tools/handoff.mjs setup
node tools/handoff.mjs doctor
node tools/handoff.mjs test
node tools/handoff.mjs approve render <his words>
node tools/handoff.mjs render
node tools/handoff.mjs check
node tools/handoff.mjs deliver
node tools/handoff.mjs approve upload <his words>
node tools/handoff.mjs upload
node tools/handoff.mjs clean
```

Each approve line is run only with the words Brandon wrote in the chat, as in 2.2 and in 2.5: on one line, with
no quotes around them. You never write them for him. The two lines of the upload are run only after Brandon has
said yes to it, as in 2.5. If he says no, leave both out.

Keep the MacBook on its charger and its lid open for the whole render.
