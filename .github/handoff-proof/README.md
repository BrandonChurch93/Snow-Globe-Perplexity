# The helpers of the proof workflow

`.github/workflows/handoff-proof.yml` proves `RENDER-ON-YOUR-PC.md` on real Windows and macOS machines.
It starts by hand. While the handoff was being proven it also started on every push to `agent/p6-handoff`; the
last commit of that branch takes that one line out of the workflow, so in what reaches main it starts by hand only.
The words for a push further down belong to that time.

| file | what it does |
| --- | --- |
| `proof.ps1`, `proof.sh` | run one line of the handoff file exactly as written, again while it answers RUNNING, and note what came of it |
| `flow.ps1`, `flow.sh` | the lines of the handoff file in their order, in Windows PowerShell and in bash (Git Bash on Windows, Terminal on macOS) |
| `engine-hash.mjs` | prints the engine hash of a clone |
| `released.mjs` | says yes or no: whether the stamp of a clone is released for the final render |
| `after.mjs` | lists the Desktop and gathers the reports for the uploaded artifact |
| `verdict.mjs` | reads what the lines did, checks that every line run is written in the handoff file, and writes the verdict |
| `shader-warnings.mjs`, `shaders.sh` | list what the shader compiler of the machine writes about every program of the film, and what the card answers to the maths probe, for one head |
| `still.sh` | in the job of the shader list, draws the guard still of fall at rest in the same clone through Direct3D and keeps the picture and its record in the artifact (folder `looks`), with the walk's two pictures of fall. A step of its own with its own time limit |
| `failed-test.mjs` | after a short test that was made to fail, looks for the one folder it leaves on the Desktop for the build thread and says what it holds; after the test that passes next, makes sure the folder is gone |
| `held-file.mjs` | on Windows, proves that the tool's rename waits for a file another program holds, where a plain rename fails |
| `other-browser.mjs` | starts a second browser with a profile outside the clone, runs the tool's sweep before and after the handoff's own browser is started and recorded, and says whether the other one kept its start token and still answers. Both flows run it after the doctor, in a clone whose path holds a space |
| `chrome-stays.mjs` | opens a Chrome as every tool under the handoff does, keeps the message that asks it to close from reaching it, and says whether the tool ended that Chrome itself after its own 20 s, and one that was open when the program ended by an error, while the forced path of the library that starts Chrome was never reached: on Windows the program `taskkill` with `/T` and `/F` on the number of that Chrome, elsewhere a signal to the group under that number. A stand-in that node loads first stands in front of both calls, writes each one down and passes it on. A control comes first, with the library alone: there the stand-in must write the forced path down, or the rest proves nothing on that machine. What is left is read from the system's list of processes and the list of files. Both flows run it after the check of the other browser; it is no line of the handoff file |
| `verdicts.mjs` | in the last job, reads the verdict of every job and writes the one table of the run |
| `upload-test.ps1` | the upload's own test in the job `windows-upload-test`: stand-in files to a draft release, read back, the draft removed by its id |
| `own-test.mjs` | runs one test of the tool's own tests by its name in the clone and says in its last line whether it ran and passed. A test that was skipped did not run. Every small flow runs it last, after every line of the handoff file, for the test of the status and the render's guard (`SHOULD 5, a, 414 g` in `tests/handoff.test.ts`); it is no line of the handoff file |
| `stood-still.mjs` | every small flow runs the word of the tool's own tests for work that stands still twice, after the last line of the handoff file and with a time shortened to 45 s: to its stop (the line `stand-in-stands-still`), and the same line again to its PASS (`stand-in-carries-on`). After each, this looks at the machine and writes one note. After the stop: the last line is the sentence of work that stood still with the tool that stood still and its last line, the stand-in tool and the process it recorded as its browser are gone by their numbers (a number that the system gave to another process since is told from the stand-in by its command, and said), the record counts one stop, the report holds the last lines of the work, three frames are on disk. After the same line again: a second start ended well, the record says PASS after one stop, and the three frames are the same by sha256 and by time of writing. It starts and ends nothing itself |
| `running-says.mjs` | read by the verdict, runs nothing: holds every answer RUNNING that a line of the tool gave in the flow against the table of the handoff file that says what a RUNNING says. An answer names the word at work, ends with the line that was run, fits one row of the table, says that nothing is wrong only of a watched tool that has moved since the last look, and holds the sentence for Brandon only after a row of work that is not watched. A small flow that got no such answer is a problem of its verdict |
| `silence.mjs` | read by the verdict, runs nothing: holds what the last short test of a flow wrote about the silence of healthy work on that machine, in its record and in its report as `after.mjs` gathered them. The longest silence is the longest of the watched tools, the time after which watched work is ended is never under 45 minutes and is the largest of that, four fitted frames and four times the longest silence, the report has a row for each tool and for the time, and a LOOK line that says UNKNOWN for what the test did not run. Only where that test ended in PASS |
| `other-head.txt` | one line, a branch and a full commit: the head the job `windows-shaders` lists instead of this branch. Comments only means this branch |

