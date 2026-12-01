# Several globes in one picture (orders 450, 454 and 462)

Decision 441 allows several globes in one picture, drawn by the page's own scene. This folder holds the trial of it: the layouts, a plan of two `globes` shots in the cut's form, and what was found. The animatic of a plan and the film draw a `globes` shot the same way (below). A still, a film frame and a loop frame of one globe call no tool of this folder. The same shaders draw them, though. What a globe of such a picture asks more (the table's edge, the ball's outline, one room for all) stands in the scene behind three values: the room's place, `uOutline` and the room named. In a frame of one globe they are 0 0, 0 and none, and none of it is asked.

## How a picture is drawn

The stage holds one globe on its own axis, one simulation and one set of lens and light numbers. So every globe of a picture is drawn by itself, by the scene as it is, and the pictures are laid together by a tool.

1. The page (`src/capture/globes.ts`, `window.showcase.dev.placed.still` and `.frame`) takes the one camera of the whole picture and a globe's place on the table. It moves the camera against the place without turning it, and it moves the room the other way (`src/scene/place.ts`: the slab's shape and stone, the wall and the lamps), so the table's edges, the wall and the lamps stand where they stand for every globe. What lies round a globe's foot (its scatter, its pool of light, its shade, its mirror image) stays with the globe.
2. A picture may name one season as its room (`room`): every globe then stands before that season's wall, on that season's table tint, under that season's mirrored lights. Each globe keeps the lamps of its own season on that wall, or with `lamps: "room"` the room's lamps.
3. The tool (`tools/globes.mjs`, `tools/lib/globes.mjs`) gives each globe a share of every pixel by the distance from its figure (ball, base and both mirrored in the table). In the dark between two figures the shares pass into one another. Then every body is laid over what is there, the farthest first, by a picture of the parts that the page draws for it.
4. A globe that moves has a small timeline of its own (`PlacedTake`: the season it rests in, the seconds until its shake, the season it lands in). The page holds one simulation. So the trial tool draws a globe's frames in a row before the next globe's and lays the frames together after. The animatic and the film draw a frame at a time, its globes one after another (`tools/lib/globes-film.mjs`).
5. A placed globe's scatter ends at the table's edge (`src/scene/edge.ts`, order 454). The scatter stays with the globe while the slab is moved, so the scene asks where a piece lies on the moved slab. A leaf or a petal is asked once, at its middle where it comes to rest, moved on by what a gust of a change carries it. The short way a landing pushes it before it settles (a petal's slide, a leaf's skitter) is not counted: through it the piece is drawn or left out by its resting place. A grain is asked where it is at that moment, and a falling grain, drawn as a line from where it was to where it is, at each end of the line. A leaf, a petal and a grain that is no such line are drawn whole or not at all and are never cut along the edge, so one at rest may stand over the edge by less than half of itself. What is no piece ends at the edge's line: winter's frost and its lumps of snow, summer's heap of sand, spring's pool and its painted far petals, fall's light at the rim. The same holds at the front edge, at both side edges and toward the wall, at rest and through a change of season (the flying petals, the leaving mound, the flown leaves, the arriving ones). A globe at 0 0 is not asked.

## How to run it

```
npm run build
npm run globes -- --layout cut/globes/row-front.json --tier review --format hd
npm run globes -- --layout cut/globes/line-near.json --tier review --format hd --soften 1
npm run globes -- --layout cut/globes/row-240-front.json --tier review --format hd
npm run globes -- --shot cut/globes/trial-454.json --pick four-shaken-240 --tier review --format hd --fps 12 --frames 41-41
npm run globes -- --shot cut/globes/trial-450.json --pick row-along --tier draft --format preview --fps 15
node tools/globes-sheet.mjs --joins out/work/globes/row-front-hd-review.png --out out/work/globes/joins.jpg --times 3
```

