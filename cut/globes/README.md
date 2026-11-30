# Several globes in one picture: a trial (orders 450 and 454)

Decision 441 allows several globes in one picture, drawn by the page's own scene. This folder holds the trial of it: the layouts, a plan of two `globes` shots in the cut's form, and what was found. Nothing here is reached by a still, a film frame or a loop frame of one globe, and what the scene asks for a placed globe it does not ask for a globe at 0 0.

## How a picture is drawn

The stage holds one globe on its own axis, one simulation and one set of lens and light numbers. So every globe of a picture is drawn by itself, by the scene as it is, and the pictures are laid together by a tool.

1. The page (`src/capture/globes.ts`, `window.showcase.dev.placed.still` and `.frame`) takes the one camera of the whole picture and a globe's place on the table. It moves the camera against the place without turning it, and it moves the room the other way (`src/scene/place.ts`: the slab's shape and stone, the wall and the lamps), so the table's edges, the wall and the lamps stand where they stand for every globe. What lies round a globe's foot (its scatter, its pool of light, its shade, its mirror image) stays with the globe.
2. A picture may name one season as its room (`room`): every globe then stands before that season's wall, on that season's table tint, under that season's mirrored lights. Each globe keeps the lamps of its own season on that wall, or with `lamps: "room"` the room's lamps.
3. The tool (`tools/globes.mjs`, `tools/lib/globes.mjs`) gives each globe a share of every pixel by the distance from its figure (ball, base and both mirrored in the table). In the dark between two figures the shares pass into one another. Then every body is laid over what is there, the farthest first, by a picture of the parts that the page draws for it.
4. A globe that moves has a small timeline of its own (`PlacedTake`: the season it rests in, the seconds until its shake, the season it lands in). The page holds one simulation, so a globe's frames are drawn in a row before the next globe's, and the frames are laid together after.
5. A placed globe's scatter ends at the table's edge (`src/scene/edge.ts`, order 454). The scatter stays with the globe while the slab is moved, so the scene asks where a piece lies on the moved slab. A leaf, a petal or a grain is asked once, at its middle, where it is at that moment: it is drawn whole or not at all, so it may stand over the edge by less than half of itself and is never cut along the line. What is no piece ends at the edge's line: winter's frost and its lumps of snow, summer's heap of sand, spring's pool and its painted far petals, fall's light at the rim. The same holds at the front edge, at both side edges and toward the wall, at rest and through a change of season (the flying petals, the leaving mound, the flown leaves, the arriving ones). A globe at 0 0 is not asked.

## How to run it

```
npm run build
npm run globes -- --layout cut/globes/row-front.json --tier review --format hd
npm run globes -- --layout cut/globes/line-near.json --tier review --format hd --soften 1
npm run globes -- --layout cut/globes/row-240-front.json --tier review --format hd
npm run globes -- --shot cut/globes/trial-454.json --pick four-shaken-240 --tier review --format hd --fps 12 --frames 41-41 --even yes --soft 0.6
npm run globes -- --shot cut/globes/trial-450.json --pick four-shaken --tier draft --format preview --fps 12 --soft 0.6
npm run globes -- --shot cut/globes/trial-450.json --pick row-along --tier draft --format preview --fps 15 --bodies no
node tools/globes-sheet.mjs --joins out/work/globes/row-front-hd-review.png --out out/work/globes/joins.jpg --times 3
```

`--room <season|own>`, `--lamps room|own`, `--soft <ball radii>`, `--bodies no`, `--soften 1`, `--even yes|no`, `--frames a-b`, `--fps n`, `--force` are described at the head of `tools/globes.mjs`. Pictures and their records are written under `out/work/globes/`; every globe's picture is kept there by the engine's hash and its call, so a layout drawn again with other shares or another softening is laid together without the page and without the render's lock.

## A layout

`camera`: `position` and `aim` in the room's millimetres, or `aim` with `yawDeg`, `pitchDeg`, `distanceMm`; `fovDeg`; `apertureMm`; `focus` as a depth, as `{ "globe": n }` or left out for the aim. `globes`: each with `season` and `at` (`[x, z]` in mm from the middle of the table: across, and toward the hero camera), and `state` for a still. `room`, `lamps`, `softness`, `soften`, `even` as the flags.

## A `globes` shot in the cut's form

`tools/lib/globes-shot.mjs` reads a `globes` shot as `cut/FORM.md` of order 451 writes it: `bars`, either `takes` (each with `id`, `beats` and `camera` or `from`, `to`, `via`, `ease`; a hard cut where two do not join) or one camera on the shot, and each globe's `id`, `season`, `xMm`, `zMm` and `shake` (`beat`, `to`). The camera of a frame is worked out as that order's `src/film/moves.ts` works it out. The globes' time runs through the whole shot. `music` and `ambience` are not the picture's and are passed over. `trial-450.json` holds two such shots. Beside the form each carries `room`, and the one whose camera moves `lamps`. That order's own code at 14a71c01 (`buildCut`, `framePose`) cuts the two shots into frames and gives the same camera as this reader on the frames compared; its `planProblems` names `room` and `lamps` as fields that are not a globes shot's, so the form has to take them in.

A camera named from the config has no lens that a tool can read on this branch, so a camera here gives `apertureMm` and `focusShiftMm` in full. In the film the page knows a frame's whole camera and should hand it over.

## The rules of a globes shot (order 454)

