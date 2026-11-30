# The cut in words

Written by `npm run cut` from the page. Do not edit by hand: change the config or the audio map and run it again.

- This is the cut of the plan `trial-451`, a shot list in a file of its own, and not the film's.
- Source of the timing: the default grid, until the music has a map.
- Film B is 26.4 s: 1584 frames at 60 a second, 11 bars of 4 beats at 100 beats a minute.
- Times are from frame 0 of film B. In film A everything moves later by the opening, 12.3 s (738 frames).
- the film ends on a landing, so land-summer, glass-clink at frame 1584 would begin on the frame after the last one and are not in the cues

## Shots

| Shot | Kind | Season | Starts | Bar | Bars | Frames | Length |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `winter` | hold | winter | 0:00.00 | 1 | 4 | 0 to 575 | 9.6 s |
| `shake-1` | shake | winter to spring | 0:09.60 | 5 | 1 | 576 to 719 | 2.4 s |
| `spring` | hold | spring | 0:12.00 | 6 | 5 | 720 to 1439 | 12 s |
| `shake-2` | shake | spring to summer | 0:24.00 | 11 | 1 | 1440 to 1583 | 2.4 s |

## Takes and cuts

A take is a run of frames with a camera of its own. Where the camera of one take does not go on into the next, the picture jumps from one frame to the next: a hard cut on a beat line.

| Take | Shot | Kind | Starts | Bar and beat | Beats | Frames | Cut onto | Camera | Shows |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `winter-pull` | `winter` | take | 0:00.00 | 1.1 | 8 | 0 to 287 |  | moves, pull | the pull back from the macro camera to the hero camera, the whole globe |
| `winter-door` | `winter` | take | 0:04.80 | 3.1 | 4 | 288 to 431 | yes | moves, linear | the cottage's door, the camera moving round it |
| `winter-lights` | `winter` | take | 0:07.20 | 4.1 | 4 | 432 to 575 | yes | moves, linear | the lights of the tree, the camera moving round them |
| `shake-1` | `shake-1` | shake | 0:09.60 | 5.1 | 4 | 576 to 719 | yes | stands still |  |
| `spring-hero` | `spring` | take | 0:12.00 | 6.1 | 4 | 720 to 863 |  | moves, in | the whole globe after the landing, the hero camera pushing in a little |
| `spring-pond` | `spring` | take | 0:14.40 | 7.1 | 4 | 864 to 1007 | yes | moves, linear | the pond, low over the water |
| `spring-tree` | `spring` | take | 0:16.80 | 8.1 | 4 | 1008 to 1151 | yes | moves, inOut | the crown of the tree in blossom, rising along it |
| `spring-window` | `spring` | take | 0:19.20 | 9.1 | 4 | 1152 to 1295 | yes | moves through a middle camera, linear | the cottage's window, an arc past it |
| `spring-over` | `spring` | take | 0:21.60 | 10.1 | 4 | 1296 to 1439 | yes | moves, out | the island from above, coming down toward the hero camera's height |
| `shake-2` | `shake-2` | shake | 0:24.00 | 11.1 | 4 | 1440 to 1583 | yes | locked |  |

8 hard cuts, each on a beat line: frame 288 (0:04.80, bar 3 beat 1) from `winter-pull` to `winter-door`; frame 432 (0:07.20, bar 4 beat 1) from `winter-door` to `winter-lights`; frame 576 (0:09.60, bar 5 beat 1) from `winter-lights` to `shake-1`; frame 864 (0:14.40, bar 7 beat 1) from `spring-hero` to `spring-pond`; frame 1008 (0:16.80, bar 8 beat 1) from `spring-pond` to `spring-tree`; frame 1152 (0:19.20, bar 9 beat 1) from `spring-tree` to `spring-window`; frame 1296 (0:21.60, bar 10 beat 1) from `spring-window` to `spring-over`; frame 1440 (0:24.00, bar 11 beat 1) from `spring-over` to `shake-2`.

## Shakes

Each shake is one bar with the camera locked. The season changes inside the swap window, behind the storm, and the globe is down on the bar line.

| Shake | Change | Lift starts | In the air | Strokes end | Swap window | Landing | Landing frame |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `shake-1` | winter to spring | 0:09.60 | 0:10.20 | 0:11.40 | 0:10.80 to 0:11.38 | 0:12.00, bar 6 | 720 |
| `shake-2` | spring to summer | 0:24.00 | 0:24.60 | 0:25.80 | 0:25.20 to 0:25.78 | 0:26.40, bar 11 | 1584 |

## Sound cues

| Time | Frame | Cue | Note |
| --- | --- | --- | --- |
| 0:00.00 | 0 | `music-box` | only if it has a kept take |
| 0:09.60 | 576 | `lift` |  |
| 0:09.60 | 576 | `shake-spring` |  |
| 0:12.00 | 720 | `land-spring` |  |
| 0:12.00 | 720 | `glass-clink` |  |
| 0:24.00 | 1440 | `lift` |  |
| 0:24.00 | 1440 | `shake-summer` |  |

## Ambience

| Bed | From | To | Fade in | Fade out |
| --- | --- | --- | --- | --- |
| `amb-winter` | 0:00.00 | 0:12.00 | 0 s | 2.4 s |
| `amb-spring` | 0:09.60 | 0:26.40 | 2.4 s | 2.4 s |
| `amb-summer` | 0:24.00 | 0:26.40 | 2.4 s | 0 s |

## Music sections

| Season | From | To | Bars | Music |
| --- | --- | --- | --- | --- |
| winter | 0:00.00 | 0:12.00 | 5 | winter |
| spring | 0:12.00 | 0:26.40 | 6 | spring |

## Film A's opening

| Part | From | To | Frames |
| --- | --- | --- | --- |
| The prompt is typed | 0:01.97 | 0:06.35 | 118 to 380 |
| The reasoning control is opened and set | 0:00.20 | 0:02.05 | 12 to 122 |
| The send control is pressed | 0:07.15 | 0:07.80 | 429 to 467 |
| The build screen | 0:07.80 | 0:12.30 | 468 to 737 |

The steps of the build appear on frames 504, 558, 612, 666. The reasoning menu opens on frame 53 and the choice is made on frame 100.

- `key-tap`: 84 times, one for each character, from 0:01.97 to 0:06.28, in the rhythm of `intro.typing`: 19.2 gaps a second. The frame, the class and the file of each key are in `opening.cues` of `CUTLIST.json`.
- `ui-level`: 0:00.88, frame 53.
- `ui-level`: 0:01.67, frame 100.
- `ui-send`: 0:07.15, frame 429.
- `riser`: 0:11.10, frame 666.

## The card loop

8 s, 480 frames at 60 a second, from the `hero` camera in the `hd` format. The camera stands at 662.6 mm: moved back from 615.3 mm along its own axis, so the glass and the base stay inside the centred square crop of the card through the shake. One shake: lift on frame 48, in the air on 84, strokes end on 156, landing on 192. The season does not change, and the frame after the last is frame 0.