`--room <season|own>`, `--lamps room|own`, `--soft <ball radii>`, `--bodies no`, `--soften 1`, `--even yes|no`, `--frames a-b`, `--fps n`, `--force` are described at the head of `tools/globes.mjs`. A layout is drawn as it says and by these flags; a shot is drawn by its rules (below), and on a shot the flags are for a trial. Pictures and their records are written under `out/work/globes/`; every globe's picture is kept there by the engine's hash and its call, so a layout drawn again with other shares or another softening is laid together without the page and without the render's lock. A trial's record names `compositor` beside `engineHash`: the fingerprint of the three files that lay the pictures together. A kept picture of a globe's parts names it too, and under another it is drawn again.

## A layout

`camera`: `position` and `aim` in the room's millimetres, or `aim` with `yawDeg`, `pitchDeg`, `distanceMm`; `fovDeg`; `apertureMm`; `focus` as a depth, as `{ "globe": n }` or left out for the aim. `globes`: each with `season` and `at` (`[x, z]` in mm from the middle of the table: across, and toward the hero camera), and `state` for a still. `room`, `lamps`, `softness`, `soften`, `even` as the flags.

## A `globes` shot in the cut's form

`tools/lib/globes-shot.mjs` reads a `globes` shot as `cut/FORM.md` writes it: `bars`, `room`, either `takes` (each with `id`, `beats` and `camera` or `from`, `to`, `via`, `ease`; a hard cut where two do not join) or one camera on the shot, and each globe's `id`, `season`, `xMm`, `zMm` and `shake` (`beat`, `to`). The camera of a frame is worked out as `src/film/moves.ts` works it out: a moving take that the next take of the shot goes on from is laid over one frame more and is on its `to` on that next take's first frame (ruling 474), so no frame stands at a join. That is so where the next take begins exactly on its `to`, and within 0.001 (mm, degrees) of it too, unless the next take begins nearer to where the take's own way, laid over its own frames, is one frame past its last: a take written in that older way keeps its own frames and is on its `to` on its own last frame (order 478). All of this counts in the film's frames, 60 a second. The trial tool draws every n-th of them, n being 60 over `--fps` rounded to a whole number. It does not check that `--fps` divides 60: with one that does not, the pictures are not that rate's moments, and the shot is drawn short of its end or past it. `tests/globes-film.test.ts` holds the tool's camera against the cut's on every frame of the three pieces below, of a shot whose takes meet in every way the form knows, and of a shot whose takes lie within that gap of the next in each of these ways. The globes' time runs through the whole shot. `music` and `ambience` are not the picture's and are passed over. `trial-450.json` and `trial-454.json` hold such shots.

A camera named from the config has no lens that a tool by itself can read, so a camera in these files gives `apertureMm` and `focusShiftMm` in full when `tools/globes.mjs` reads them. The film needs none of that: the page knows a frame's whole camera and draws each globe from it (the next part), so a plan names a camera as the form names any.

## A `globes` shot in the animatic and in the film (order 462)

`npm run animatic -- --plan <file>` and the film's own drawing (`Run.frame` in `tools/lib/frames.mjs`, which `npm run film`, the masters and the tools that look at single frames draw by) give a frame that lies in a `globes` shot as they give a frame of a hold: no plate is taken, no frame is left out, at every tier and format. A second run of the same tool on the same renderer, at the same tier and format, gives the same bytes. The trial tool draws the same shot another way: each globe on a timeline of its own, with its own count of samples and its own grain. So its pictures are not the film's byte for byte.

