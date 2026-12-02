# The form of a cut: a camera, a take and a `globes` shot as data

Order 451. This file says what a shot list looks like as data, so that a plan can be written by hand and so that whatever reads the cut list knows its new fields.

A shot list is `film.shots` of config/showcase.json, or the `shots` of a plan in a file of its own. `src/film/shots.ts` reads the words and says what is wrong with them, `src/film/cut.ts` turns them into frames, `src/film/moves.ts` turns the cameras into the camera of every frame.

## A camera

A camera is nine numbers.

| field | unit | what it is |
| --- | --- | --- |
| `fovDeg` | degrees | the field of view, top to bottom |
| `distanceMm` | mm | from the aim point to the lens |
| `yawDeg` | degrees | where the camera stands round the aim point: 0 is the front, a larger number is further to the right as the hero camera sees it |
| `pitchDeg` | degrees | above 0 the camera stands higher than its aim point and looks down |
| `aimHeightMm` | mm | how high the aim point is above the table |
| `aimXMm` | mm | the aim point off the globe's axis, to the right as the hero camera sees it; left out it is 0 |
| `aimZMm` | mm | the aim point off the globe's axis, toward the hero camera; left out it is 0 |
| `apertureMm` | mm | the lens opening for the depth of field; 0 is sharp everywhere |
| `focusShiftMm` | mm | where the focus lies: behind the aim point above 0, in front of it under 0 |

The aim point is the point the camera turns round and looks at: (`aimXMm`, `aimHeightMm`, `aimZMm`). The lens stands at the aim point plus `distanceMm` times (sin yaw cos pitch, sin pitch, cos yaw cos pitch).

The focus lies in front of the lens: `distanceMm` plus `focusShiftMm` is above zero. A camera that gives both numbers and breaks that is refused by its name. Where a camera gives one of the two, the other is the named camera's, and between two cameras the distance and the shift each go their own way, so every frame of every take is held as well: the tool names the take and the first frame whose focus is at or behind the lens.

A camera is given in one of three ways.

1. A name: `"hero"`. It is a camera of `cameras` in the config (hero, macro, interior, base, surface, low), or of the plan's own `cameras`, or, in the film of the config, of `film.cameras`. The aperture and the focus shift are the ones that camera has.
2. A name and the fields that differ: `{ "camera": "macro", "distanceMm": 170, "aimXMm": -12, "aimZMm": 18 }`. Every field that is left out is the named camera's, the aperture and the focus shift too.
3. A rig in full, without a name: `fovDeg`, `distanceMm`, `yawDeg`, `pitchDeg`, `aimHeightMm`, `apertureMm` and `focusShiftMm` are all there; `aimXMm` and `aimZMm` may be left out.

The still tool draws the same numbers: `npm run still -- --season spring --camera macro --rig '{"fovDeg":16,"distanceMm":170,"yawDeg":-20,"pitchDeg":6,"aimHeightMm":60,"aimXMm":-12,"aimZMm":18}'`. Its `--rig` carries any of the nine fields, and every field it leaves out is that of the camera named by `--camera`, the aperture and the focus shift too: `--camera macro --rig '{"distanceMm":170}'` is macro from 170 mm, and `--rig '{}'` is the camera itself. So the rig of a scout's still and the camera of a take are the same numbers: `--camera macro --rig R` is the camera `{ "camera": "macro", ...R }`.

A field with a name that is not in the table is an error, so a slip of the hand is found. The still's `--rig` is held in the same way: a field that is not one of the nine, a value that is not a number, and a `--rig` that is not JSON are each refused in one line before a picture is begun, and a rig whose focus is at or behind the lens is refused when the picture is asked. The line that refuses a field names the nine, so a misspelt field is never taken for one that is left out.

## A take

A hold may carry `takes`, an ordered list. Each take is a run of frames with a camera of its own.

```json
{
  "id": "winter-door",
  "beats": 4,
  "shows": "the cottage's door, the camera moving round it",
  "from": { "camera": "macro", "yawDeg": -26, "aimXMm": -12, "aimZMm": 18 },
  "to": { "camera": "macro", "yawDeg": 2, "aimXMm": -12, "aimZMm": 18 },
  "ease": "linear"
}
```

| field | what it is |
| --- | --- |
| `id` | a name of its own: no other shot or take of the film has it |
| `beats` | its length: a whole number of beats, 1 or more. The takes of a hold add up to the hold's `bars` times `film.beatsPerBar` |
| `shows` | words: what the take shows |
| `from`, `to` | the camera at its first frame and the camera at its last frame. A moving take that goes on over a join, as below, is one step short of its `to` on its last frame: its way arrives there one frame later, on the next take's first frame, and that frame is drawn with the camera the next take gives |
| `via` | a middle camera, if the way is an arc and not a straight blend: the camera is there at half its way |
| `camera` | in the place of `from` and `to`: one camera, for a take that stands still |
| `ease` | `linear` (also when left out), `in`, `out`, `inOut` or `pull` |

How a take moves:

