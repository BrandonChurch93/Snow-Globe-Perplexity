# Recipes: base-fall

Fall's base: the iron ring of thorns, the pumpkins and their carved faces, the wax and the cobweb. Everything that ships is made by `npm run make -- base-fall` from the scripts in this folder, in about 18 seconds. No picture was generated or fetched: 0 takes of 6 for every file. No pixel of an approved image is in any file; `layout.mjs` holds numbers read from `references/approved/fall-rest.png` by eye (pixel positions of the three faces in view, of the wax runs from the ring at the glass, of the three runs to the slab, of which only the pools at their feet are built, and of the thorns a viewer can count) and turns them into places on the ring through the reference camera of `assets-src/refrig/fall.json`.

## assets-full/fall/base-fall.glb
Made by: assets-src/base-fall/mesh.mjs (buildIron, buildPumpkins, buildWax, buildWeb) through assets-src/base-fall/build.mjs, Node 20.20.2
From: assets-src/base-fall/layout.mjs (the drum's profile, the seven faces, the wax runs from the ring at the glass, the three pools' places and half widths, the hero thorns), assets-src/base-fall/lib.mjs, config/showcase.json (globe)
Prompt or command: npm run make -- base-fall
Takes: 1
Why this one: four meshes: `iron` (the lathed drum with winter's collar and cup, three vines heaped at the foot that swing 3 to 4 mm four to six times round the ring and so cross one another, two under the glass that do the same, 37 open vines that taper at both ends and cross one another (one in three short and steep, the rest on slants of 7 to 24 degrees, 1.7 to 3.4 mm thick; half of those that would cross the right flank go round the back, so the lit leather shows there) 9 wires, 9 thin steep twigs of 0.5 to 0.85 mm and three pairs of vines wound round one another (1.6 to 2.0 mm and 1.1 to 1.3 mm) in the tangle at the left, 11 thin vines of 0.75 to 1.15 mm that curve over the hide of the right flank on slants of 24 to 56 degrees and stand 1 to 4.5 mm off it, one thick vine of 1.25 mm and two thin ones of 0.36 and 0.32 mm on the wall right of the third face, a sheaf of 62 three sided fibres of 0.1 to 0.15 mm left of the first face, bound in one knot 6 degrees wide behind the vines, from which they splay out and droop to between 10.5 and 14.5 mm, each with its own curl, a quarter of them lying over the vines and three in ten running straight across the rest, with no thorn across them, one long vine that runs from the right foot out over the table, five long thorns of 9 to 14 mm that stand up over the lip in front of the glass and clear it, all as tubes that pass round or behind every face, the thorns on them (few, long, thick at the root and bent; 6 sides toward the camera, 4 at the back) and the counted ones; the paint of a vine is its shade, its kind and its radius over 2.5 mm; a thorn that would cross a face on the ring or in the hero camera's view is refused), `pumpkin` (a ribbed gourd behind each face, face coordinates in the second set, paint = shade, face number, carving number), `wax` (a ring at the glass that stands proud only where a run leaves it, as that run's flared shoulder, the runs measured from the approved image at 0.52 of their measured width, each alone, each lying on the vines under it and ending in a bulb, and three pools on the slab at the foot, each a low dome), `web` (three sheets strung from the thorns at the right; the big one lands close to the foot and sags 7.5 mm; its threads, their weights, breaks and dew are drawn by `src/seasons/fall/base.ts`). The faces and their sizes go in the pumpkin mesh's extras.
Date: 2026-11-25

## assets-full/fall/base-iron-detail.lin.tile.w1024.png
Made by: assets-src/base-fall/maps.mjs (ironDetail) through assets-src/base-fall/build.mjs, Node 20.20.2, sharp 0.35.5
From: nothing but the script
Prompt or command: npm run make -- base-fall
Takes: 1
Why this one: hammered iron as a tiling field of shallow dents: the slope in red and green, the roughness in blue
Date: 2026-11-25

## assets-full/fall/base-faces.lin.w1024.png
Made by: assets-src/base-fall/maps.mjs (faces) through assets-src/base-fall/build.mjs, Node 20.20.2, sharp 0.35.5
From: nothing but the script: four carvings of our own design, each a list of polygons: three that leer (two slanted triangle eyes of unlike size, a small triangle nose, a wide crescent grin whose pointed teeth are each of their own length and lean, six or seven above and four below) and one with round eyes; the second carving sits 0.07 of its half width to the right, nearer the approved face's place on its gourd
Prompt or command: npm run make -- base-fall
Takes: 1
Why this one: a signed distance to the edge of the openings (0.5 at the edge) in a sheet of two by two, so the cut stays sharp at any size and the shader can read the rind's thickness from a second sample
Date: 2026-11-25
