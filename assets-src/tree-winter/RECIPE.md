# Winter crown of the tree: recipes

What winter hangs on the shared trunk: needle clusters, the snow lying on them, a string of small lights, the star, and the fresh snow that grows on the limbs after a landing. The places and sizes of the pads and their clusters come from `src/miniature/trunk.ts`.

## assets-src/tree-winter/needles-take1.png
Made by: Nano Banana Pro through the image tool of this product (model id `nano_banana_pro`), 2048 px, aspect 1:1
From: a crop of `references/approved/winter-rest.png`, left 1340, top 360, 440 by 340 px (the crown), passed as the reference picture
Prompt or command: A flat material sheet, seamless and tileable, of the green foliage of the miniature tree in the reference picture, with the snow and the lights taken away: dense dark green conifer foliage made of many tiny needle tufts and small clumps packed together, like fine clump foliage on a hand-made scale model, deep green with some olive and yellow-green tips. Photographed straight on like a texture scan, evenly lit with soft diffuse light from the front, no cast shadows, no glow, no snow, no lights, no branches, no trunk, no background, no vignette. The foliage fills the whole square frame edge to edge at one even scale. Keep the green of the foliage in the reference. No text, no logo, no people, no hands.
Takes: 1 made, take 1 kept
Why this one: tufts at one even scale in the green of the approved crown, with no snow, light or shadow painted in
Date: 2026-11-24

## assets-full/winter/tree-needles.srgb.tile.w1024.png, assets-full/winter/tree-sprigs.srgb.w512.png
Made by: `assets-src/tree-winter/build.mjs` with `assets-src/trunk/source.mjs` (sharp, in Node)
From: `assets-src/tree-winter/needles-take1.png`
Prompt or command: `npm run make -- tree-winter`. The needle tile is the sheet with its edges cross-faded and its wide brightness flattened. The sprig sheet is four cut-outs of the same sheet, two by two, each with a lobed outline and holes where the foliage is dark, for the small cards that break up the outline of every cluster.
Takes: 1 picture in, rebuilt each time the script changed, the last build kept
Why this one: the cards and the bodies they stand on share one picture, so they read as one material
Date: 2026-11-24

## assets-full/winter/tree-snow.srgb.tile.w1024.png
Made by: `assets-src/tree-winter/build.mjs`
From: nothing but the seeded stream `tree-winter` of `src/core/rng.ts`
Prompt or command: `npm run make -- tree-winter`. Three scales of blurred noise for grain, clumps and drifts, with a few bright crystals. It is used as colour and, through its green channel, as height for the bump.
Takes: rebuilt each time the script changed, the last build kept
Why this one: fine grain that holds from the macro camera without a repeat showing at 7 mm a tile
Date: 2026-11-24

## assets-full/winter/tree-crown.glb
Made by: `assets-src/tree-winter/build.mjs` (three 0.187 in Node, marching cubes tables from `three/examples/jsm/objects/MarchingCubes.js`, `tools/lib/glb.mjs`)
From: `src/miniature/trunk.ts` (`clusters`, `crownField`, `crownCap`, `limbs`, `localPads`), the seeded stream `tree-winter`
Prompt or command: `npm run make -- tree-winter`. Four meshes. `needles`: the surface of the cluster field, with the triangles under the snow dropped, cavity, sky and underside shade in the vertex colours, and two crossed sprig cards on about one vertex in four. `snow`: the surface of the cap field (`crownCap`), which is a height field over each pad: a blanket of even depth that follows the pad's top, flat over most of it and falling at a lobed outline, with a low swell, a finer ripple, bare gaps where the needles show and a wavy hem below, rounded by a lip of 0.7 mm (`CAP.lip`) so no overhang ends in a point; each pad has its own depth, cover, hem height, hem slant and lee side (`LOADS`, five numbers a pad); its vertex colours hold the shade from a key at the upper left front (`SNOW_KEY` -0.45, 0.8, 0.35) with a blue cast on faces turned from it, and its second uv holds how far the snow stands off the needles, which the page uses to break the thin rim into grains. `lights`: bulbs on a wire that winds up the trunk, along the limbs and round each pad, and the bevelled five-point star on its stem and collar; the bulb places ride in the node's extras, and the page draws a soft halo at each bulb and a glow round the star from them, so the file holds no shells. `arrival`: thin strips of fresh snow on the tops of the limbs, that rise from inside the bark as the page's `uArrive` goes from 0 to 1. Ten thin pads carry 952 clusters of 0.95 to 1.7 mm radius and about 3040 sprig tufts of 1.0 to 1.8 mm (`SPRIGS`; more and smaller pieces than Round 6's 718 clusters and 1000 tufts); the string has about 168 bulbs of 0.13 mm radius (`CORE_R`), spaced 1.9 to 2.9 mm on the stem and 1.5 to 2.4 mm on the limbs, with half of a pad's round carrying them, some on the face and the rim of a pad as well as under it (`BULBS`); the fresh snow rises on the limbs only (the roots carry no strip: they are part of the stem's skin now, and a strip of no thickness stood through that skin as a pale sliver); and the star is 5.2 mm across at 45.75 mm above the foot, its front faces alternately light and dark, on a stem 0.2 mm thick. The stream `tree-winter` is one stream for the needles, the string and the maps, so a change to the shape of the trunk or the pads changes the bulb and tuft counts and the two maps made from the stream; the same inputs always give the same files.
Takes: rebuilt at every change of the fields or the script, the last build kept
Why this one: every surface is cut from the same field that `solid()` answers with, so flakes land on what is drawn
Date: 2026-11-24
