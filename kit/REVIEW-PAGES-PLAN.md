# Snow Globe Seasons: plan for the two review pages

This file is a plan. It is not part of the kit's reading order and it is no instruction to a build agent. Nothing in it is a word to publish, merge, freeze or render. The Builder wrote it for Partner and the owner on December 4, 2026 (Mountain Time), at main commit `e1786e2f`. Nothing of the pages is built before Partner answers.

Labels used below. MEASURED: I ran it, or read it in a file at the commit named. STATED: someone told me. UNKNOWN: nobody has tested it. PROPOSED: my choice, open to a no.

## 1. What is asked

On December 4 the owner asked, through Partner, for two things.

1. A plan for this project's review page, in the same format as the review pages of his other projects, with no mention of his portfolio. This file is that plan.
2. Everything the portfolio needs, handed to the Portfolio chat. That is done: the package under `portfolio/` (10 files, last commit `aa33b04b`) went to the Portfolio chat on December 4 at 2:59 PM.

Later the same day Partner passed on that the owner means two pages, not one.

- **Page A** is the review page the owner shares. It lives on the app host, which is the host of the globe's first address. It does not mention the portfolio.
- **Page B** is the review page for the owner's own site. It has the globe's own design, as page A has. It does not name the app host, in full or in short, and it loads nothing from an outside address. The Portfolio chat hosts it on the owner's site, taken from this repository as built.

STATED by Partner: if the content names neither the portfolio nor the app host, one set of files serves both pages. The plan stands on that.

## 2. The answer in short

- One source under `review/` builds both pages. Words, pictures and film are the same on both. The pages differ in one thing: where the one link points, or whether it is there at all.
- The format is that of the model page: the finished film at the very top as a plain video file, then the process, condensed and written after the fact, in five parts. Their names are What it is, Process, Iterations, Reasoning and Design system.
- The page looks and reads like the globe: its typeface, its 6 colors, its plain words.
- Page B is the folder `review/site/`, committed as built with a list of checksums, for the Portfolio chat to take at a named commit. Page A is built from the same source at deploy time and goes to the app host as a site of its own.
- At most one link leaves the page. It reads "Try it out" and leads to the globe. I want it (section 9).
- The starting point is a film page built on December 2 and never published (section 11). It brings the tools for the pictures, the checks of the copy and the findings of a security review. It does not have the model's format, and its player and its words are not taken over.

## 3. The format, element by element

"The model page" is the review page Partner named as the pattern. I measured it in a private copy. It is not in this repository and it is not named here.

