# render/: what the render at 3840 x 2160 carries

`RENDER-ON-YOUR-PC.md` and `tools/handoff.mjs` hold a checkout against this folder. Nothing here is read by the page
or the build, and nothing here changes the engine mark.

| path | what it is |
| --- | --- |
| `film/MARKS.json` | the marks of the film as delivered: the plan and its hash, the engine mark, the tier, the size, and the two files with their pictures and the sums of their sound. The check of the pin holds the checkout against it |
| `film/plan-cine-8a.json` | the plan of the cut, whose hash the marks name |
| `film/film-a.wav`, `film/film-b.wav` | the sound of the film with the prompt and of the film without it |
| `film/refs/` | twelve reference pictures of the delivered finals at half the size of the film, with their record `refs.json`. The short test holds what the card draws against them |
| `film/opening/` | the pack of the opening at the size of the film, the 738 pictures in which the prompt is typed, with its records |
| `DESIGN-581.md` | the design of the job and of the channel, step by step |