The film's clone is made by a plain `git clone` into a folder with a space in its name, under the git defaults of
the machine. These helpers come from a second checkout beside it, so that the clone under test holds nothing the
handoff file did not put there.

The switches of the tool's own tests are set here through one variable. The handoff file never names it.

A word in the message of a push chooses the jobs. `[proof small]` leaves the 3840 jobs out, `[proof 3840]` leaves
the others out, `[proof shaders]` runs only the list of shader messages, `[proof upload]` runs only the upload's
own test, and `[skip ci]` starts no run. A job that is left out still starts, does nothing and ends green.

Every job ends green whatever happens, because a red run sends a mail. A green run means only that the machines
ran. The verdict of a job, PASS or FAIL with its first failing line, is in its log, in the file `verdict.txt` of
its artifact and in the summary of the job. The last job, `the verdicts`, needs every other job and puts one
table into the summary of the run (and into the artifact `verdicts`): one row a job, PASS, FAIL or NOT RUN. A job
that wrote no verdict is a row NOT RUN, never a PASS. A line that is made to fail and did fail is a passing line.

Hosted macOS machines update Chrome while a job runs. When that stops a render line, `flow.sh` does what the row
of step 2.2 of the handoff file says, as the agent would: the short test again, then the render line again, three
times at most in one job. The verdict lists those lines under names that end in `after-update` and
`test-after-real-update`. The update that the tool's own test makes up (job `windows-gitbash-small`) is a line of
its own and proves the same row on Windows. It is met in the middle of the render, with finished chunks on disk.

The calibration picture is drawn once for a build on the machine and kept. Every small job proves that with
chunks on disk: the first render call is ended when at least two chunks of film B are finished, the short test is
run again (the line `test-in-mid-render`), and the render line then goes to its end, where the films are joined
and proven. The flow notes the sha256 of the kept picture before and after that test, and a test that replaced it
is a `PROBLEM` of the verdict. In a small run the renderer keeps the render's chunks where the test keeps its
own, so the tool sets them aside while a small test runs and puts them back; a real render has a folder of its
own that the test never touches.

A short test that fails is made up too, by a switch that raises the floors of the comparison out of reach. Every
small job runs such a test first (the line `test-fails`), looks into the folder it leaves on the Desktop, runs the
test that passes and makes sure the folder is gone. The job `windows-3840-direct3d11` does it with real pictures
at 3840 x 2160 and runs no passing test: that the same frames pass on the same renderer is proven by the job
`windows-3840`. The 3840 jobs also keep the whole frames the machine drew in the artifact (folder `frames`).

The 3840 jobs end with the render line, which must refuse a stamp that is not released. Once the stamp is released
that line would start the real render on the test machine, so the flows ask `released.mjs` first and leave the line
out then, with a note, and the verdict does not want it. That branch was tried by hand on Linux and in the unit
tests; no run of the workflow has met a released stamp.