- The camera is exactly `from` on the take's first frame and exactly `to` on its last frame. There is one exception: a moving take that goes on over a join, as below. Its way is laid over one frame more, with the same easing over the longer way, so its own last frame is one step short of `to` and its way arrives at `to` one frame later, on the next take's first frame. That frame belongs to the next take and is drawn with the camera the next take gives, so this take is seen to arrive only as far as the plan gives the two cameras as one. A middle camera is reached at half of the longer way after the easing.
- Between them the distance goes by ratio and every other number evenly. `yawDeg` is a plain number: from 350 to 370 is 20 degrees on, from 350 to 10 is the long way back.
- `linear` moves at one speed from the first frame to the last, so the camera is moving on both sides of a cut. `in` starts from rest, `out` comes to rest, `inOut` does both. `pull` is the film's pull back: fast at first and easing to nothing.
- With `via` the way is the curve through the three cameras, the middle one at half the way after the easing. That is the middle of the take's frames with `linear` and with `inOut` only: with `out` the middle camera comes after about three tenths of the frames, with `in` after about seven tenths and with `pull` after less than a fifth. Where half the way falls between two frames, no frame is exactly on the middle camera, and the list names the frame nearest to it. For every number it is the one parabola through its three values, and for the distance through their ratios. A number goes one way only where its middle value lies between a quarter and three quarters of the way from the one end to the other. Where the middle value lies nearer to an end than that, the number passes beyond that end and turns back: a yaw of 0, 9 and 10 goes on to 10.56 at about four fifths of the way and comes back to 10, and a yaw of 0, 1 and 10 goes back to -0.56 first. The tool draws that as it is and says nothing of it. Where the camera is not to turn back, the middle camera is given nearer the half way, or the way is two takes.
- The takes of a hold start on beat lines. Where the camera of one take does not go on into the next, the picture jumps from one frame to the next: a hard cut on that beat line. There is no cut where a take begins on the camera the take before ends on: the two count as one camera where the place of the lens, the aim point and the field of view are within 0.001 (mm, degrees).
- A join is written plainly: the next take of the same shot begins on this take's `to`. Its `from`, or its one `camera`, is given as the same camera, best by one name from `cameras` on both sides. The move then goes on over the join and no frame has to stand: this take's way arrives at its `to` on the next take's first frame, and the next take moves on from there, or stands there if it gives one `camera`.
- What is read at a join is the place of the lens, the aim point and the field of view of the two cameras as the plan gives them, and nothing else. The aperture and the focus are not read: where they differ on the two sides, the take still goes on over the join and the list shows no cut, and what is sharp jumps on the next take's first frame. On that frame the camera is always the one the next take gives. The rule takes away the one frame that had to stand, not every camera that is drawn twice: a next take that is given a camera this take has already been on is drawn on it again.
- Which takes go on over a join is read from the plan alone. Where the next take begins exactly on this take's `to`, the take goes on over the join. Where it begins within 0.001 (mm, degrees) of `to` but not on it, the tool works out where this take would be one frame after its last frame if it ended on `to` there, and asks which of the two cameras the next take begins nearer to. Nearer to `to`, or as near to both: the take goes on over the join. Nearer to the camera one frame on: the take is written the older way, below, and is left as it was. Farther than 0.001 from `to` there is no join. The cut list says which takes these are: a take that goes on over a join carries `goesOnOverJoin`, and no other take does.
- The speeds of the two takes at a join are the writer's matter, and the tool does not smooth them. A take of n frames that goes on over a join moves its change in n steps. The last moving take of a run, which no take is joined to after it, moves its change in n - 1 steps. Two takes have one pace at a join where the change in one frame that the first arrives with is the change in one frame that the second leaves with. `linear` has its mean pace, the change divided by the steps, at both ends. `in` leaves from rest and arrives at twice its mean pace. `out` leaves at twice its mean pace and `pull` at 3.5 times, and both arrive at rest. `inOut` is at rest at both ends. So two `linear` takes of one length and one change that both go on over a join are at one pace. Where the second is the last of the run, it is faster by one part in n - 1, which is 0.7 percent at 144 frames: for one pace it is given n - 1 parts of the change where the first has n. A `linear` take into an `out` take is at one pace at the join where the `out` take's change for each step is half that of the `linear` take, and with any other change the speed jumps there. A take with `out`, `inOut` or `pull` comes to rest on the join: that says how it arrives, slower with every step down to nothing, and not that a frame stands. Its step onto the next take's first frame is its smallest, and it is still a step.
- A join is between two takes of one shot and nowhere else. The last take of a shot is on its `to` on its own last frame, whatever comes after it: a shake, another shot or the end of the film. So is a take that a cut follows. Two holds whose cameras match, the second beginning on the camera the first ends on, have no cut between them, yet nothing goes on over that line: the last frame of the first hold and the first frame of the second are one camera, the one frame that stands. A move that is planned to go on belongs in one shot, as takes of one hold.
- A take written the older way ends on its `to` on its own last frame, and the next take begins where it would be one frame later. It is still read so wherever the rule above can tell it from a plain join: there is no cut, the take keeps its `to` on its own last frame, and every frame of it is drawn as it was before the join was a rule. The rule cannot tell it from a plain join where the take would still be on its `to` one frame later, as after `out`, `inOut` or `pull`: the next take then begins exactly on `to`, and the take goes on over the join.
- No frame is drawn across a cut, and none across a join. Every sample of a frame's shutter is drawn with the camera of that frame's own take. Outside the frames its way is laid over, before its first frame and after the end of its way, the take's way is carried on at the speed it has at that end: a `linear` take goes on at its pace, and a take that is at rest there stands. A take that goes on over a join ends its way on the next take's first frame, so the shutter of its own last frame is still short of its `to`, and the shutter of the next frame is the next take's from its first sample. One thing is read from the take before: the pace of the globe on the picture a little before a sample, by which the samples of a frame are spaced and spread. On the first frame after a join the tool measures it with the take that arrived there, since that was the camera that moved. No sample is drawn with it.
- A take has no breath and no lowered aim added: its cameras are what the plan gives.

## A hold and a shake

```json
{ "id": "spring", "kind": "hold", "season": "spring", "bars": 5, "takes": [ ... ] }
{ "id": "shake-2", "kind": "shake", "from": "spring", "to": "summer", "bars": 1, "camera": "hero" }
```

- A hold is a whole number of bars, 1 or more. A hold without `takes` moves as the film always moved it, and with today's shots the film is frame for frame what it was.
- A shake is one bar and lands on a bar line. Its camera is locked: `camera` is one camera, given in any of the three ways; left out it is the hero camera.
- The take before a shake may end on the shake's camera, or on another one: then the picture cuts onto the shake's first frame.
- The frame of the landing is the first frame of the take after the shake, and it is drawn from the shake's camera. The take that begins there may move away from it, or stand and be cut away from on a later beat. It begins on the shake's camera in the aperture and the focus shift too, within the 0.001 (mm, degrees) that joins two takes. Where it does not, the cut is refused and the words say which numbers differ and by how much: `take landed begins on another camera than the one shake shake-1 is locked on (the aperture differs by 0.5 mm): the frame after a landing is drawn from the shake's camera, and a cut away comes on a later beat`. The five that are named: the place of the lens, the aim point, the field of view, the aperture, the focus shift. This holds for the take of a hold. Where a `globes` shot follows the shake, the frame of the landing is that shot's first frame and its camera is free, as said under the `globes` shot.
- The first shot is a hold. Frame 0 is the macro camera, already pulling back, and the edge of the glass is in the picture by `film.revealBySeconds`: a first take from `"macro"` with `"ease": "pull"` does it.
- A hold is in the season the film is in. Only a shake changes the season. The film may end on any shot and may hold any number of shakes.

## A `globes` shot

Several globes stand in one picture.

```json
{
  "id": "four",
  "kind": "globes",
  "bars": 4,
  "shows": "the four seasons side by side on the table",
  "room": "winter",
  "music": "spring",
  "ambience": "spring",
  "takes": [
    { "id": "four-wide", "beats": 8, "shows": "the row from the front, wide", "from": { "camera": "hero", "distanceMm": 2400, "aimHeightMm": 100, "aimXMm": 19, "aimZMm": 550, "apertureMm": 3 }, "to": { "camera": "hero", "distanceMm": 2280, "aimHeightMm": 100, "aimXMm": 19, "aimZMm": 550, "apertureMm": 3 }, "ease": "out" },
    { "id": "four-end", "beats": 4, "shows": "along the row from its end, the focus shallow", "camera": { "camera": "hero", "distanceMm": 900, "yawDeg": 80, "aimHeightMm": 60, "aimXMm": -341, "aimZMm": 550, "apertureMm": 6 } },
    { "id": "four-two", "beats": 4, "shows": "close on two of them", "camera": { "camera": "hero", "distanceMm": 800, "aimHeightMm": 60, "aimXMm": 259, "aimZMm": 550 } }
  ],
  "globes": [
    { "id": "one", "season": "winter", "xMm": -341, "zMm": 550 },
    { "id": "two", "season": "spring", "xMm": -101, "zMm": 550, "shake": { "beat": 4, "to": "summer" } },
    { "id": "three", "season": "summer", "xMm": 139, "zMm": 550, "shake": { "beat": 6 } },
    { "id": "four", "season": "fall", "xMm": 379, "zMm": 550 }
  ]
}
```

| field | what it is |
| --- | --- |
| `bars`, `shows` | as a hold and a take have them |
| `room` | a season's name: the one wall, table tint and mirrored lights that all globes of the shot stand in, whatever season each globe shows. Each globe is lit as its own season is, and keeps its own season's lamps unless a take of the shot moves. It has to be there, as `music` has: a `globes` shot without `room`, or with a name that is not one of the seasons, is an error that names the shot |
| `music` | the season whose track plays under the shot. It has to be there: a `globes` shot without `music` is an error |
| `ambience` | a season's name: the bed of that season lies under the shot. Left out, the cut list holds no ambience for the shot |
| `takes` | as a hold has them: cameras of their own in whole beats that add up to the shot's `bars` times `film.beatsPerBar`, a hard cut where two do not join |
| `camera`, or `from`, `to`, `via`, `ease` | on the shot itself, for a shot of one take: the one camera of the shot, as a take has it. A shot gives `takes` or a camera of its own, not both |
| `globes` | two or more globes |
| a globe's `id` | a name of its own inside the shot |
| a globe's `season` | the season it shows on the shot's first frame |
| a globe's `xMm`, `zMm` | where its axis stands on the table, counted as `aimXMm` and `aimZMm` are. Two globes stand at least one globe's width apart, two that move in the same frame at least 240 mm, and any two keep 10 mm of room at every frame, as said below |
| a globe's `shake` | left out, the globe is at rest. `{ "beat": 4 }` shakes it for one bar from beat 4 of the shot, counted from 0 at the shot's first frame and on across its takes; `to` is the season it lands in, and left out it is the next one in the order of the seasons. The shake's bar lies inside the shot. It may end with the shot: its landing is then the frame after the shot's last one, which the shot does not draw. The beat is a whole number as it is written, 0 or more: one that is not, such as 4.0000000005, is an error that names the shot, the globe and the number |

