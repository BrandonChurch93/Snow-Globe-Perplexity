# The helpers of the proof workflow

`.github/workflows/handoff-proof.yml` proves the handoff of the render at 3840 x 2160 on a hosted Windows machine,
in Windows PowerShell 5.1. It starts by hand alone, and the input `only` names the one job that runs.

| job | what it proves |
| --- | --- |
| `stage-zero` | the lines of the kickoff and of the channel's page: the folders, the gate, the first doctor, the programs of the render, the entries and the wait. With the input `relay` it runs them on a channel branch |
| `render` | the lines of `RENDER-ON-YOUR-PC.md`, from the check of the pin to the yes for the sending |

| file | what it does |
| --- | --- |
| `proof.ps1` | runs one line exactly as written, again while it answers RUNNING, and notes what came of it |
| `stage-zero.ps1`, `stage-zero-channel.ps1` | the flow of the job `stage-zero` |
| `render.ps1` | the flow of the job `render` |
| `stage-zero-lines.mjs` | takes the lines of a fenced block out of a text, by the heading it stands under |
| `stage-zero-verdict.mjs` | reads what the lines of a job did and writes its verdict |
| `verdicts.mjs` | in the last job, reads the verdict of every job and writes the one table of the run |

Every line of Claude Code that a flow runs is taken out of the text that gives it to Claude Code, by its heading
and the number of its block, and is run as it stands there, in `C:\render\snow-globe-4k`. A flow writes no such
line itself. The lines it does write are the Builder's, and the notes say so.

## What the job `render` puts in place of the real job

The notes of the job name each of these as A SUBSTITUTION OF THE PROOF.

- The channel is a branch of a bare copy on the machine, made by the channel's own tool with the texts of the
  commit. The flow writes the Builder's entries out of a second clone.
- The hosted machine has no graphics card. The check of the pin, `setup`, the first doctor, the five lines for
  FFmpeg and the doctor after them run as the PC runs them, and both doctors must fail: the first where the machine
  has no FFmpeg, the second because software draws. From the third doctor on the lines run with `HANDOFF_TEST` set,
  the switches of the tool's own tests: software may draw, and the film is made at the small size of those tests,
  960 x 540.
- The short test draws with the film's own draw tool. The pictures of the render come from the stand in of the
  tool's tests. The encoder, the pieces, the opening, the joins and the check of the two files are the real ones.
- Step 14, the sending, is not run. The sending tools are no part of this commit.

What it proves beside the lines themselves:

- FFmpeg 8.0.1, put under `programs\` by the five lines of the guide, runs there and has both encoders.
- A doctor that the tool ends at a time limit, and a render that a `STOP` ends, leave no process behind. The flow
  lists the processes after each, a second process looks on while the call runs to show that there was a tree to
  end, and a Chrome that the flow started before the first line is still there afterwards. The limit is the middle
  of the seconds in which the doctor before it had its Chrome open, and the doctor after it must pass again.
- After the `STOP` the render waits for `GO render`, and the sending waits for `GO send`.
- The render writes entries of its own into the channel.
- `check.json` holds what the sending reads, and its bytes and sums are those of the two files by the flow's own
  reading.
- No text of the channel names the folder of the user.
- What is new in the temp folder of the user is listed by name three times: after the doctors, after the short test
  and at the end. Beside it stands what lies in `out\work\t` of the clone, the folder the tool gives Chrome for its
  own temporary files. The list makes no verdict, since other programs of the machine write there too; it is read.

## How a run is read

Every job ends green whatever happens, because a red run sends a mail. A green run means only that the machines
ran. The verdict of a job, PASS or FAIL with its first failing line, is in its log, in the file `verdict.txt` of
its artifact and in the summary of the job. A line passes when its exit code is the wanted one and its output says
what it must. A note that begins `PROBLEM:` is a problem of the verdict, and so is a wanted line that never ran. A
line that is made to fail and did fail is a passing line. The last job, `the verdicts`, needs every other job and
puts one table into the summary of the run and into the artifact `verdicts`: one row a job, PASS, FAIL or NOT RUN.
A job that wrote no verdict is a row NOT RUN, never a PASS.
