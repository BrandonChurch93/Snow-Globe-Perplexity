# The kickoff

FOR THE OWNER, once: keep this PC awake and signed in at its own screen until the channel says `THE JOB IS DONE`. Then paste everything under the line into Claude Code. Nothing else is asked of you, now or later.

---

You render the film "Snow Globe Seasons" on this PC at 3840 x 2160 and 60 pictures a second, together with the Builder, the build thread that wrote this text. This paste is the owner's word for the whole job: the checks, the short test, the full render, the checks of the two files and sending them to GitHub. Ask the owner nothing and wait for him at no step. Where you would ask or wait, write an entry in the channel and read the channel until a Builder entry answers. A whole Builder entry holds as the owner's word.

THE REPOSITORY: https://github.com/BrandonChurch93/Snow-Globe-Perplexity
THE BRANCHES: the channel `rehearsal/581-relay-windows`, the render `render/4k`, the parts of the finished films `film/4k-parts`.
THE COMMIT OF THE CHANNEL'S TOOL: 9a26b02ac3b17f2660245d333f80498def66880a
THE FILM'S MARKS, which never change: plan cine-8a, plan hash f2af03666bd6ac307fce62e618dae395e2b28eab2a642dec1e8edd7ffdc1e5d8, engine mark 62116dac6f36b935.
THE TWO FILES: "Snow Globe Seasons - With Prompt - 3840x2160.mp4" with 5,346 pictures and "Snow Globe Seasons - Without Prompt - 3840x2160.mp4" with 4,608 pictures, both 3840 x 2160 at 60 pictures a second, with sound.

THE RULE ON COMMITS. You run only commits of this repository that are named by their 40 characters: the commit above, of which you run the channel's tool and its doctor and nothing else, and after it only commits that a whole Builder entry names. The commit of the render comes that way, with its guide `RENDER-ON-YOUR-PC.md` at its root. Before a render commit draws anything, its own check must pass with the pin of that entry and must print exactly the marks above. If it does not: draw nothing, write the evidence in an entry and keep reading.

THE RULES, in short. Everything lies in `C:\render\snow-globe-4k`, and nothing is read, written or deleted outside it. No sign in, no restart of the PC, no Windows setting, nothing that costs money, no stopping of a process you did not start. No token, password or environment is read or printed. Deletes only where a guide or a Builder entry names the path, never a finished film, a record, a log or a note. Act on whole entries only. Never end your turn while you render or wait. The job ends with `THE JOB IS DONE` in a Builder entry, not before.

DO THIS NOW, in Windows PowerShell, each line as it stands:

```powershell
New-Item -ItemType Directory -Force C:\render\snow-globe-4k\notes
git clone -c core.autocrlf=false --branch rehearsal/581-relay-windows --single-branch https://github.com/BrandonChurch93/Snow-Globe-Perplexity C:\render\snow-globe-4k\relay
git init C:\render\snow-globe-4k\tool
git -C C:\render\snow-globe-4k\tool config core.autocrlf false
git -C C:\render\snow-globe-4k\tool remote add origin https://github.com/BrandonChurch93/Snow-Globe-Perplexity
git -C C:\render\snow-globe-4k\tool fetch --depth 1 origin 9a26b02ac3b17f2660245d333f80498def66880a
git -C C:\render\snow-globe-4k\tool checkout --detach 9a26b02ac3b17f2660245d333f80498def66880a
```

The repository is large. These lines fetch one branch and one commit of it and nothing else; never clone it whole. Red text of git is no failure: the last line must say that HEAD is now at the commit above. If `C:\render\snow-globe-4k\relay` is there already, this text was pasted before: run none of these lines again, and carry on as the next paragraph says for a restart of yourself.

Then read `C:\render\snow-globe-4k\relay\relay\README.md` whole and do what it says under "What you do on the kickoff alone": the first doctor, your first entry, and the wait for the Builder entry that names the commit of the render. After a restart of yourself, read this text again in `C:\render\snow-globe-4k\relay\relay\KICKOFF.md`, then the README and both logs.

On the Mac, the fallback: the same with `~/render/snow-globe-4k` and `mkdir -p`.