- Shaken globes stand apart. Two globes of one shot that move in the same frame stand at least 240 mm apart from axis to axis, measured in `xMm` and `zMm` together. Nearer is an error that names both globes and the distance. A globe moves from the first frame of its shake until it has settled: over the frames of its one bar, over the landing frame, and over the frames after it in which it still rocks on its foot, which are fewer than those of one beat. On the landing frame the globe stands as it stood before only at the instant the frame opens; while the shutter is open it rocks already. So two shaken globes move in the same frame where their beats differ by one bar or less: a shake that begins on the frame another lands on shares frames with it, and one that begins a beat later shares none. A globe that is not shaken, and two that never move in the same frame, are held only to one globe's width.
- The example stands at that limit: `two` and `three` are shaken from beat 4 and from beat 6, both move from beat 6 until `two` has settled, and stand 240 mm apart. Its row is the one that has room on the table: four globes at 240 mm stand on it whole only near `zMm` 550 with the middle of the row at `xMm` 19, where every axis is 231 mm or more from an edge of the table. At `zMm` 0 the outer axes of such a row would be within 10 mm of an edge. No check looks at the table's edge: where the globes stand on it is the plan's to choose.
- Every globe stays before the lens. At every frame of the shot, and all through a shake, a globe's ball, its base and their image in the table stand 80 mm or more before the plane of the lens, measured along the camera's axis: the camera's near plane at 20 mm and 60 mm of room. Nearer is an error that names the globe, the distance and the frame. The room is there because a globe is laid into the picture by a disc round the middle of its ball, and near the lens the ball's outline is wider than that disc: at the limit a tenth wider on the camera's axis.
- No two globes come near one another. At every frame of the shot, at rest and all through a shake, any two globes keep 10 mm of room between them, ball and base, where the stage has them on the shake's way. Nearer is an error of the cut that names both globes, the room, the parts that are nearest and the frame. So two globes at rest stand 130 mm or more apart from axis to axis. One that is shaken needs more: in a row along `xMm`, a globe shaken from spring beside one at rest is taken at 162 mm and refused at 160 mm. The 10 mm are there because each globe is drawn by itself and laid over the others by its depth, and because the engine gives what hangs from a base's rim 4 mm past the base's own width.
- The lamps, the wide light and the softening of far globes get no field: the tool that draws the globes decides them by rules of its own.
- A camera's aim is counted from the middle of the table, where the one globe of the other shots stands.
- The globes' time runs through the whole shot: a cut between two of its takes changes the camera and nothing else, so a row of shakes can run under one wide take or across several.
- The picture always cuts onto a `globes` shot and out of it: between the one globe and several there is no join, whatever the cameras are.
- A `globes` shot does not change the season of the one globe. A hold after it is in the season the film was in before it, and a shake after it starts from that season.
- A shake may stand before a `globes` shot and after one. The landing of a shake before it is the first frame of the `globes` shot, and that frame's camera is free.

A shot list with a `globes` shot is valid and is cut into frames. One call of the page draws one globe: the animatic draws each globe of such a frame by itself and lays them together into the one picture, and the film's own drawing (`Run.frame`) does the same. The film tool takes no plan: it draws the film of `config/showcase.json`, which holds no `globes` shot today. No judged frame lies inside a `globes` shot. The record of a chunk of the film that holds such a frame names `compositor` too, and a chunk whose record names another is rendered again. So is a chunk that holds such a frame and whose record names none, where the chunks are drawn (`Run.renderChunks`): the page says which frames those are, so a join that draws nothing takes such a chunk as it lies.

## The music and the ambience at a `globes` shot

Every section of the cut list carries `music`, the season whose track plays under it. A section runs from a hold or a `globes` shot to the end of the shakes after it. For a season's section `music` is its own season; for the section of a `globes` shot it is the shot's `music`, and its `season` is the word `globes`.

The ambience is a list of beds, each with `from`, `to`, `fadeIn` and `fadeOut` in seconds.

- Over a shake the beds of its two seasons blend, as before: the one before fades out over the shake's bar and ends on the landing, the one after begins on the shake's first frame and fades in over the bar.
- A `globes` shot is cut onto, so its ambience is cut too, with a fade of one beat on each side so that nothing clicks. The bed before the shot fades out over the last beat before the shot and ends on the shot's first frame. The shot's own bed begins on the shot's first frame and fades in over its first beat. Where a shake stands before the shot, the bed of the season shaken into is not begun, unless it is the shot's own.
- The shot's bed ends in the same way where a hold or another `globes` shot follows: it fades out over the shot's last beat and ends on that shot's first frame, and that shot's bed, where it has one, begins there and fades in over one beat. Where a shake follows, the bed ends on the shake's landing, as the first line says, or runs on where it is the bed of the season shaken into. Where the film ends with the shot, the bed runs to the film's end and its `fadeOut` is 0.
- A shot without `ambience` has no bed: between the end of the bed before it and the beginning of the next one the list holds nothing.
- Where two shots that follow each other have the same ambience, the bed runs on through the cut without a fade.
- A shake after a `globes` shot blends as every shake does: the shot's bed fades out over the shake's bar, the bed of the season it lands in fades in. Where the shot's bed is that season's already, it runs on.
- A shake before a `globes` shot fades the bed before it out over its bar. The bed of the season it lands in is laid only where the `globes` shot goes on in it: a bed that would live in the shake's bar alone is left out.

## A plan

A plan is a shot list in a file of its own, for a trial or for a film before it is the config's.

```json
{
  "id": "trial-451",
  "about": "words for whoever reads the file",
  "cameras": {
    "door-left": { "camera": "macro", "yawDeg": -26, "aimXMm": -12, "aimZMm": 18 }
  },
  "shots": [ ... ]
}
```

- `id`: small letters, digits and hyphens.
- `cameras`: cameras by a name of the plan's own, each given in one of the three ways. A name of the config's cameras is not used again, and a camera names only cameras above it.
- `shots`: the list, as `film.shots` has it.

## The film's own cameras: `film.cameras`

Order 459. `film` in config/showcase.json takes a key `cameras` beside `shots`. It holds what a plan's `cameras` holds, as it is: each camera in one of the three ways, a name by itself, a name with the fields that differ, or a rig in full. A take of the film names them as a take of a plan does.

```json
"film": {
  "fps": 60,
  "cameras": {
    "door": { "camera": "macro", "distanceMm": 120, "pitchDeg": 8, "aimHeightMm": 64, "aimXMm": -7.5, "aimZMm": -2 },
    "over": { "camera": "interior", "distanceMm": 300, "pitchDeg": 34, "aimHeightMm": 58 }
  },
  "shots": [
    { "id": "winter", "kind": "hold", "season": "winter", "bars": 3, "takes": [
      { "id": "winter-pull", "beats": 8, "shows": "the pull back", "from": "macro", "to": "hero", "ease": "pull" },
      { "id": "winter-door", "beats": 4, "shows": "the door", "from": "door", "to": { "camera": "door", "yawDeg": 6 } }
    ] }
  ]
}
```

So a plan becomes the film by copying its `shots` to `film.shots` and its `cameras` to `film.cameras`, as they are. Nothing is written into the takes. The cut list of the film is then the plan's, byte for byte, without the one line `plan` that names a plan (tests/film-cameras.test.ts makes such a config and compares the two).

