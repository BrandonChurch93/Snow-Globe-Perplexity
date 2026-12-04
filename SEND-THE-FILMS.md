# The sending of the two films

This page is for Claude Code on the owner's PC. You read it when a whole Builder entry with a line `SEND TOOLS <40 characters>` names it by its path, `C:\render\snow-globe-4k\send\SEND-THE-FILMS.md`, and after you have taken that commit into `C:\render\snow-globe-4k\send` by the lines of the README. It stands in place of the line of step 14 of the render's guide: that line is not run. Steps 12 and 13 of the guide stay as they are and come first, the check of the files and the yes for the sending.

There is one line on this page. You run it, you read its last line, and you do what this page says for that last line. Everything else the line does by itself.

## The line

```powershell
node C:\render\snow-globe-4k\send\tools\send-films.mjs run --sender-sha256 <the 64 characters> --most-places 0 -- send --film C:\render\snow-globe-4k\film --clone C:\render\snow-globe-4k\parts --repo https://github.com/BrandonChurch93/Snow-Globe-Perplexity --branch film/4k-parts --author "Brandon Church <200545962+BrandonChurch93@users.noreply.github.com>" --trailer "Co-authored-by: Perplexity <noreply@perplexity.ai>" --pin <the 40 characters> --names "Snow Globe Seasons - With Prompt - 3840x2160.mp4/Snow Globe Seasons - Without Prompt - 3840x2160.mp4" --minutes 7
```

Two places in it are yours to fill, and nothing else in it changes:

- `<the 64 characters>`: the 64 characters that stand after the word `SENDER` in the Builder entry that names this page. They name the one sender that this line may run. With any other sender in the folder the line ends at once and calls nothing.
- `<the 40 characters>`: the 40 characters of the `RENDER PIN` entry, as in the guide.

The repository and the branch are those of your kickoff, under THE REPOSITORY and THE BRANCHES, the parts of the finished films; if your kickoff names others than this line, write those of your kickoff. If the Builder's entry itself gives a line for the sending, that line rules.

Run the line in the foreground with a time limit of 10 minutes (600000 ms). One call of it ends by itself: after about 8 minutes as a rule, and after a little more than 9 where it has to end a call of the sender that would not end.

## What you do at its last line

The last line begins with one of three words, and the exit code says the same.

- `GOES ON`, exit code 3: run the same line again at once, as it stands. Hours may pass this way. This is the usual end of a call while the parts go up.
- `SENT`, exit code 0: both films are on GitHub, whole and proven. Write the entry THE FILES ARE SENT, below.
- `STOPPED`, exit code 4: the line calls nothing more by itself, and you run nothing further. Write the entry THE SENDING STOPPED, below, with the last three lines, and wait for a Builder entry.

Any other end, which is a call that was ended before its last line, or a last line that begins with `ERROR:` (exit code 1): run the same line again, as it stands. Nothing is lost by that, because the line keeps a record of what it did and reads it first. If such an end comes three times running, write the entry THE SENDING STOPPED with what was printed, and wait.

`SENT` and `STOPPED` stand once they are reached: the same line run again prints the same end again, word for word, and calls nothing. So after a session that lost its memory you run the line of this page as it stands, and its last line tells you where the sending is.

The two lines above the last line are always the same two things: `SENDER EXIT CODE:` with the exit code of the sender, and under it the last line of JSON of the sender, byte for byte (or `SENDER LAST LINE: none` where no call gave one).

## The entries

Write an entry the way the README says under "To write an entry".

Before the first call of the line: `After BUILDER N. <time>, THE SENDING BEGINS.`

While `GOES ON` comes: before you run the line again, look at the clock. Where your last entry is 20 minutes old or older, write one first: `After BUILDER N. <time>, THE SENDING GOES ON.`, and under it the last three lines of the last call, word for word. So the Builder hears of the sending every 20 minutes, and the sending loses a few seconds each time.

After `SENT`: first line `After BUILDER N. <time>, THE FILES ARE SENT.` Under it the last three lines, word for word. They hold the sum of the manifest, by which the Builder proves at its end that it joins this very sending. Above the last three lines the call printed a line `FILES FOR THE ENTRY:` with whole paths and commas between them: add `--files` and exactly those paths to the line of the entry. They are the end as it was printed, with both names, their bytes, their SHA-256 and where the parts lie, and the last line and exit code of the sender, byte for byte. Then wait, as the README says under "To wait".

After `STOPPED`: first line `After BUILDER N. <time>, THE SENDING STOPPED.` Under it the last three lines, word for word, and the lines `SENDER SAID:` above them where there are any. Where a line `FILES FOR THE ENTRY:` stands above the last three lines, add `--files` and exactly those paths; where none stands, the entry goes without files. Then wait, as the README says under "To wait". The Builder's next entry names what follows, and where it gives a line, that line is run as it stands.

## What you never do

