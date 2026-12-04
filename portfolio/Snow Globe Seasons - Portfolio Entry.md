# Snow Globe Seasons

- Name: Snow Globe Seasons
- Kind: Interactive 3D miniature
- Year: 2026
- Live: https://snow-globe-perplexity.vercel.app (the globe itself, to shake in the browser)

## Card description

A glass snow globe to shake in the browser. Each shake fills the dome with the weather of its season and sets the same cottage, lamp, tree and pond down in the next: snow, then blossom, then paper lanterns, then lit pumpkin faces.

## Tags

- WebGL
- Three.js
- Motion design

## Line under the name

One cottage under glass, four seasons, and a shake that turns each into the next.

## Figures

| Figure | Label | Repo file |
|---|---|---|
| 4 | seasons in one globe | `config/showcase.json`, key `seasons` |
| 21 | takes in the film | `out/work/look-547/CUTLIST-cine-8a.json` on branch `agent/p6-look-534`, key `takes` |
| 7 | shakes on screen | the same file, key `cues`, the cues named `lift` |
| 4,608 | frames, each drawn on its own | the same file, key `frameCount` |

## The problem

A snow globe earns a second look only when it feels like an object: glass that bends the room behind it, weather that fills the dome and settles again, and a scene small enough to lean in to. The task was one globe that holds four seasons and turns from each to the next when it is shaken, in a browser, with nothing on screen but the globe and the controls needed to use it.

The film had a problem of its own. A first cut kept its distance, and the detail built into each season never reached the viewer. It had to become a film that goes inside the glass.

## What was built

The piece is a single glass globe on a dark table. Under the dome stand a stone cottage, a street lamp, one tree and a small pond on a carved base. Press Shake, or the space bar, and the globe lifts, the dome clouds over with the weather of its season, and the scene lands in the next one: snow and frost in winter, blossom and tulips in spring, paper lanterns and fireflies in summer, leaves, bats and carved faces glowing in the base in fall. Every season brings its own base, its own air and its own litter on the table around the globe.

The film runs 76.8 seconds in 21 takes, cut on the beats of its own score at 100 beats a minute. It opens close on the cottage in winter and pulls back to the whole globe, then goes inside each season in turn: the cottage door, the blossom from below, the string of lanterns, the lit faces. After summer three globes share the picture, and the last take holds four, shaken in turn until all four seasons stand side by side.

Each of the 4,608 frames is drawn on its own at 60 pictures a second, with 24 samples to a frame and up to 128 where the picture moves fast, behind a 180 degree shutter, so whatever moves blurs as it would in front of a camera. A loop of spring, 8 seconds long, closes on itself for the portfolio card.

## Decisions

1. **One scene, four seasons.** The cottage, the lamp, the tree and the pond never move. Only the season changes around them, so a viewer knows where to look and reads every change at once.
2. **The storm is the transition.** A shake fills the dome with the weather of the season, and the next season is set down behind it. No cut and no fade is needed.
3. **Go inside the glass.** The film leaves the whole globe for close takes in every season, at the door, under the blossom, along the lanterns and across the carved faces, and then comes back out.
4. **Cut on the beat.** All 17 cuts fall on beats of the score. Each single shake lifts on one bar line and lands on the next, so picture and sound arrive together.
5. **End on the whole year.** The film closes on four globes in one picture, each shaken into its next season, so it ends on all four seasons and not back where it began.

## Built with

- Rendering: three 0.187.0 on WebGL, with shaders written for the glass, the frost and the weather.
- Language and build: TypeScript 7.0.2, Vite 8.3.8.
- Tests: Vitest 4.1.12.
- Film and stills: playwright-core 1.59.0 for capture frame by frame, sharp 0.35.5 for pictures and their checks, meshoptimizer 1.3.0 for packed geometry, FFmpeg for the H.264 and AAC encode.

## Pictures and videos

| File | Alt text | Caption |
|---|---|---|
| `Snow Globe Seasons - Portfolio Looping Video - 1600x800.mp4` | A glass snow globe holding a stone cottage and a tree in pink blossom is lifted, fills with a storm of petals and settles again on a dark table. | Spring, shaken once: the dome fills with petals and clears. |
| `Snow Globe Seasons - Portfolio Screenshot - 1600x800.webp` | A glass snow globe on a mossy stone base holds a stone cottage, a lit street lamp, a small pond and a tree in pink blossom, with petals lying on the dark table around it. | Spring at rest, the first frame of the looping video. |
| `Snow Globe Seasons - Poster - 1920x1080.webp` | Four snow globes stand in a row on a dark reflecting table, holding winter, spring, summer and fall. | The last frame of the film: all four seasons side by side. |
| `Snow Globe Seasons - Still 01 - Winter Cottage Door - 1920x1080.webp` | Close on a snow covered stone cottage with a wreath on its wooden door, a lit street lamp beside it and snow falling. | Winter, close on the cottage door and its lit lamp. |
| `Snow Globe Seasons - Still 02 - Spring Cottage - 1920x1080.webp` | The stone cottage under a tree in pink blossom, with petals in the air, tulips in the grass and rings on the pond in front. | Spring from inside the glass, petals drifting over the pond. |
| `Snow Globe Seasons - Still 03 - Summer Yard - 1920x1080.webp` | The cottage at dusk with a string of glowing paper lanterns running to the tree, sunflowers by a wooden fence and the pond below. | Summer in the yard, paper lanterns strung from gable to tree. |
| `Snow Globe Seasons - Still 04 - Fall Faces - 1920x1080.webp` | Three carved pumpkin faces glow orange in a base of dark woven twigs, their light reflected on the table. | Fall, close on the carved faces lit inside the base. |
| `Snow Globe Seasons - Still 05 - Three Globes - 1920x1080.webp` | Three snow globes on a dark table, winter at the left, spring in the middle and summer nearest at the right, with soft lights behind. | Three globes in one picture: winter, spring and summer. |
| `Snow Globe Seasons - Portfolio Video - 1920x1080.mp4` | A film of 76.8 seconds that moves through winter, spring, summer and fall inside a glass snow globe and ends on four globes in a row. | The film: four seasons, seven shakes, cut on the beat. |

The film is in this folder as `Snow Globe Seasons - Portfolio Video - 1920x1080.mp4`: the Without Prompt cut at 1920x1080 with its sound, encoded smaller so that it stays under the limit the host sets for one file. The delivered film, `Snow Globe Seasons - Without Prompt - 1920x1080.mp4`, is larger than that limit and lies with the delivered files of the project, outside this folder.