- One room is named on the shot.
- Where the camera moves, every globe takes the room's lamps.
- Where a globe of the shot is shaken, the wide light is made one and the joins are the wider ones (`--even yes`, `--soft 0.6`).
- A globe far out of focus is softened (`--soften 1`).
- Globes shaken in the same bar stand 240 mm apart, axis to axis, each on its own path.

`row-240-front.json` and `row-240-low.json` hold the row at that distance at the depth that leaves the most table round it: the least way from a globe's axis to an edge is largest near z 556 (234 mm), and the layouts stand at z 550 (231 mm to the left edge, 232 mm to the right, 240 mm to the front). `trial-454.json` holds the same row with all four shaken in one bar. `row-240-plan.json`, `arc-plan.json` and `two-two-plan.json` look straight down at the table, to see the scatter against the edges.

## What was found

It holds: at rest, from every camera tried, the pictures read as one photograph of one table in one room. Row, arc, a line into the depth, two in front and two behind, two and three closer; cameras in front, lower and from the side. The joins on the table, the wall behind and a nearer globe over a farther one were looked at enlarged.

It does not hold by itself, and what mends it:

- Each globe in its own season's room: the wall changes in a band between the parts. A picture names one room.
- A globe far out of focus: the page's lens stands at a few places (8 at the review tier, 24 at the final), and the globe shows them as copies of itself. `--soften 1` softens such a globe by half the gap between two copies. More places of the lens for such a globe would mend it at the root.
- A moving camera: the same lamps stand at the same places in every season, coloured by the season. With each globe's own lamps a lamp would change colour where it crosses from one part to the next, so a shot whose camera moves takes `lamps: "room"`.
- A change of season: under the cover of its change a globe's glow lies on the whole of its own picture, and the parts stand as bands with straight edges. `--even yes` (the rule where a globe of the layout is shaken) makes the room's wide light one for all pictures, and wider joins (`--soft 0.6`) take the rest. This is the tool's work on the pictures, not the scene's. The root would be a page that lays the cover's light round the globe alone when it draws a placed globe.
- A season's scatter was not cut at the table's edge. Seen from above, fall's leaves lie up to 589 mm from their globe's axis, spring's petals 517 mm, winter's frost 170 mm and summer's sand 148 mm after a landing, and a globe placed nearer than that to an edge of the slab laid pieces past it, in the air: fall's leaves past the front edge in the row and the arc and past the right edge in the arc, spring's petals past the front edge in the two in front and two behind. Mended in order 454 at the page (point 5 above). What the mend leaves: the frost, the lumps, the heap, the pool, the far petals and the rim's light end at the edge's line without the softness the slab's own edge is painted with; summer's pool of light on the table (`src/seasons/summer/glass.ts`) is not cut and wants a globe at least its own reach inside; a piece in flight is gone at the moment its middle crosses the line.
- Globes shaken at once at 200 mm between their axes nearly touch: each ball swings about 30 mm to each side and neighbours swing against one another. The rule is 240 mm between their axes, each on its own path.

What this way cannot give: a globe mirrored in another's glass or seen through it (a nearer globe hides a farther one wholly), a globe's light and shade on its neighbour, a mirror image in the table beyond its own figure, and one set of lights for all (each globe is lit as its season is).

## The shot four and a smaller moment before it (order 469)

`four-v1.json` and `four-v2.json` hold the last shot of the film as one `globes` shot of 4 bars in winter's room: winter, spring, summer and fall from the left in a shallow arc open to the camera, each shaken into its next season, so the last picture reads spring, summer, fall, winter. In `four-v1.json` all four lift at beat 8 and land at beat 12. In `four-v2.json` they lift at beats 5, 6, 7 and 8 from the left and land at beats 9, 10, 11 and 12. The last 4 beats hold the four landed seasons in both. Three takes are joined without a cut: `four-gather` (6 beats) comes round from fall's end, low and near, `four-lock` (6 beats) pushes in too slowly to notice, `four-end` (4 beats) comes to rest a little nearer.

The staging: the axes stand at (-322, 478), (-188, 277), (42, 202) and (269, 286) on one circle, the outer two 150 mm nearer the front edge than the inner two. Neighbours stand 241.6, 241.9 and 242.0 mm apart; the least way from an axis to an edge of the table is 221 mm (winter, the left edge). The table's front edge is turned 18 degrees, so the cameras of the lock look along yaw 18 and see it square. The pitch is the lowest that leaves 40 mm of table below the frame's bottom row: 12 degrees at the lock, 10 degrees at rest. No frame of the shot shows the front edge.

`four-plan.json` looks straight down at the staging. `four-b-entry.json`, `four-b-lock.json` and `four-b-end.json` show the same staging through three higher cameras that a review proposed, fitted to it. `pair-first.json` and `pair-last.json` (spring and summer) and `three-first.json` and `three-last.json` (winter, spring and summer on a line into the depth) hold two candidates for a smaller moment of several globes earlier in the film, each at the first and the last camera of a slow move. Nobody is shaken in them, so they may stand nearer than 240 mm.

```
npm run build
node tools/globes.mjs --shot cut/globes/four-v1.json --room winter --lamps room --soft 0.6 --soften 1 --tier draft --format preview --fps 60 --frames 0-575
node tools/globes.mjs --shot cut/globes/four-v2.json --room winter --lamps room --soft 0.6 --soften 1 --tier draft --format preview --fps 60 --frames 0-575
```

Frames count from 0, and the shot has 576 of them at 60 a second. The shot is named `four-v1` in the one file and `four-v2` in the other, so the frames of the two lie in folders of their own under `out/work/globes/`.