- The key may be left out. The config of today has none, and its cut is what it was.
- A name of the config's `cameras` is not given again. It is refused in these words: `film.cameras.hero has the name of a camera of the config's cameras, and that name is not given again`. The six keep their own table of aperture and focus shift (`lensById` in src/scene/cameras.ts); a film camera carries its own two numbers, or those of the camera it names.
- A film camera names only the config's cameras and the film cameras above it.
- A camera that no take stands on is allowed, in the film as in a plan, so that a plan is always copied as it is. It is not passed over in silence: the cut's `notes` name it, `the table of cameras holds spare, which no take stands on`. A camera is stood on when a take or a shake names it, or names a camera that is made from it.
- A plan does not see `film.cameras`. A plan brings its own table and stands in the place of the film's shots and cameras together.
- The stills, the keys and the card loop name one of the config's `cameras`, as before.

## The cut list, version 2

`cut/CUTLIST.json` holds what version 1 held, with these differences.

- `version` is 2.
- `takes` is new: every take of the film in order. A hold without takes and a shake are one take each, and so is a `globes` shot without takes. Each entry has `id`, `shot`, `kind` (`move` for a hold without takes, `take`, `shake`, `globes`), `first`, `last`, `frames`, `bar`, `beat` (the bar and the beat in it that it starts on, counted from 0), `beats`, `startSeconds`, `seconds`, `cut` (true where the camera jumps onto its first frame), `goesOnOverJoin` (the mark of a take that goes on over the join after it, as said below: there only on such a take), `shows`, `ease`, `cameras` (`from`, `via`, `to` in full, for a take that was given cameras) and `keys` (its camera keys: `frame`, `shot`, `take`, `what`, `camera`, `focusMm`, `apertureMm`).
- `cuts` is new: one entry for each hard cut, with `frame` (the first frame after the cut), `at` in seconds, `bar`, `beat`, `from` and `to` (the takes on its two sides).
- `goesOnOverJoin` marks a take that goes on over the join after it, as the part on a take describes it: its way is laid over one frame more than the take has, so on its own last frame it is one step short of its `to`, and it arrives there on the next take's first frame. The field is written only on such a take, with the value true, and is left out on every other take, so a list without such a take is what it was to the byte. It is read together with `cut` of the take after it. Where that take has no `cut` and this take has the mark, the move goes on over the line and no frame stands. Where that take has no `cut` and this take has no mark, nothing goes on over the line: this take is on its `to` on its own last frame, as a take written the older way is, and as the last take of a shot is before a shot whose camera matches. `cut/CUES.md` shows the mark in its table of takes, in the column `Goes on over the join`, and names under the table each such take with the take it goes on into. The sheets of takes of an animatic say it in the take's line and under its last frame. The column, the sentence and those words are written only where a take has the mark.
- `globes` is new: for each `globes` shot its `shot`, `first`, `last`, `room`, `music`, `ambience` (a season, or null), `takes` (the ids of its takes) and its globes with `id`, `season`, `xMm`, `zMm` and `shake` (null, or `to`, `first`, `liftEnd`, `strokesEnd`, `landing`, `swap` in frames of the film).
- `sections`: every section carries `music`. A section of a `globes` shot has the season `globes` and carries `shot` and `room`.
- The room of a `globes` shot is named in three places with the same word: `shots[n].room`, where the shot stands with every field it was given, `sections[n].room` of its section, and `globes[n].room`. No other shot and no section of a season carries `room`, so the cut list of a film without a `globes` shot does not hold the word.
- `plan` is there only in the cut list of a plan: its id.
- `cameraKeys` stays: the keys of all takes in one list.
- `cues` no longer holds the `music-box` cue on the last bar line. The one at frame 0 stays. A cue of a globe's own shake carries `globe`, the globe's id.
- A film may end on a shake. Its landing is the frame after the last one, so the two cues of that landing are not in `cues`, and `notes` says so.

With the shots of today, which give no takes, the differences are these and no others: `version`, the new `takes`, `cuts` (an empty list) and `globes` (an empty list), `music` in each section, and the `music-box` cue at the end gone.

`npm run cut` writes the cut list of the config's shots to `cut/`. `npm run cut -- --plan cut/TRIAL-451.json` writes the cut list of a plan to `cut/<the plan's id>/` and changes nothing in `cut/` itself. A plan file that is not there, one that is not JSON and a plan that is refused each end the tool with exit code 1 and write nothing, before a browser is opened: in one line where there is one reason, and in a line for each reason under the first where there are several.

The tool takes three switches and no word that stands by itself: `--plan <file>`, `--out <dir>`, which names another folder for what it writes, and `--local`, which draws with the installed browser and its graphics card. Anything else on its line, a switch it does not know, `--help` among them, a switch written with `=`, or a word by itself, ends the tool with exit code 1 and one line that names what is not known and the three switches, before a plan is read, a browser is opened or a file is written. Such a thing is never taken for nothing: the tool would then run as if nothing were asked and write the film's cut over the files in `cut/`.

## An animatic of a plan