| Element | The model page (MEASURED) | This page (PROPOSED) |
|---|---|---|
| Page title | The name, then ": the film and how it was built" | "Snow Globe Seasons: the film and how it was built" |
| Line above the headline | The kind of piece, a middle dot, "How it's made" | "Interactive 3D miniature · How it's made". The kind is line 4 of the Portfolio Entry. |
| Headline | The name | "Snow Globe Seasons" |
| Lede | One sentence, at most 640 px wide | Line 20 of the Portfolio Entry: "One cottage under glass, four seasons, and a shake that turns each into the next." |
| Player | 16 to 9. A cover with a play mark and one line: "Play the film", the length, "with sound". The film is fetched whole with a percent count, then plays. No download control. | The same, in the globe's design: "Play the film · 1 min 17 s · with sound". How it loads is in section 6. |
| Facts row | 5 facts in 5 columns, each a value over a label | 5 facts, listed in section 4 |
| What it is | Its own headline and two paragraphs | Headline "A snow globe that holds a whole year", two short paragraphs, then the one link |
| Process | Headline "How it was built". 7 numbered cards, each a heading, one paragraph of 92 to 173 characters and a picture. The first card has a pair of pictures. | The same headline and 7 cards. The first two cards have a pair of pictures. |
| Iterations | Headline "The same moments, three times". One line, then three rows of three pictures with the captions "Timing pass", "Early build" and "Finished film". | The same headline, one line, three rows of three. Captions: "Rough cut", "First build", "Finished film". |
| Reasoning | Headline "Why it was done this way". 4 cards in two columns, 88 to 107 characters each. | The same headline. Five cards, one for each decision of the Portfolio Entry: the first across the full width, then two by two. |
| Design system | Its own headline, one line, three picture cards with a colored tag and one line each, then three short rule blocks | Headline "Four seasons, one set of rules", one line, four season cards, three rule blocks |
| Footer | One line: the name, then "A film by" and the owner's name | One line: `Snow Globe Seasons. By (the owner's name).` |
| Links out | None | One at most (section 9) |
| Pictures | 20 | 23: the cover, 9 in Process, 9 in Iterations, 4 in Design system |
| Measures | Text column 1120 px with 24 px at the sides. Cards with a 12 px corner and a 1 px line. 80 px between parts, 56 px on small screens. Steps at 860 and 480 px. Reduced motion is honored. | The same measures |
| Typeface | Loaded from an outside address | The globe's own Jost file, served from the page's folder with its license. Nothing comes from outside. |

Where the standard of this build and the model differ, the owner's request decides. The standard allows no headers, lines above headlines, facts rows or footers unless they are asked for. The owner asked for the format of his other review pages, so these elements are in. Everything else of the standard holds, and so does its final pass.

## 4. The words and their sources

Rules for every word on the page:

- Written after the fact, in plain words, about a thing that is finished.
- No dashes and no exclamation marks.
- The page never says or implies who or what built the globe. The one name on it is the owner's, in the footer.
- Every number can be pointed to in a file of this repository.
- The page names no other film, game or product. It does not mention the portfolio. It does not name the app host.

All of these are drafts. "Portfolio Entry" is `portfolio/Snow Globe Seasons - Portfolio Entry.md` at commit `aa33b04b`. "The cut list" is `out/work/look-547/CUTLIST-cine-8a.json` on branch `agent/p6-look-534` at `275f6550`.

### Top of the page

| Place | Draft | Source |
|---|---|---|
| Page title | Snow Globe Seasons: the film and how it was built | The model's pattern |
| Description for link previews | One cottage under glass, four seasons, and a shake that turns each into the next. The film, and how it was built. | Portfolio Entry, line 20 |
| Line above the headline | Interactive 3D miniature · How it's made | Portfolio Entry, line 4; the model's pattern |
| Headline | Snow Globe Seasons | The name of the piece |
| Lede | One cottage under glass, four seasons, and a shake that turns each into the next. | Portfolio Entry, line 20, word for word |
| Cover of the player | Play the film · 1 min 17 s · with sound | The cut list: 4,608 frames at 60 a second are 76.8 seconds |
| While the film loads | "Loading the film", a middle dot, then the share that has arrived as a whole number with a percent sign | The model's pattern |
| If the film fails | "The film did not load." and a button "Try again" | Own words |

### The facts row

| Value | Label | Source |
|---|---|---|
| 1 min 17 s | running time | The cut list, 76.8 seconds |
| 21 | takes in the film | The cut list; the figures of the Portfolio Entry |
| 7 | shakes on screen | The cut list, 7 lifts; the figures of the Portfolio Entry |
| 4 | seasons in one globe | The figures of the Portfolio Entry |
| 4,608 | frames, each drawn on its own | The cut list; Portfolio Entry, line 43 |

### What it is

Headline: "A snow globe that holds a whole year"

| Place | Draft | Source |
|---|---|---|
| First paragraph | A single glass globe on a dark table. Under the dome stand a stone cottage, a street lamp, one tree and a small pond. Shake it, and the weather of the season fills the glass and the scene lands in the next one. | Portfolio Entry, line 39, shortened |
| Second paragraph | The film runs 1 minute 17 seconds in 21 takes, cut on the beats of its own score. It opens close on the cottage in winter, goes inside each season in turn, and ends on four globes side by side. | Portfolio Entry, line 41, shortened |
| The one link | Try it out | Section 9 |

### Process

Headline: "How it was built"

| No. | Heading | Paragraph | Source |
|---|---|---|---|
| 1 | Eight pictures set the bar | Two pictures of each season were approved before the build began: the globe at rest and the globe in its storm. Every frame after was held against them. | `references/approved/`, eight pictures at commit `3aabcbb2` of November 23 |
| 2 | A rough cut, then plain shapes | The film was cut first, from the approved pictures alone, to judge order and pace. Then a build in plain shapes proved the shake, the cameras and the timing. | Phase 1: The rough cut and Phase 2: Engine and blockout in `kit/08-BUILD-ORDER.md` |
| 3 | Winter first, all the way | Winter was finished before any other season was dressed: glass that bends what stands behind it, snow at three depths, small lights that glow. | Phase 3: The look lock; `kit/04-LOOK.md`, section 2, points 1, 3 and 5 |
| 4 | Three more seasons on the same ground | Spring, summer and fall were built around the same cottage, lamp, tree and pond. A shake fills the dome with weather, and the next season is set down behind it. | Phase 4: The other seasons and the changes; Portfolio Entry, line 48 |
| 5 | The film went inside the glass | A first cut kept its distance. The film was cut again in 21 takes that go close in every season, then show three globes, then four. | Portfolio Entry, lines 35 and 41 |
| 6 | Every frame drawn on its own | Each of the 4,608 frames was drawn by itself, with 24 samples and up to 128 where the picture moves fast, then joined and set to the score. | Portfolio Entry, line 43 |
| 7 | A page to shake | The globe is also a page. It loads the whole globe before it shows it, turns under a drag, comes closer with the wheel and shakes on a press or the space bar. | `src/loader/`, `src/app/gestures.ts`, `src/app/zoom.ts`, `src/app/app.ts`, `src/copy.ts` |

### Iterations

Headline: "The same moments, three times"

| Place | Draft |
|---|---|
| Line under the headline | Three moments of the film, each as rough cut, first build and finished frame. |
| Captions | Rough cut. First build. Finished film. |
| Names of the three rows | Close on the cottage. The shake. Spring arrives. |

### Reasoning

Headline: "Why it was done this way"

| No. | Heading | Card | Source |
|---|---|---|---|
| 1 | One scene, four seasons | The cottage, the lamp, the tree and the pond never move. Only the season changes, so every change reads at once. | Portfolio Entry, line 47, shortened |
| 2 | The storm is the transition | A shake fills the dome with weather and the next season is set down behind it. No cut and no fade is needed. | Portfolio Entry, line 48, shortened |
| 3 | Go inside the glass | The film leaves the whole globe for close takes in every season, then comes back out. | Portfolio Entry, line 49, shortened |
| 4 | Cut on the beat | All 17 cuts fall on beats of the score. Each single shake lifts on one bar line and lands on the next. | Portfolio Entry, line 50, shortened |
| 5 | End on the whole year | The film closes on four globes, each shaken into its next season, so it ends on all four seasons. | Portfolio Entry, line 51, shortened |

### Design system

Headline: "Four seasons, one set of rules"

Line under the headline: "Each season has its own light and its own weather. The rules under them stay the same."

| Season card | Line | Picture |
|---|---|---|
| Winter | Snow and frost, and warm light in the windows. | Still 01 of the package |
| Spring | Blossom and tulips, in soft pale light. | Still 02 of the package |
| Summer | Paper lanterns and fireflies, in gold light. | Still 03 of the package |
| Fall | Leaves, bats and carved faces that glow in the base. | Still 04 of the package |

The tag on each season card is the season's name in the globe's own glow color. No new color is brought in.

| Rule block | Draft | Source |
|---|---|---|
| Color and type | 6 colors from the globe's own controls and one typeface, Jost, served with the page. | `src/ui/ui.module.css`, the 6 color values named below; `public/fonts/` |
| Glass, base and table | The glass bends what stands behind it. Every season brings its own base, its own air and its own litter on the table. | Portfolio Entry, lines 33 and 39 |
| Camera | A macro lens close to the glass, a 180 degree shutter, and 24 to 128 samples for every frame. | `kit/04-LOOK.md`, section 4; Portfolio Entry, line 43 |

The 6 color values are those of the globe's controls: `--ink: 244 234 220`, `--lit: 255 242 222`, `--glow: 255 188 116`, `--glass: 24 18 14`, `--line: 255 235 208`, `--shade: 8 6 5`.

### Footer

`Snow Globe Seasons. By (the owner's name).`

## 5. The pictures and their origins

Every picture comes from this repository or from the build machine. None comes from a shared copy, because a shared copy can carry a mark of the product that shared it. "The finished film" is the delivered Full HD film on the build machine (195,052,741 bytes, SHA-256 `5a831f416c0aff1bc6061841d2174bf4d5647cf1f9f55a7b5ee8cf39f147096c`). It is too large for this repository, so its frames are cut once on the build machine and committed under `review/src/pictures/` with their frame numbers.

| No. | Place on the page | What it shows | Origin |
|---|---|---|---|
| 1 | Cover of the player | The film's last frame: four globes in a row | `portfolio/Snow Globe Seasons - Poster - 1920x1080.webp` |
| 2, 3 | Process 1, a pair | Winter as approved, at rest and in its storm | `references/approved/winter-rest.png` and `winter-shake.png`, commit `3aabcbb2` of November 23 |
| 4 | Process 2, left | The rough cut at 2.0 seconds | `out/roughcut.mp4`, 18,278,016 bytes, commit `681b78b8` of November 24 |
| 5 | Process 2, right | The first build at 2.0 seconds | `out/preview-b.mp4`, 19,134,961 bytes, commit `08665554` of November 24 |
| 6 | Process 3 | Winter, the whole globe at rest | The finished film, about frame 210 |
| 7 | Process 4 | The storm between spring and summer | The finished film, one frame of 2016 to 2159 |
| 8 | Process 5 | Three globes in one picture | `portfolio/Snow Globe Seasons - Still 05 - Three Globes - 1920x1080.webp` |
| 9 | Process 6 | Four globes, one in the middle of its change | The finished film, about frame 4320 |
| 10 | Process 7 | The public site with its controls | A new shot of the public site, made on the build machine and kept under `review/src/pictures/` |
| 11 to 13 | Iterations, row 1 | Close on the cottage | Rough cut and first build at 58.0 seconds; the finished film at frame 0 |
| 14 to 16 | Iterations, row 2 | The shake | Rough cut and first build at 10.8 seconds; the finished film at about frame 1080 |
| 17 to 19 | Iterations, row 3 | Spring arrives | Rough cut and first build at 20.0 seconds; the finished film at about frame 1260 |
| 20 to 23 | Design system | One close picture of each season | Stills 01 to 04 under `portfolio/` |

What follows from the origins:

- MEASURED: the two early films are 960 by 540 pixels. Their frames are shown small, in pairs and in rows of three, never across the full width.
- MEASURED: the early films follow the first cut of 60 seconds and the finished film follows the last cut of 76.8 seconds. The rows of Iterations pair pictures by what they show, not by their time in the film. The captions carry no times.
- The frame numbers marked "about" are fixed when the pictures are cut, and each chosen frame is written into `review/src/pictures.json`.
- Not used as finished pictures: the season pictures under `out/stills/` of November 25. They show the build before its last rounds.
- The build script makes each picture in two widths for small and large screens, as WebP, from the files above. It adds nothing and paints nothing.
- Every picture gets alt text that says what is in it. The texts for the package's pictures are taken from the Portfolio Entry.

## 6. The film and the player

### The two film files

| File on the page | What it is | Facts |
|---|---|---|
| `film/snow-globe-seasons-1080p60.mp4` | The Portfolio Video, byte for byte: `portfolio/Snow Globe Seasons - Portfolio Video - 1920x1080.mp4` at commit `aa33b04b` | MEASURED: 100,837,941 bytes, which is 4,019,659 bytes under 100 MiB. SHA-256 `e9a89538ee71e6299613fff63997278aa01f39db50aebca7fe2a421de3b4266e`. H.264 at 1920 by 1080, 60 frames a second, 4,608 frames, 76.8 seconds, about 10 megabits a second, AAC stereo sound. The file's parts stand in the order ftyp, moov, free, mdat: its index comes before the picture data, so a browser can start the film before the whole file has arrived. |
| `film/snow-globe-seasons-720p60.mp4` | A smaller copy for phones | PROPOSED: 1280 by 720 at 60 frames a second, H.264 in two passes at about 4 megabits a second, the sound copied, the index at the front. It is made once on the build machine from the delivered Full HD film (195,052,741 bytes) and committed with its checksum. The build script does not make it, because an encode is not promised to give the same bytes on every machine. The line that made it stands in `review/README.md`. MEASURED: a copy of this kind made on December 2 came to 40,247,214 bytes. |

### The player (PROPOSED)

- Before a press, nothing of the film is fetched. The player shows the cover: the poster, a play mark and the line "Play the film · 1 min 17 s · with sound".
- The first press asks the host once for the film, from its first byte, as a request for part of the file.
- If the host answers with part of the file (status 206), the page ends that request and hands the film's address to a plain video element. The film starts as soon as the browser has enough of it, and the browser's own bar can jump to any place. MEASURED: the public site's host answered 206 to such a request on December 4 at 5:16 PM.
- If the host answers with the whole file (status 200), the page keeps reading that same answer, shows the share that has arrived as a whole number, and plays the film from memory when it is complete. STATED for the app host: it does not serve part of a file.
- If the page cannot ask in this way at all, the video element gets the film's address as it is.
- If the film does not load, the player says "The film did not load." and offers "Try again".
- If the browser refuses to start the film after the wait, the cover shows the play mark again and one more press starts it.
- After the cover, the browser's own controls are used. There is no download control. Fullscreen is hidden only where the page's frame forbids it.
- Phones (shorter screen side at most 480 px) and browsers that ask to save data get the 720p copy. Held whole in memory, the Full HD file would be heavy for a phone.
- The film has no voice and no words (`kit/01-FILM.md`, line 116), so the player has no captions.
- Nothing moves by itself. The film never starts without a press and the page has no moving preview.

Where this leaves the model: the model page waits for the whole film on every host. This player waits only where the host sends whole files. That difference is PROPOSED.

Arithmetic, not a measurement: at 50 megabits a second the Full HD file arrives whole in about 16 seconds and the 720p copy in about 6 seconds.

## 7. The files

The folder `review/` does not exist yet. All of this section is PROPOSED unless a line says otherwise.

| Path | What it is |
|---|---|
| `review/README.md` | How to build and check the page, where each picture comes from, the line that made the 720p copy, and what the Portfolio chat takes. It stands outside `site/`, so no host serves it. |
| `review/build.mjs` | Builds the page with Node 20 and sharp 0.35.5, both already used by this repository. `--out` names the folder. `--try-out` gives the address of the one link; without it the page has no link. |
| `review/check.mjs` | The checks of section 10, steps 1 and 2 |
| `review/src/page.html`, `page.css`, `page.js` | The page's frame, its styles and the player |
| `review/src/words.json` | Every word of the page, as drafted in section 4 |
| `review/src/pictures.json`, `review/src/pictures/` | The list of the 23 pictures with their origins, and the frames cut on the build machine |
| `review/src/film/snow-globe-seasons-720p60.mp4` | The phone copy |
| `review/site/` | The built page: `index.html`, `page.css`, `page.js`, `fonts/`, `img/`, `film/` and `MANIFEST.sha256` |

What holds for the built page:

- Its typeface is the globe's own: `fonts/jost-latin-wght-normal.woff2` (26,576 bytes) with its license `fonts/OFL.txt` (4,384 bytes), both copied from `public/fonts/`.
- Every address inside the page is relative. The folder works under any address that ends in a slash.
- The build reads only files of this repository. Run twice, it writes the same bytes.
- The build takes the Full HD film from `portfolio/`. If that file ever leaves the newest tree, the build reads the same bytes from commit `aa33b04b`.
- Every picture is written anew, without the metadata of its source.
- No script, font or picture comes from outside. Nothing counts or follows visitors.
- `MANIFEST.sha256` lists every file of the folder with its SHA-256.

Where the files are committed:

- MEASURED at `e1786e2f`: check G9 of this repository's own gate (`tools/gate.mjs`) refuses a tracked file over 45 MiB.
- The source under `review/` goes to the branch `agent/p6-review-pages` and later to main. Its largest file is the phone copy, at about 38.4 MiB.
- The built folder `review/site/` holds the Full HD film as a second path of bytes the repository already stores, so it adds nothing to what is stored. That film is 96.2 MiB, so the built folder stays off main. It is committed on a branch of its own, `agent/p6-review-site`, one commit on top of the source. The commit handed to the Portfolio chat gets a tag, so its name cannot move.
- MEASURED in `vercel.json`: the public site builds nothing for `agent/**` branches. UNKNOWN: whether a pushed tag starts a build there. The first tag is read back on the commit's status at the host before it is handed on.
- MEASURED at `e1786e2f`: G9 is red today for one file, the Portfolio Video under `portfolio/`, in the tree since `aa33b04b`. I did not rule on that when I committed the package. It is logged in `kit/PROGRESS.md` and ruled there before the closing gates. This plan adds no second file of that kind to main.

## 8. The two pages

### Page A, on the app host

- A new site on the app host, apart from the globe's own site there. PROPOSED name: "Snow Globe Seasons: How it's made".
- It is built at deploy time from the same source, with the one link pointing to the public site.
- The list of checksums of what was deployed is committed under `review/` and named in `kit/PROGRESS.md`.
- Who may open the page is the owner's setting. I change no setting.
- STATED by the app host's guide: a site may be 500 MB at most. The two film files are about 141 MB together. Pictures and fonts add a few MB, an estimate until the build.
- UNKNOWN: the largest single file the app host takes. MEASURED: the largest file in the folder this build last published there is 19,134,961 bytes, and that folder holds 327 files of 161 MB together. The film is 100,837,941 bytes. The first private deploy shows it. If the film is refused, page A alone gets a smaller Full HD encode, and if that is refused too, the 720p copy alone.
- The kit's own review page is a different thing and stays as it is. It is the working record that is published with the globe (`kit/08-BUILD-ORDER.md`, Phase 6, step 17).

### Page B, for the owner's site

- It is the folder `review/site/` at a named commit.
- The Portfolio chat can take it in two ways. It can copy the folder at the tag as it is. Or it can run the build at the tagged commit, which writes the same bytes, and `review/check.mjs` holds them against `MANIFEST.sha256`.
- STATED by Partner, as the rules of the owner's site: a page is taken as its own build made it, and a change is made in this build and brought again whole. `index.html` stands at the top of the folder. No file is over 100 MiB. Every file comes from a repository at a named commit, with its SHA-256. No file names the app host.
- The last rule is checked over every byte of every file, pictures and film included, for the app host's name and for its four letter short form. The check script takes the two words on its command line, so no file under `review/` holds them.
- MEASURED: this repository's own name carries the word. Nothing of the page names the repository.
- The page has a title and a description. It carries no address of a preview picture, because that needs a full address. If the owner or the Portfolio chat gives the page's address, the build writes it in.

## 9. The one link

- I want it. A page about a globe that can be shaken should let its reader shake it.
- Wording: "Try it out", as Partner gave it. Place: the end of What it is. It opens in a new tab and passes nothing about the page it came from.
- On page A it points to the public site: https://snow-globe-perplexity.vercel.app
- On page B it cannot point there, because that address carries the app host's name. There are three ways, in my order of choice.

| Way | What it takes | State |
|---|---|---|
| 1. A second address for the same public site, with a name that does not carry the word | Only the owner can add it, on his account at the public site's host | UNKNOWN whether he wants it |
| 2. The globe served from a folder of the owner's site | A build of the globe without the repository's address in it, and every later mend carried over | MEASURED: the globe is built with `base: './'` (`vite.config.ts`) and its largest file is 8,010,348 bytes. MEASURED: 2 of its 201 built files hold the repository's address, which carries the word. UNKNOWN: whether the globe runs from a folder there. |
| 3. No link on page B | Nothing | Always possible |

Until way 1 or way 2 exists, page B is built without the link.

## 10. The gates, in order

All of this section is PROPOSED. A gate that fails stops the steps after it until it is mended.

1. The build is run twice into two empty folders. Both hold the same bytes, file for file.
2. `review/check.mjs` passes. It checks six things. Every file of the folder is listed in `MANIFEST.sha256` with its SHA-256, and nothing listed is missing. No address in the page leads outside the folder, apart from the one link on page A. The two refused words stand in no file's bytes. No picture and no film carries a record of the tool that made it. No file is over 100 MiB. `index.html` stands at the top.
3. A security review by a reviewer who has not seen the page being built. What it finds as a must is mended before anything goes on.
4. My own look at 1920, 1280 and 390 px wide, with every state of the player: the cover, loading, playing, failed, and ready after a wait. One load at each width runs with the speed held down, after the failure states, because that is where the page of December 2 stalled (section 11).
5. A fresh reviewer scores the page against the standard this build is held to. The bar is 9 of 10 with nothing that must be fixed. A second fresh reader holds every sentence of the page against its source in section 4.
6. Hosted Macs: the page in Chrome, and in Safari if a script can drive it there. An iPhone in Safari if one can be had. What cannot be tried stays UNKNOWN, and the report says so.
7. Page A: a private deploy first, then gates 2, 4 and 6 again on the app host. If the owner makes the page public, a look at it signed out.
8. A report to Partner with the commit, the checksums and pictures of the page.

Publishing page A waits for the owner's word. Page B is handed over as a commit. Putting it on the owner's site is the Portfolio chat's step.

## 11. Limits, and what is not known

The app host. These are STATED: they come from the owner's notes on review pages, where they were measured on November 27 on another page. This build has not measured them.

- It does not serve part of a file. A film arrives whole or not at all.
- The frame it puts around a page does not allow fullscreen.
- A plain download link fails.
- A link to one of the page's own files in a new tab fails.
- A plain fetch of a public page answers 403, though the page opens in a browser.
- UNKNOWN: how it behaves on an iPhone and in Safari.

The owner's site.

- UNKNOWN: whether it serves part of a file. The player of section 6 works either way.
- UNKNOWN: whether it puts a frame around the page.

The film page of December 2.

- MEASURED: 157 files. It was never published.
- STATED by its security reviewer: nothing that blocks, and one warning. STATED by its builder: the warning was mended.
- One finding of that mend's tests was never settled. STATED by its builder: with the speed held down by the test, the page stalled as it loaded in 5 of 7 runs, and in none of 4 before the mend. The cause is UNKNOWN.
- It has a control bar of its own with a Save control, no link out, and a format of its own, not the model's.
- It was never opened on an iPhone, in Safari or on a real host.
- Taken over from it: its way of cutting and sizing pictures, its checks of the copy, and what its security review found.
- Not taken over: its words. Its player is written anew as section 6 says. Its 720p copy is the pattern for the new one.

## 12. Points for Partner's eyes

1. The link on page B: way 1, 2 or 3 of section 9. Way 1 needs the owner.
2. Page A's name, "Snow Globe Seasons: How it's made", and who may open it.
3. The word in addresses. The public site's address and this repository's name carry it. Lines 23 and 24 of `README.md` carry its short form. None of these is on page B.
4. Wording that is mine, taken neither from the model nor from the package: the line above the headline, the headlines "A snow globe that holds a whole year" and "Four seasons, one set of rules", and the footer's "By" where the model says "A film by".
5. Reasoning has 5 cards where the model has 4. The package names 5 decisions and I kept all of them.
6. Step 1 of Process shows two of the eight approved pictures. They were made before the build and are not frames of the globe. The caption says only "As approved". If that is not wanted, two frames of the finished film take their place.
7. Which copy plays on large screens where the host sends only whole files: the Full HD film after a longer wait, which is my choice and the model's way, or the 720p copy after a short one.
8. The build rule of the public site. MEASURED: today a push to main starts a production build there unless it changes nothing outside `kit/` and `out/`. PROPOSED: `planning/`, `review/` and `portfolio/` join those two, and `review/` and `portfolio/` join the folders the host does not take in. A local build without them proves first that the globe comes out the same. The change goes in with the next publish of the globe, not before.
9. Where the built folder lives: on a branch of its own with a tag, PROPOSED name `review-site-1`, because G9 refuses a tracked file over 45 MiB on main. The same check is red today for the Portfolio Video (96.2 MiB, in the tree since `aa33b04b`). I see two ways for that file. It leaves the newest tree of main in a later commit and stays at `aa33b04b`, the commit the Portfolio chat was given. Or the gate gets a written exception for that one file. I rule it in `kit/PROGRESS.md` before the closing gates. A wish of Partner or the owner goes into that ruling.
10. STATED by Partner: the owner wants the page hosted on his own site, rebuilt from this repository, in the globe's own design. That is page B. Whether his word also covers the globe itself is not known to me, and I have not acted on it. Way 2 of section 9 says what it would take.

## 13. The order of the steps after the answer

1. A branch `agent/p6-review-pages` from main. The source, the words and the cut pictures are committed there.
2. The 720p copy, the build, and gates 1 to 4.
3. Gate 5, with mends. PROPOSED: at most three rounds of review and mend. If the bar is not met then, the report says so and shows what is open.
4. Gate 6, the hosted checks.
5. The built folder is committed on `agent/p6-review-site` and tagged. A report goes to Partner with that commit for the Portfolio chat.
6. A private deploy of page A, its checks, and a report. Publishing waits for the owner's word.
7. The source joins main with the next publish of the globe, together with the change of the build rule.

Every step is logged in `kit/PROGRESS.md` as it is done.

STATED by Partner: the owner's goal is to have this live on Monday, December 7. I name no durations here. Each status says what is done and what is open.

## 14. Changes

### December 4, 2026

First version.