Remove nothing, move nothing and rename nothing, in `C:\render\snow-globe-4k` or anywhere else, for the sake of the sending. Where a folder is in the way of the sender, the line ends with `STOPPED` and says so; the folder stays as it is, and the Builder's entry names what follows.

Of the commit in `C:\render\snow-globe-4k\send` you run the one line of this page and nothing else: no other tool of that folder, no test and no script.

At `STOPPED` you run nothing further. Three things above all are not done then, whatever the lines above the last three say:

- Do not follow a printed line. Where the sender or the render's tool prints a line to run, such as one with the word `check` or the word `pin`, that line is not run. It is printed for the Builder.
- Do not mend anything by hand: no file, no folder and no setting.
- Do not raise `--minutes`, and change no other number of the line, where the output speaks of a time that ran out.

The last three lines go into the entry as they are: the exit code of the sender, its last line of JSON and the line `STOPPED`. The Builder's next entry names what follows.

Do not run `film-parts.mjs` by itself, do not change the line between two calls, and do not run two of these lines at once. Where the line must change, a Builder entry gives the new one.

## What the line does by itself

You need none of this to do your part. It stands here so that you and the Builder read the same rules.

The line calls the sender, `C:\render\snow-globe-4k\send\tools\film-parts.mjs`, with everything that stands after the two dashes. After each call it reads one thing: the field `way` in the last line of JSON that the sender printed. It reads no words and no exit code for their meaning.

- `done`: the end, `SENT`.
- `again`: the same call again at once.
- `wait`: the same call again after 20 seconds.
- `new-clone`, `new-out`, `new-scratch`: `STOPPED`, because the line of this page carries `--most-places 0`. So the sending uses the folders that the line names and no others, and a new folder is made only after a Builder entry that gives a line for it. Without that switch the launcher makes a new folder beside the one the line named first, with the next free number at its end, by one step that fails where the name stands already, hands the sender a name inside it and makes the same call again; the old folder stays as it is.
- `stop`, a value that is not in this list, or a last line of JSON without the field: `STOPPED`.
- No whole last line of JSON, a call that ended hard, or a call that ran out of time: the same call again.

After every call the line looks until no process that the call started lives, and only then does it call again or end. What it saw is written into its record, call by call. Before every call it looks whether the sender is still the one that the 64 characters name.

Every call of the sender gets `GIT_OPTIONAL_LOCKS=0` from the line itself, so that a `git status` which the sender or the render's tool runs in `C:\render\snow-globe-4k\film` reads the index there and does not write it anew.

The line writes below `C:\render\snow-globe-4k\send`, where the launcher keeps its record, and below `C:\render\snow-globe-4k\parts`, where the sender works; with `--most-places 0` it makes no new folder beside them. In `C:\render\snow-globe-4k\film` it writes, moves and removes no film and no frame. One thing is written there: in every call that comes to it the sender has the render's tool look at the pin, and every such look writes four report files in `C:\render\snow-globe-4k\film\out\work\handoff`: `pin.json`, `report-pin.txt` and `ended.json` anew, and new lines at the end of `job-pin.log`. The record of the check, `check.json`, and the yes for the sending, `approve-send.json`, lie in that folder and are not touched. On Windows the line starts Windows PowerShell to look at the processes of a call, and at each such start PowerShell writes one small file of its own anew, `StartupProfileData-NonInteractive` in the folder `AppData\Local\Microsoft\Windows\PowerShell` of the user's own folder; no code of the line writes it, and it is no finding. The line removes nothing that the launcher or the sender did not make themselves: a call takes away what it made and needs no longer, and a later call takes away what an earlier call left behind in the record or in the folder of the parts, as after a hard end. Its record lies in `C:\render\snow-globe-4k\send\out\work\send-films\send-1`.

## The bounds

Every one of the rules above has a bound. A bound that is reached ends the line with `STOPPED`, and the last line names the bound.

- A line has 10 minutes (600000 ms) from the program that runs it. A call of the sender is begun only in the first 30 seconds of a call of the line, and the sender itself ends its work after 7 minutes, by `--minutes 7`.
- A call of the sender that has not ended by itself is ended after 495 seconds, with every process it started.
- After every call the line looks for 15 seconds whether a process of that call still lives. What lives then is ended, and the line looks for 15 seconds more.
- The pause at `wait`: the same call again after 20 seconds.
- `again`: at most 200 times.
- `wait`: at most 60 times.
- New folders: none with the line of this page, by `--most-places 0`. Without that switch: at most 3 new places of each kind (`new-clone`, `new-out`, `new-scratch`), and none unless 8192 MiB are free on that disk.
- 3 calls running without a line of JSON, or 9 such calls in all.
- 3 calls running that the launcher ended at the time limit, or 9 such calls in all.
- 5 calls of the launcher running that found a process of an earlier call still alive.
- The most time in all: 8 hours from the first call.