`npm run animatic -- --plan cut/TRIAL-451.json` draws the plan's frames with the page, from the cameras of its takes, at the `draft` tier in the `preview` format, and joins them into `out/animatic-<the plan's id>.mp4` at `film.previewFps`. Without `--plan` the tool makes the rough cut from the approved stills, as before.

With `--plan` the tool takes the switches that this part names: `--tier`, `--format`, `--step`, `--coarse`, `--first`, `--last`, `--frames`, `--gather`, `--join`, `--partial`, `--strip`, `--sound`, `--plates`, `--out` and `--engine`. Without it the tool takes `--frames-only` and `--sheet` of the rough cut. A switch that is not among them, `--help` in both cases, and a word that stands by itself anywhere but after `--gather`, where it is a folder, ends the tool with exit code 1 and one line that names what is not known and the switches it takes, before anything is written or drawn. A `--plan` without a file is refused as well, and is never the rough cut.

- `--step 6` draws every 6th frame of the film from frame 0 on. Left out, the step is 2, `film.fps` over `film.previewFps`: every frame of the film at `film.previewFps`. A step is a whole number of frames, one or more, and the tool refuses any other in one line before it draws, gathers or joins. A film is joined at a step that is a whole multiple of that 2: a line that joins is refused with any other step, `--step 1` and `--step 3` among them, before it draws. A line that does not join takes them: with `--join no` the tool draws at any whole step, and `--step 1` draws every frame of the film. The step has to draw the first frame of every take, and the tool refuses a step that does not. The frames are drawn in passes, so that a run that is stopped leaves a whole film at a lower rate: first the frames of the coarse grid, then the last frame of every take that the step does not draw, then the other frames of the step outside the shakes, and last the other frames of the step in the shakes. The last frame of a take that lies on the step's grid is drawn with the step's frames and not again.
- `--coarse 12` names the coarse grid: every 12th frame. Left out it is six times the step. It counts only where it is a whole multiple of the step and greater than it. Where it is not, the tool says so in one line, draws no coarse pass, and draws the frames of the step in their order.
- The frames between are drawn into the folder that holds the others. `--step 1 --join no` into a folder that a run with `--step 2` drew, with the same `--first` and `--last`, draws the frames that are not there and no other. A picture that the record names and that lies there with the bytes the record names is not drawn again and not written again, and its line in the record stays as it is. At a step of 1 there is no pass of take ends, since the step draws them: the passes are the coarse grid, then the other frames outside the shakes, then the other frames in the shakes. In a folder that holds the even frames a coarse pass on an even grid, `--coarse 72` or the 6 that a step of 1 has without it, finds its frames there and draws none, so `--coarse` changes nothing there and may stay on the line. A folder with every frame is joined as before, without `--step` or with a whole multiple of 2: the join lays the frames of `film.previewFps` and no frame between them, so the film is the film of the folder with the even frames alone, and the tests hold it equal to the byte. Its record counts the frames between under `drawnFrames` and under `drawn` of each take, and the sheet may show one of them as the middle picture of a take, since that is the drawn picture nearest the take's middle.
- A run that is stopped leaves what it drew, and the next run goes on from there. It goes on from the folder's `frames.json`: a picture that the record does not name is drawn again, and a record that cannot be read stops the run with the reader's words. The record is written beside itself and renamed after every frame, so a run that is stopped in the middle of a write leaves the record that was there. Before the next run skips a picture, it holds the picture's bytes against the sha256 that the record names: a picture with other bytes, and one that the record names and that is gone, is taken out of the record, said, and drawn again where it is asked.
- A frame of a `globes` shot is laid together by three files of the tools that the engine hash does not hold: `tools/lib/globes.mjs`, `tools/lib/globes-film.mjs` and `tools/lib/globes-shot.mjs`. Its entry in `frames.json` names their fingerprint as `compositor`. The entry of a one-globe frame names none. The next run holds that fingerprint against the checkout's own: a frame with another, or with none, is taken out of the record, said, and drawn again where it is asked.
- `--first 1440 --last 2880` draws only the frames from the one to the other, both counted in. `--frames <dir>` names the folder they are drawn into; without it that is `out/work/animatic/<id>-<format>-<tier>`. `--tier` and `--format` name another tier and another format.
- `--join` joins what is drawn and draws nothing. `--join no` draws and does not join. The join by itself holds the folder as the gather holds one: the plan, the engine, the tier and the format of its record against what is asked, which is the plan that `--plan` names, the engine of the checkout that joins or the one `--engine` names, and the tier and the format of the line. A folder of another one, and a folder without `frames.json`, is not joined, and the tool says which of them differs. The join works the cut out of the plan it is given and holds the cut list of the folder's record against it: a folder whose record carries another cut is not joined, and the tool names the first place that differs.
- The join holds every picture's bytes against the sha256 that the folder's record names, as the gather does. A picture with other bytes is not joined and is said. Where it is a picture that the film is made of, it counts as a missing one. Where it is not, the film is written without it and the tool counts it as a fault. `missing.json` and the film's record name such pictures under `otherBytes`.
- The join holds the `compositor` of a frame of a `globes` shot against the checkout's own. A frame with another, or with none, is not joined and is said. It counts as a missing one, and its take is not shown from plates. `missing.json` and the film's record name such frames under `otherCompositor`.
- A whole film has every picture that was asked for. The join works out the pictures that the film it is asked for is made of: the frames from 0 on in steps of `--step`, which is every frame of the joined film where no step is named, the first and the last frame of every take, and a plate for the first frame of every take that is shown from plates. Where one of them is not in the folder the join says how many, names the first 20 take by take, names all of them in `missing.json` in the folder, beside `frames.json`, writes no film and ends with exit code 1. So a folder drawn with `--step 6` is joined with `--step 6`. A join that finds every picture takes an older `missing.json` away.
- A part of a film is asked for in words: `--partial` lets the join write a film from what is there. The join then prints how many pictures are missing and names the first 20, names all of them in `missing.json`, and writes into the film's record `partial` and, under `missing`, their count, the missing frames, the missing plates and `joinedFrames`, the count of the frames of the joined film that stand in for a missing one. Such a frame is shown by an earlier picture of its take, by a later one where the take has no earlier one, or by a card with the take's name where the take has none. With the strip on, its strip stands on an amber ground and says that it stands in: `12 stands in for 24`, or `card stands in for 216`. The last frame of a take is shown by the sheet and by no frame of the joined film, so where it is missing the sheet says so and no strip does. Without `--partial` nothing partial is written. A film that is short of pictures has a name of its own where no file is named: `out/animatic-<id>-partial.mp4`, and `out/animatic-<id>-nostrip-partial.mp4` without the strip, with its record and its sheets beside it under that name. It is never written where a whole film lies, and its name says what it is. The name goes by what is missing, not by the switch: a join with `--partial` that misses nothing writes the whole film under the whole film's name.
- A frame of the joined film is the frame of the film at the same time. Where that frame is not drawn it is shown by the latest drawn frame of its own take at or before it, never by a frame of another take: a cut stays on its beat line whatever the step is. A whole film has the first frame of every take, so it needs no other rule. In a film asked with `--partial` the first frames of a take may be missing: they are shown by the earliest later picture of the take, and by a card with the take's name where the take has no picture.
- The step draws the first frame of every take, but a range given with `--first` and `--last` may leave one out, and so may a folder that was not sent: the whole film is then refused for the missing picture. The ranges that are given to several machines have to cover the film without a gap, the last frame of every take among its frames. That frame is drawn in a pass of its own and is odd wherever the take has an even count of frames, as frame 431 of a take on frames 288 to 431, so it lies on no step. Ranges that are cut on the step's frames, `--last 430` on one machine and `--first 432` on the next, leave it to neither, and the whole film is refused for it. Cut the ranges where a take ends: `--last 431` and `--first 432`. The join holds every cut against the joined film as well: a cut whose frame is not a frame of the joined film, or does not lie on the bar and the beat that the cut list names, is counted as a fault, `the cut at frame 216 is not on a beat line of the joined film`.
- Every frame carries a strip with the plan, its take, the bar and the beat counted from 0 as the cut list counts them, its frame of the film and its time. `--strip no` joins the film without the strip, for a film that is shown to the owner, into `out/animatic-<id>-nostrip.mp4`. With the strip is the default. `--out <file>` names another file, and the tool writes there whatever the film is, whole or a part: the name is then the writer's. A name that ends in `.json`, in small letters or in capitals, is refused in one line before anything is drawn or joined: that is the name of a record.
- `--sound <wav>` lays the wav under the joined film as it is. The tool makes no mix: the wav comes from the sound's builder. The film's length rules: a longer wav is cut at the film's end, a shorter one is followed by silence to the film's end. The tool says both lengths, and the record holds them under `sound` with the wav's sha256. The picture's packets are copied as they are: the picture stream of the film with the sound is, packet for packet, the one of the film without it. The file as a whole is another one.
- A take of a `globes` shot is shown from its drawn frames where the folder holds one, and is then held as any take is. Where the folder holds no drawn frame of it, as in a folder that was drawn before the tool drew such a shot, the take is shown from plates. `--plates <dir>` gives the join their pictures: files named by the film's frame number, `frame-000960.png` or `960.png`, png or jpg, the same size as the format. The first frame of such a take has to have a plate. A later frame without one is shown by the latest plate of its take at or before it. The record names under `plates` each plate that is shown, with its sha256 and the frames of the film it stands for, and under `notShown` the plates that no frame of the joined film is shown by: those are not hashed. A plate off the frames of the joined film is shown from the next of them on, unless a later plate is at or before that one. For a take the record's `plates` and `shown` are the count of its plates that are shown, not of the ones that were given. Where the first frame of such a take has no plate the join stops, names the frame and writes no film. A plate whose number is not a frame of a `globes` shot, and a plate of a take that is shown from its drawn frames, is not shown, and the tool counts it as a fault.
- Beside the film the tool writes its record, the film's name with `.json` in place of its ending, whatever the ending's letters are, and after a name that has no ending (`out/animatic-<id>.json`, `film.json` for `film.mp4`, for `FILM.MP4` `FILM.json` and for `film` `film.json`). A record that lay there is taken away just before the new film is put in its place and the new record is written when the film has been read back, so a join that is stopped in between leaves a film without a record, never a film beside the record of another. The record holds how far the picture changes at every cut as it is read back from the film. With it the tool writes sheets of the takes, named after the film too (`out/animatic-<id>-takes-1.jpg`): for each take the first of its pictures that are there, the one nearest its middle and the last, with the frame named under each. In a whole film the first and the last are the first and the last frame of a take that is drawn. Of a take that is shown from plates they are its first and its last plate.
- `planSha256` in that record and in `frames.json` of the drawn frames is the sha256 of the plan as data, the file read and written again without its spaces and line breaks. It is not the sha256 of the file: a plan that is only laid out anew keeps its frames.

### A plan drawn on several machines

Each machine draws a range of the plan's frames into a folder and sends two things of that folder, and nothing else: its `frame-*.png` files and its `frames.json`. No film, no sheet and no log is needed. `frames.json` is the folder's record: the plan's id and `planSha256`, the engine hash, the tier, the format, the renderer and the browser that drew it, the assets it drew from, the cut list, and the sha256 of every frame. `assets` is a hash of what the page says it read: its asset set and the season hashes of its `assets/index.json`. `browser` is the whole string of the drawing browser, its name and the version it reports, as `Google Chrome for Testing 147.0.7727.15`, and it is held letter for letter: machines of one renderer whose browsers report two versions are not gathered into one film. So all machines draw with a browser of one version, the one that `tools/browser.json` pins, and a machine whose `SHOWCASE_CHROME` names a browser of another version draws a folder that the gather of the others refuses.

`npm run animatic -- --plan <file> --gather <dir> <dir> ... --frames <dir>` gathers the folders of the machines into the one that `--frames` names. `--join` takes that folder, and it can be drawn into further.

- A folder of another engine, plan, tier or format is refused whole: the tool names it and says which of the four differs, and none of its frames is taken. A folder without `frames.json` is refused too. The other folders are gathered.
- The renderer, the browser and the assets are held equal among the folders. The first folder that is taken says what is asked, and a folder whose record names another renderer, browser or set of assets is refused whole, by name, with the one that differs. A record that names none of them, as the tool wrote it before, is taken, and the tool says in one line that they are not held for it. A folder is not drawn into further where one of them, or the engine, the plan, the tier or the format, is another than the drawing machine's, or where its record names none of them. Nor is it drawn into where its record's cut list is not the cut of the plan as the drawing page gives it: the run that would go on names the first place that differs before it draws a frame or changes the record, since the gather would refuse the folder once it is drawn.
- The cut list is the plan's own. The gather works the cut out of the plan that `--plan` names, with the film's own code and without a page, and holds the cut list of every folder's record against it. A folder whose record carries another cut is refused by name with the first place that differs, also where it is the folder given first, the only one, or the folder gathered into. No record's cut list is taken on trust, and the record of the gathered folder carries the plan's. Two numbers that are both not whole and lie less than a millionth apart count as one number: two machines may write the last digit of such a number differently. A whole number, a frame, a count or a rate, is held as it is, in the record and in the plan's cut: a number beside it, however near, is another number.
- The engine that is asked is the one of the checkout that gathers. `--engine <hash>` asks for another.
- Every frame's bytes are held against the sha256 its record names. A frame with other bytes, and one that the record names and that was not sent, is left out and said. The frames that the gathered folder holds already are held in the same way, each time it is gathered into.
- A frame of a `globes` shot whose entry names another `compositor` than the checkout's, or none, is left out and said, and is a fault of the gather. `frames.json` names such frames under `gathered.from`, as `otherCompositor` of their folder.
- A frame that two folders hold with the same bytes is counted. A frame that two folders hold with other bytes is kept from the folder given first: the tool says the frame, both folders and both hashes, for the first 20 on the screen, with the hashes cut to their first 16 digits, and for all of them with the whole hashes in `twice.json` in the gathered folder, beside `frames.json`, and in `frames.json` under `gathered.twice`. Such a frame is a fault of the gather that finds it. Two machines whose ranges share one frame show in this way whether they draw the same bytes.
- The gather does not ask that the film is whole. A take whose first frame no folder holds is no fault of the gather and does not set its exit code. With `--step` the gather says how many of the drawn pictures of a film at that step are not there yet, and with `--step 1` that is every frame of the film. The join names them, and writes no whole film without them.
- Without `--frames` the folders are gathered into `out/work/animatic/<id>-<format>-<tier>`. A folder that holds frames already keeps them and counts as the first folder, so a machine gathers the others into what it drew itself, and gathering again adds to what is there.
- The tool ends with exit code 1 where a folder was refused, a frame was left out, or two folders hold a frame with other bytes. What it took is whole all the same.
- With `--join` on the same line the film is joined as soon as the folders are gathered. A gather that ended with a fault, a folder refused, a frame left out or a frame there twice with other bytes, does not go on to join on the same line: it says so and ends with exit code 1. With `--partial` on the same line it goes on.

Three machines and a plan of 4320 frames. Frames 1440 and 2880 are drawn twice, once by each neighbour:

```
npm run animatic -- --plan cut/PLAN.json --first 0 --last 1440 --frames out/work/part-1 --join no
npm run animatic -- --plan cut/PLAN.json --first 1440 --last 2880 --frames out/work/part-2 --join no
npm run animatic -- --plan cut/PLAN.json --first 2880 --last 4319 --frames out/work/part-3 --join no
```

Each machine runs its own line and sends its `frame-*.png` and its `frames.json`. On the machine that joins they lie in `in/1`, `in/2` and `in/3`, and the wav of the sound's builder is `in/film.wav`:

```
npm run animatic -- --plan cut/PLAN.json --gather in/1 in/2 in/3 --frames out/work/all
npm run animatic -- --plan cut/PLAN.json --join --frames out/work/all
npm run animatic -- --plan cut/PLAN.json --join --frames out/work/all --sound in/film.wav --strip no --out out/film-for-the-owner.mp4
```

The second line joins the film with the strip and without sound, to read the cut by. The third joins the same frames without the strip and with the sound, to show. Where the folders hold no drawn frame of a `globes` shot, both of these lines take its plates with `--plates in/plates`.

## The final film of a plan

`node tools/final.mjs` makes the final film from the frames that the machines drew, and draws nothing of the cut. It does one of three things on a line: `--piece` encodes stretches of a folder of drawn frames into pieces, `--join` joins the pieces of a whole film and lays the sound under it, and `--proof` proves a joined film. It takes `--plan`, `--tier` (left out: `final`), `--format` (left out: `hd`), `--fps`, `--frames`, `--first`, `--last`, `--pieces`, `--sound`, `--silent`, `--out`, `--film`, `--engine` and `--floor`. Any other switch, `--help` among them, ends it with exit code 1 and one line, before anything is written.

### A piece

`node tools/final.mjs --piece --plan <file> --fps 60 --frames <folder> --first 0 --last 1151` reads the folder's `frame-*.png` and its `frames.json` and writes pieces into `out/work/final/<id>-<format>-<tier>-<fps>`, or into the folder that `--out` names.

- A piece is the format's own size with the format's final video settings, the ones of `export` that the chunks of the film tool have: h264 in two passes at `export.bitrateMbps`, a key frame every two seconds, every group of pictures closed. There is no strip of words, no plate and no picture that stands in for a frame.
- `--fps 60` lays every frame of the stretch, `--fps 30` the even frames. The rate has to divide `film.fps`, and the step that it gives has to lay the first frame of every take.
- The folder is held as the gather holds one. A folder whose record names another plan, engine, tier, format or count of frames, or carries another cut list than the plan's own, gives no piece, and the tool says which of them differs. `--engine <hash>` asks for another engine than the checkout's.
- A piece is refused by name where a frame of its stretch is not in the folder, is not the bytes that the record names, or is a frame of a `globes` shot that another compositor laid together. Nothing is encoded for it, the other pieces of the line are made, and the tool ends with exit code 1.
- A piece that lies there already, of the same frames and settings and with the bytes its record names, is not encoded again.
- Beside `piece-000216-000431.mp4` lie its record, `piece-000216-000431.mp4.json`, and its first and its last source picture, `piece-000216-000431.first.png` and `piece-000216-000431.last.png`: the pictures that the proof holds the film against on the machine that joins.
- The record names the plan with `planSha256`, the cut list with `cutSha256`, the engine, the tier, the format, the rate, the first and the last frame, the step, the count of pictures, `framesSha256`, the encode's settings and the encoder's arguments, the versions of ffmpeg, x264 and node, the key frames, the piece's bytes and its sha256. `cutSha256` is the hash of the cut list with every number that is not whole written to its sixth place. `framesSha256` is one hash over the lines `<frame> <sha256 of its picture>` of the stretch, joined by line feeds; `firstSha256` and `lastSha256` name the two pictures that lie beside it.
- When a piece is encoded the tool decodes it by itself and measures the luma of every picture against its source picture. The record holds the least, the mean, the first and the last value under `psnr`, and `decodedSha256`, one hash over the hashes of its decoded pictures. A piece with a picture under the floor is written, is said, names its frames under `psnr.under`, and sets exit code 1.

### Borders

- A border lies on the first frame of every take, so a cut is always the first picture of a piece.
- A border lies on the frame that `--first` names. A machine that drew a range of the film names its range, and its pieces begin there.
- A piece holds 12 seconds of film at the most: 720 pictures at 60 a second and 360 at 30. A longer take is cut into pieces of that length from its first frame on. At `export.bitrateMbps` that is 30 MB a piece.
- Every piece begins with a key frame and is closed in itself, so pieces are joined without the picture being encoded again.
- A frame that two machines drew, the last of one range and the first of the next, is laid by the piece that begins on it. The machine whose range ends on it names `--last` one frame less. The join lays no frame twice: where two pieces hold a frame it names the frame and both pieces and writes no film.

### The join

`node tools/final.mjs --join --plan <file> --fps 60 --sound <wav>` reads the pieces of `out/work/final/<id>-<format>-<tier>-<fps>`, or of the folders that `--pieces a,b` names, and writes `out/work/final/film-<id>-<format>-<tier>-<fps>/<export.files.filmB>.mp4` with its record beside it, or the file that `--out` names.

- The picture is copied packet for packet. The sound is encoded as `export` says, `export.audioCodec` at `export.audioKbps` and `audio.sampleRate`.
- The decode times of the pictures are counted anew from the first one on, a picture apart. A piece of one or two pictures names decode times of its own kind, and laid as they were they cost the film two pictures of its length at that seam. The pictures and the times they are shown at stay as they are.
- The join is refused, with every reason on a line of its own, where a piece is not the bytes its record names, is of another plan, cut list, engine, tier, format, rate or settings, where no piece holds a stretch of the film, where a frame would be laid twice, and where a take begins inside a piece. A piece that two folders hold with the same bytes is laid once and said. One that they hold with other bytes is refused.
- The film has a sound or is asked without one: `--sound <wav>` or `--silent`. A line with neither is refused.
- The sound is read by its own track and not by the length of its file. A file that holds no sound track is refused, and so is one whose sound track starts more than 1 ms after the start of its file: the sound of a film starts with its first picture, and that sound would lie behind the picture by as much.
- The sound's length has to be the film's within half a frame of `film.fps`, 8.3 ms at 60 a second. A wav that was made for a film of another count of frames is a whole frame off or more, and it is refused with both lengths. Within the half frame the sound is cut at the film's end or followed by silence to it.
- Before a film is laid the joined file is read for its parameter sets: one sequence set and one picture set, in its header and in the whole file. A piece that was encoded to other settings than the rest, to another level or another count of reference pictures, is a valid piece that does not fit. The join then names the pieces whose sets are not the header's, writes no film and leaves no file behind. The join of the loop holds the same.
- After it is written the film is read back: its count of pictures, its rate, its size, the even spacing of its pictures, its tracks and a key frame on the first picture of every piece. The tracks are held as lines 12 and 13 of the proof hold them. A film that fails one of these is removed and not written. The record holds every piece with its place in the film and its sha256, every take with the place of its first and its last picture, the sound with its sha256 and its length, the count of pictures, the seconds, the line of ffprobe and the film's sha256.

### The proof

`node tools/final.mjs --proof --plan <file> --film <the film>` proves a joined film and writes `<the film>.proof.json`. It reads the pieces where the join read them, or in the folders that `--pieces` names. It ends with exit code 1 where one of its lines fails.

1. The film is the bytes its record names.
2. It decodes whole, and the decoder says nothing.
3. Its count of pictures and its rate are the plan's, its pictures are evenly spaced, and its cut list is the cut list of the plan that `--plan` names.
4. A key frame stands on the first picture of every piece.
5. The first frame of every take is the first picture of a piece, on the place that the frame has in the film.
6. The film's decoded pictures are the decoded pictures of its pieces, each on its place, by the hash that every piece's record names, and by the piece decoded again where the piece is at hand.
7. Every picture of every piece was at or over the floor against its source when its machine encoded it.
8. A source picture is at hand for the first and the last picture of every take and of every piece.
9. The film's decoded pictures on those places are their source pictures, at or over the floor.
10. At every cut the picture after it is nearer to the first source picture of its take than to the last source picture before the cut, and the picture before it the other way round. A film of one take with no opening before it has no cut: the line holds for it and says so.
11. The file carries one sequence set and one picture set, the header's own, and the same at every key frame.
12. Its picture track is the only one, starts with the file at 0, holds the film's count of pictures, lasts as the file names it as long as that many pictures at the rate, steps a picture apart in decode time, and its last picture stands and ends where the last of that many stands and ends. Each is held to 0.02 of a picture.
13. Its sound track is there and is the only one, starts with the picture at 0 as the file names it and by its first packet of sound, lasts as long as the picture, and its last packet of sound ends with the picture or within one packet after it. Each is held to 1 ms. Where the record names no sound, the line holds that the file has no sound track.
14. The file names its colours bt709 / bt709 / bt709 / tv (matrix, primaries, transfer, range) in the colour box of its container and in its H.264 sequence header, each read by itself, and on its first decoded picture. A file with no colour box, or with one that names other values, fails the line though its sequence header names them, and so the other way round.
15. The index of the file stands before its pictures.

- The source pictures are the ones that lie beside the pieces, each held against the sha256 that its piece's record names, and the ones of a folder of drawn frames that `--frames a,b` names. A place is measured once, against the picture that its piece names where that is at hand.
- The floor is `deliver.master.final.minPsnr`, 36 dB for the luma of a picture against its source: the floor that the owner's master holds its own final encode to. `--floor <dB>`, from 20 to 100, names another on a line that makes pieces or proves, and the piece's record and the proof's record name the floor they were held to. The format's bitrate decides how near a picture comes to its source: frames of the `draft` tier in the `preview` format stay under 36 dB, so a trial on such frames names its own floor.
- A cut stays on its frame in three ways that the proof shows. A piece begins on the first frame of every take, and its place in the film is that frame's place, counted in pictures (line 5). The pictures of the film on a piece's place are the pictures of that piece to the bit, so no picture was lost or laid twice before it (line 6). And the two pictures at the cut are each measured against both source pictures at the cut (line 10): a cut that lay one picture off would show the picture of the wrong side. A cut counts as shown where each of the two is nearer to its own source picture by 1 dB or more. Where a picture is not nearer to its own side by that much, as at a cut between two takes of one camera, the line names the cut and does not fail for it. It fails where a picture is nearer to the other side by more than 1 dB.

### How pieces travel

A machine makes its pieces at both rates, commits the two folders on a branch of its own and pushes it. `out/` is not tracked, so the folders are added with `-f`:

```
node tools/final.mjs --piece --plan cut/PLAN.json --fps 60 --frames out/work/part-2 --first 1440 --last 2879
node tools/final.mjs --piece --plan cut/PLAN.json --fps 30 --frames out/work/part-2 --first 1440 --last 2879
git checkout -b pieces-2
git add -f out/work/final/<id>-hd-final-60 out/work/final/<id>-hd-final-30
git commit -m "Pieces of frames 1440 to 2879"
git push origin pieces-2
```

The one who joins takes the folders of every branch into the working tree, joins and proves:

```
git fetch origin pieces-2
git restore --source FETCH_HEAD --worktree -- out/work/final
node tools/final.mjs --join --plan cut/PLAN.json --fps 60 --sound in/film.wav
node tools/final.mjs --proof --plan cut/PLAN.json --film out/work/final/film-<id>-hd-final-60/snow-globe.mp4
```

### Frames that a changed plan keeps

A plan that changes some takes of another changes the picture of their frames and of no other. `node tools/adopt.mjs` takes the frames that a machine drew under the plan before over into a folder of the new plan, so that they are not drawn again. It draws nothing:

```
node tools/adopt.mjs --plan <the new plan> --from <the plan the frames were drawn under> --frames <their folder> --into <the new plan's folder>
```

It takes `--plan`, `--from`, `--frames`, `--into` and `--link`. Any other switch, `--help` among them, ends it with exit code 1 and one line, before anything is written.

- A frame is taken over only where it is proved, of the frame by itself, that both plans decide its picture alike, and it is proved twice. From the two cut lists: the frame's take with its cameras and its ease, the take before where no cut lies between them, its shot and the plan's words for the take, the globes of a `globes` shot with their places and their shakes, and the camera keys, the cues and the cuts that fall on the take are the same in both, and so is all of the list that holds for the whole film: the grid, the bars, the shakes, the landings, the sections, the opening and the loop. And from the film's own code, asked under either plan: the camera through the shutter and a little before and after it, the season, the globe's pose, the shake and the last landing, and in a `globes` shot every globe's timeline and pose. A frame that either of the two names as changed is not taken over. The plan's name is no part of a picture.
- No frame is taken over on the word of a range. The tool says the frames that the new plan changes, as stretches, says whether the cut lists and the code name the same ones, and takes none of them from any folder: they are drawn.
- The folder that is read has to be of the plan that `--from` names, by its id and its hash, of the checkout's engine, since the code that is asked has to be the code that drew, and of that plan's cut list. Otherwise nothing is taken over, and the tool says which of them differs.
- A frame that the plans decide alike is still left out, and named, where its picture is not in the folder or is not the bytes its record names, where its record names another shot or camera than the new plan gives the frame, or where it is a frame of a `globes` shot that another compositor laid together. The tool ends with exit code 1 then, and the frames it left out are drawn with the changed ones. A record's camera is written to a thousandth, and one and a half thousandths are let pass for its last place.
- The new folder gets the `frames.json` that a draw of the new plan writes: the new plan's id and hash, its own cut list, and the engine, tier, format, renderer, browser and assets of the folder that was read. A frame's entry is the one of that folder with `adopted`, which names the plan it was drawn under by id and hash, and `adoptedFrom` at the top lists those plans. A frame that is taken over a second time, into a third plan, still names the plan it was drawn under, and one that comes back to that plan carries no `adopted`. So a draw of the new plan goes on into the folder and draws what is not there, on a machine of the same renderer, browser and assets, and pieces are made of it as of any folder.
- The folder that is read is not written to, and it is not the folder that is written, by its path or through a link: an `--into` that leads to the folder that is read is refused. A picture is copied, or with `--link` laid as a hard link, which takes no room on the same disk: the two folders then hold the one file, and a picture that is drawn or gathered into the new folder afterwards is laid there as a file of its own, so the folder that was read keeps its picture. Where a link cannot be laid, as onto another disk, the picture is copied, and the tool says how many were. What lies in the new folder is read before anything is laid there, and nothing that lies there is taken away: a frame that it holds already with the same bytes is left as it is, and is named in its record where it was not; one that it holds with other bytes, with a line in its record or without one, is kept, is said, and sets exit code 1. The tool's last line counts the frames whose picture lies in the new folder with the bytes its record names, and names the ones that its record lists and the folder does not hold so. A run can be made again. A folder of another film, by any word of its record's head or by its cut list, is not written into.

The machine then draws its range into the new folder, where only the frames that are not there are drawn, and makes its pieces of it:

```
node tools/adopt.mjs --plan cut/PLAN-2.json --from cut/PLAN.json --frames out/work/part-2 --into out/work/part-2-new --link
node tools/animatic.mjs --plan cut/PLAN-2.json --tier final --format hd --first 1440 --last 2879 --step 1 --frames out/work/part-2-new --join no
node tools/final.mjs --piece --plan cut/PLAN-2.json --fps 60 --frames out/work/part-2-new --first 1440 --last 2879
node tools/final.mjs --piece --plan cut/PLAN-2.json --fps 30 --frames out/work/part-2-new --first 1440 --last 2879
```

A piece that was encoded under the plan before does not join a film of the new plan: its record names the plan and the cut list, and the join refuses it as a piece of another film. The pieces are encoded again from the new folder, which draws nothing, and the join and the proof are the ones of any film.

### The film with the prompt

The film with the prompt is the opening and then the cut: the opening's 738 frames (12.3 s at 60 pictures a second), then every frame of the cut, with a sound of its own that is as long as both. The film without it is the cut alone. Both are joined from the same pieces of the cut: the cut is not drawn and not encoded a second time.

The opening is the pack in `public/opening/`, which the build lays into `dist/opening/`. The page shows it, a frame at a time, and it is the same picture at every tier. One line draws the frames that are not in the folder yet, as the film tool's opening track draws them, and makes the opening's pieces from them:

```
node tools/final.mjs --opening --tier final --format hd --fps 60
node tools/final.mjs --opening --tier final --format hd --fps 30
```

Both lines read and fill `out/work/final/opening-frames-hd-final/` (`--frames` names another folder), with a `frames.json` that names the engine, the tier, the format, the count, the pack with its hash, the renderer and the browser. At 30 the even frames are asked, so the second line draws nothing after the first. The pieces are `opening-FFFFFF-LLLLLL.mp4` in `out/work/final/opening-hd-final-60/` and `out/work/final/opening-hd-final-30/` (`--out` names another folder), with the records and the two source pictures that every piece has. `--plan` is not needed. Where it is given, the opening that the page draws is held against the opening of the plan's cut list.

Where the pack is shown one to one (the `hd` pack at 1920 x 1080, the master pack at its own size), a frame is kept only when it is the pack's own picture to the pixel. A frame that is not is drawn a second time, and where it is another picture again it is named and not kept, the piece over it is refused, and the exit code is 1. Where the pack is shown smaller or larger there is nothing to hold the frame against, and the folder's record says so with `"packExact": false`.

The join takes `--opening`, alone for the folder above or with the folders of the opening's pieces:

```
node tools/final.mjs --join --plan cut/PLAN.json --fps 60 --opening --sound in/film-with-prompt.wav
node tools/final.mjs --proof --plan cut/PLAN.json --film out/work/final/film-<id>-hd-final-60/snow-globe-with-prompt.mp4
```

It lays the opening's pieces and then the cut's, and what holds for the cut's pieces holds for the opening's: no gap, no frame twice, one rate, one engine, tier and format, and one pack. The film is `snow-globe-with-prompt.mp4` beside `snow-globe.mp4`, the two names of `export.files`. Its record names both tracks, the pack, and the place of every take in the film. The proof's ten lines are the same, and the cut from the opening's last frame to frame 0 is one of the cuts of its last line.

The opening hands over to the cut in a cut: after its last frame comes frame 0, and frame 0 is the macro camera on the one globe. A plan whose frame 0 is not the macro camera is refused wherever it is read, as a cut that is not valid. The join with `--opening` holds it once more: it refuses a cut list that carries no opening, whose first shot is not a hold, or whose first take does not begin on the macro camera of the config, and it names the number that differs. A sound that is as long as the cut alone is refused under the film with the prompt, as every sound of another length is.