1. `tools/lib/globes-film.mjs` asks the page which shot the frame lies in (`window.showcase.dev.placed.shot`): its room, whether a take of it moves, its globes with their places and the frames their shakes begin and land on, and the frame's own camera.
2. It draws each globe by itself (`window.showcase.dev.placed.film`: the frame, the globe by its place in the shot's list, the tier). The page works the camera out as it does for a frame of one globe (`framePose` in `src/film/moves.ts`), lens and all, at every time of the shutter, and moves it against the globe's place.
3. It lays the pictures together as the trial tool does (`laid` in `tools/lib/globes.mjs`), each body over what is behind it by a picture of its parts.

A shot drawn for the film is drawn by the rules below and by nothing else. The animatic and the film tool have no switch for the room, the lamps, the joins, the softening or the wide light, and the page is told the room and the lamps by the tool that read the rules.

A globe has a time of its own in the shot. At the shot's first frame it rests in its season as a film begins. Where it is shaken it is lifted on the frame the cut names and lands on the frame it names, on the path the trial tool gives that change of season. The grain of a frame is the film's, by the frame's number, as for a frame of one globe.

A frame has one count of samples. The page gives it by the tier's rule from the largest travel among the frame's globes, each in its own time and from the frame's camera moved against its place (`window.showcase.dev.frameSamples`, which the masters ask beforehand, answers so for such a frame), and every globe of the frame is drawn with it: a globe at rest beside one that is shaken takes the shaken one's count. Each globe is drawn with even times by its own travel. So `final-N` draws for such a frame what `final` draws where N is the count the page gives that frame, as for a frame of one globe.

What the page counts in such a frame, the values that are no number, is the sum over its globes' own pictures (`Run.sanity`).

One call of the page still draws one globe: `renderFilmFrame` refuses a frame that lies in a `globes` shot and says which tool lays such a frame together. The film keeps none of a globe's pictures: each is drawn when its frame is asked. The pictures that `tools/globes.mjs` keeps are its own.

## The rules of a globes shot (orders 454 and 462)

A shot read from the form is drawn by these rules. They are the tool's own (`shotRules` in `tools/lib/globes-shot.mjs`): the shot says its room and its globes, and the rest follows from it.

- The shot names one room, `room`, a season's name: its wall, the tint of its table and the lights the glass mirrors, for all its globes. The light on a globe and round its foot stays its own season's. A shot without a room is refused.
- Where a take of the shot moves, every globe takes the room's lamps. Where every take is locked, each globe keeps the lamps of its own season.
- Where a globe of the shot is shaken, the joins are the wider ones, 0.6 of a ball's radius, and the room's wide light is made one. Where none is shaken, the joins are 0.25.
- A globe far out of focus is softened, where the copies the lens leaves of it stand more than 1.5 px apart.
- Two globes that move in one frame stand 240 mm apart, axis to axis, each on its own path. Nearer is refused, in words that name both globes and the distance. A globe moves from the first frame of its shake until it has settled: over its one bar, over the landing frame, and for less than a beat after it, in which it rocks on its foot. So two globes move in one frame where their beats differ by a bar or less, the shake of the one beginning on the landing of the other among them, as `cut/FORM.md` holds a plan to it since order 476.
- Every globe stays 80 mm before the plane of the lens, its ball, its base and their image in the table, at every frame and all through a shake: the camera's near plane at 20 mm and 60 mm of room. The cut and `tools/globes.mjs` refuse nearer by one rule and in the same words, which name the globe, the distance and the frame, before anything is drawn.
- Any two globes keep 10 mm of room between them, ball and base, at every frame, at rest and all through a shake, read from the travel the stage draws. The cut refuses nearer in words that name both globes, the room, the parts that are nearest and the frame. `tools/globes.mjs` is not held to this rule.
- A picture laid together that holds a value that is no number is not written: the tool stops and names the frame and the globe.

A shot has no field for the lamps, the joins, the softening or the wide light: one that carries `lamps`, `softness`, `soften` or `even` is refused. The switches of the command line (`--room`, `--lamps`, `--soft`, `--soften`, `--even`) stay for trials and go before the rules. `--room` changes a shot's room and does not stand in for a missing one, and no switch lets shaken globes stand nearer. A shot drawn for the film takes none of them.

`row-240-front.json` and `row-240-low.json` hold the row at that distance at the depth that leaves the most table round it: the least way from a globe's axis to an edge is largest near z 556 (234 mm), and the layouts stand at z 550 (231 mm to the left edge, 232 mm to the right, 240 mm to the front). `trial-454.json` holds the same row with all four shaken in one bar. `trial-450.json` keeps the row at 200 mm that the trial began with, all four shaken at once: it is refused now. `row-240-plan.json`, `arc-plan.json` and `two-two-plan.json` look straight down at the table, to see the scatter against the edges.

## What was found

It holds: at rest, from every camera tried, the pictures read as one photograph of one table in one room. Row, arc, a line into the depth, two in front and two behind, two and three closer; cameras in front, lower and from the side. The joins on the table, the wall behind and a nearer globe over a farther one were looked at enlarged.

It does not hold by itself, and what mends it:

- Each globe in its own season's room: the wall changes in a band between the parts. A picture names one room.
- A globe far out of focus: the page's lens stands at as many places as the frame has samples (2 at the draft tier, 8 at the review, 24 at the final and up to 128 there where the frame moves), and the globe shows them as copies of itself. `--soften 1` softens such a globe by half the gap between two copies, where the gap is more than 1.5 px. More places of the lens for such a globe would mend it at the root.
- A moving camera: the same lamps stand at the same places in every season, coloured by the season. With each globe's own lamps a lamp would change colour where it crosses from one part to the next, so a layout whose camera moves takes `lamps: "room"`, and a shot with a take that moves takes the room's lamps by its rules.
- A change of season: under the cover of its change a globe's glow lies on the whole of its own picture, and the parts stand as bands with straight edges. `--even yes` (the rule where a globe of the layout is shaken) makes the room's wide light one for all pictures, and wider joins (`--soft 0.6`) take the rest. This is the tool's work on the pictures, not the scene's. The root would be a page that lays the cover's light round the globe alone when it draws a placed globe.
- A season's scatter was not cut at the table's edge. Seen from above, fall's leaves lie up to 589 mm from their globe's axis, spring's petals 517 mm, winter's frost 170 mm and summer's sand 148 mm after a landing, and a globe placed nearer than that to an edge of the slab laid pieces past it, in the air: fall's leaves past the front edge in the row and the arc and past the right edge in the arc, spring's petals past the front edge in the two in front and two behind. Mended in order 454 at the page (point 5 above). What the mend leaves: the frost, the lumps, the heap, the pool, the far petals and the rim's light end at the edge's line without the softness the slab's own edge is painted with; summer's pool of light on the table (`src/seasons/summer/glass.ts`) is not cut and wants a globe at least its own reach inside; a piece that a gust carries is gone at the moment the place it is asked at crosses the line; a petal or a leaf that a landing pushes is drawn or left out by its resting place all through its slide; a falling grain whose line crosses the edge is asked at each end and is not drawn whole.
- Globes shaken at once at 200 mm between their axes nearly touch: each ball swings about 30 mm to each side and neighbours swing against one another. The rule is 240 mm between their axes, each on its own path.

What this way cannot give: a globe mirrored in another's glass or seen through it (a nearer globe hides a farther one wholly), a globe's light and shade on its neighbour, a mirror image in the table beyond its own figure, and one light on all the globes. The room gives all of them its wall, its table's tint and the lights the glass mirrors, and its lamps where a take moves. The light on each globe stays its own season's.

## The shot four and a smaller moment before it (order 469)

`four-v1.json` and `four-v2.json` hold the last shot of the film as one `globes` shot of 4 bars in winter's room: winter, spring, summer and fall from the left in a shallow arc open to the camera, each shaken into its next season, so the last picture reads spring, summer, fall, winter. In `four-v1.json` all four lift at beat 8 and land at beat 12. In `four-v2.json` they lift at beats 5, 6, 7 and 8 from the left and land at beats 9, 10, 11 and 12. The last 4 beats hold the four landed seasons in both. Three takes are joined without a cut: `four-gather` (6 beats) comes round from fall's side of the arc, low and near, `four-lock` (6 beats) pushes in too slowly to notice, `four-end` (4 beats) comes to rest a little nearer. The move goes on over both joins: `four-gather` is on the lock's camera on the first frame of `four-lock`, and `four-lock` is on `four-near` on the first frame of `four-end`. Into the first join the lens goes 0.0011 mm, where the camera all but stands, and into the second 0.76 mm, as in the frames on either side of it.

The staging: the axes stand at (-322, 478), (-188, 277), (42, 202) and (269, 286) on one circle, the outer two 150 mm nearer the front edge than the inner two. Neighbours stand 241.6, 241.9 and 242.0 mm apart; the least way from an axis to an edge of the table is 221 mm (winter, the left edge). The table's front edge is turned 18 degrees, so the cameras of the lock look along yaw 18 and see it square. The pitch is the lowest that leaves 40 mm of table below the frame's bottom row: 12 degrees at the lock, 10 degrees at rest. No frame of the shot shows the front edge.

`four-plan.json` looks straight down at the staging. `four-b-entry.json`, `four-b-lock.json` and `four-b-end.json` show the same staging through three higher cameras that a review proposed, fitted to it. They were not taken (ruling 473): they show the globes more from above and the table's far corner higher in the frame.

`three-seen.json` holds the smaller moment of several globes earlier in the film as ruling 473 chose it: the three seasons seen so far, winter, spring and summer from the left on a line into the depth, summer nearest and sharp, as one `globes` shot of 2 bars in summer's room on summer's music, for the place after summer's last take and before the shake into fall. Nobody is shaken in it, so the three stand nearer than 240 mm: 225 and 199 mm apart. Its one take, `three-past`, goes slowly round toward summer and a little nearer, linear from its first frame to its last, since the shot begins and ends on a cut: the camera neither starts nor stops in it, and its step shrinks only as it comes nearer, from 0.93 to 0.85 mm a frame. `three-first.json` and `three-last.json` are the stills of its first and its last camera. `pair-first.json` and `pair-last.json` (spring and summer) hold the other candidate, which left the film.

`four-v1.json`, `four-v2.json` and `three-seen.json` are each a piece of a plan as `cut/FORM.md` writes one: the cameras under `cameras`, and under `shots` the one shot with its `id`, `bars`, `room`, `music`, globes and takes, every take with its `shows`. Set into a plan, the cameras among the plan's cameras and the shot among its shots, a piece is taken as it is: `tests/globes-film.test.ts` sets each after a hold and finds no fault in the plan or in its cut. `tools/globes.mjs` reads the same files by `--shot`.

```
npm run build
node tools/globes.mjs --shot cut/globes/four-v1.json --room winter --lamps room --soft 0.6 --soften 1 --tier draft --format preview --fps 60 --frames 0-575
node tools/globes.mjs --shot cut/globes/four-v2.json --room winter --lamps room --soft 0.6 --soften 1 --tier draft --format preview --fps 60 --frames 0-575
```

Frames count from 0, and the shot has 576 of them at 60 a second. The shot is named `four-v1` in the one file and `four-v2` in the other, so the frames of the two lie in folders of their own under `out/work/globes/`.

One frame of a plan that holds such a shot, at the draft tier in the preview format:

```
npm run animatic -- --plan <the plan's file> --tier draft --format preview --first 612 --last 612 --join no --frames out/work/animatic/one
```

The number is the frame's in the whole film at 60 a second, from 0. Without `--step` the animatic draws every second frame and the last frame of every take, so the number is an even one or a take's last. With `--step 6` it is a sixth frame or a take's last. The picture is `frame-000612.png` in the folder named, beside `frames.json`, which says the shot and the seasons of its globes at that frame. Without `--frames` the folder is `out/work/animatic/<the plan's id>-preview-draft`.
