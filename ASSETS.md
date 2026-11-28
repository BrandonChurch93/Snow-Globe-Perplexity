# Assets

Every file in this repo that the build did not make itself, and the terms of every tool whose output ships. `kit/06-ASSETS.md` has the rules.

## Approved images

Made by the reference run on 2026-11-23 with Seedream 5 Pro, approved by Brandon the same day. Listed in `references/approved/README.md`. Their prompts and inputs are in `references/drafts/round2/`.

## Generated images

The terms of each image model, read in Phase 0.

| Model | Source of the terms | Date read | Published video | Public website |
| --- | --- | --- | --- | --- |
| Seedream 5 Pro (made the approved images) | BytePlus General Terms for AI Services, Service Specific Terms and Acceptable Use Policy. Volcano Engine Ark terms read as the other possible route | 2026-11-24 | Not clear. Allowed with conditions if the calls go through BytePlus (keep AI labels, say that the content is AI generated). Not clear if they go through Volcano Engine. Which route the tool uses is unknown | Same as video |
| Nano Banana 2.1 and Nano Banana Pro | Gemini API Additional Terms, Google APIs Terms, Generative AI Prohibited Use Policy, Google Cloud Service Specific Terms section 20 | 2026-11-24 | Allowed with conditions: follow the Prohibited Use Policy, and an invisible watermark is in every image | Same as video |
| GPT Image 2.6 Flare and Sunburst | OpenAI Services Agreement, Service Terms, Usage Policies, Sharing and Publication Policy | 2026-11-24 | Allowed with conditions: for social media, review each picture, attribute it to the company, and show that it is AI generated | Allowed with conditions. Whether the disclosure rule covers a website is not clear |
| Every model, through the image tool of this product | Perplexity Enterprise Terms, Enterprise Agentic-Specific Terms, Terms of Service for individual plans, Acceptable Use Policy, Help Center article on images | 2026-11-24 | On an Enterprise Pro or Enterprise Max account: allowed with conditions (do not remove watermarks or metadata, do not claim the pictures are made by hand, follow the model providers' terms). On an individual plan: personal, non-commercial use only | Same as video |

Every quote, with its URL and the page's own date, is in `references/terms/images/TERMS.md`. This is a record of what the terms say, not legal advice.

- No provider claims ownership of the output (stated). None says in so many words that commercial use is allowed, and none forbids it for pictures.
- The model the build prefers for everything new that ships: Nano Banana Pro and GPT Image 2.6, whose terms allow both uses with conditions. Seedream 5 Pro is used only where a picture has to match the approved images closely, and that is logged in the part's recipe.
- The account this build runs on has organization skills, so it belongs to an organization (measured). Which plan that organization is on was not measured.

### Generated pictures that feed shipped files

Each has its recipe, with the full prompt, beside it. None shows a person, a hand, text or a logo.

| Picture | What it feeds | Model | Reference crop | Takes | Recipe | Date |
| --- | --- | --- | --- | --- | --- | --- |
| `assets-src/trunk/bark-take1.png` | The bark sheet of the tree's trunk and limbs (colour and the height the normal map is taken from) | Nano Banana Pro through the image tool of this product | `references/approved/winter-rest.png`, x 1490, y 700, 170 by 190 px | 1 made, take 1 kept | `assets-src/trunk/RECIPE.md` | 2026-11-24 |
| `assets-src/tree-winter/needles-take1.png` | The foliage sheet of winter's tree | Nano Banana Pro through the image tool of this product | `references/approved/winter-rest.png`, x 1340, y 360, 440 by 340 px | 1 made, take 1 kept | `assets-src/tree-winter/RECIPE.md` | 2026-11-24 |
| `assets-src/base-winter/gen/wood-take1.png` | The wood sheet of winter's base (colour, and the fine grain the detail map is taken from) | Nano Banana Pro through the image tool of this product (take 2, not kept, was GPT Image 2.6 Flare) | `references/approved/winter-rest.png`, x 850, y 1040, 1120 by 430 px | 2 made, take 1 kept | `assets-src/base-winter/RECIPE.md` | 2026-11-24 |
| `assets-src/base-winter/gen/carving-take1.png` | A height field of carved leaf sprays, pressed into the wood of winter's base (the long sprays and the fan with berries) | Nano Banana Pro through the image tool of this product | `references/approved/winter-rest.png`, x 960, y 1150, 600 by 250 px, enlarged to 1800 by 750 | 2 made, both kept and both used | `assets-src/base-winter/RECIPE.md` | 2026-11-24 |
| `assets-src/base-winter/gen/carving-take2.png` | A second height field of carved ornaments for the same base (the short twigs and the fan), so no two neighbours on the ring are the same spray | GPT Image 2.6 Sunburst through the image tool of this product | The same crop as take 1 | 2 made, both kept and both used | `assets-src/base-winter/RECIPE.md` | 2026-11-24 |

Made by script, with no generated picture in them (2026-11-24): `assets-full/shared/scene-slab-detail.lin.tile.png` (2048 by 2048, 4,339,349 bytes) and `assets-full/shared/scene-slab-stone.lin.tile.png` (1024 by 1024, 1,594,214 bytes), both by `assets-src/scene/build.mjs` through `npm run make -- scene`, seeded noise only, 0 takes; the recipe is `assets-src/scene/RECIPE.md`.

## Generated sounds

The terms of the sound tool, read in Phase 0, each line marked as stated by the terms, measured, or unknown. Then one row for every kept sound.

The tool is ElevenLabs, on the Creator plan (measured from the account on 2026-11-24). Pages read 2026-11-24, contract pages dated 2026-10-09. Every quote is in `references/terms/sound/QUOTES.md`, with a summary in `references/terms/sound/SUMMARY.md`.

- A. Sound effects inside a film and inside an app: allowed on a paid plan, as long as the sound is combined with other material. Stated.
- B. Sound effects kept as separate files in a public repository: not allowed. The terms forbid making output available "as isolated audio files or samples". Stated. This repo is public (measured), so no generated sound file is committed. The app ships its short sounds as one packed file.
- C. Music in a video a company posts on social media: not clearly allowed on this plan. The plan allows commercial use "except film, TV, radio, and Studio Games", and "film" is not defined. The same table marks the plan as for individual use only. Stated for both limits. Unknown: whether a company's social video counts as "film", and what individual use covers. Listed under "For Brandon to decide".

| Cue | File | Tool and model | Takes | Date |
| --- | --- | --- | --- | --- |
| `amb-fall` | `audio/kept/amb-fall.wav` | Laid by the harness (decisions 111 and 134) from two ElevenLabs sound effect takes of this cue (takes 2 and 1; POST /v1/sound-generation, the default model, PCM at 48 kHz) and one made tone of 220 Hz; no call of its own | 3 | 2026-11-26 |
| `amb-spring` | `audio/kept/amb-spring.wav` | ElevenLabs sound effects, POST /v1/sound-generation, the default model (eleven_text_to_sound_v2), PCM at 48 kHz | 2 | 2026-11-25 |
| `amb-summer` | `audio/kept/amb-summer.wav` | ElevenLabs sound effects, POST /v1/sound-generation, the default model (eleven_text_to_sound_v2), PCM at 48 kHz | 1 | 2026-11-25 |
| `amb-winter` | `audio/kept/amb-winter.wav` | Laid by the harness (decisions 111 and 134) from two ElevenLabs sound effect takes (take 2 of `amb-fall` and take 3 of this cue; POST /v1/sound-generation, the default model, PCM at 48 kHz); no call of its own | 4 | 2026-11-26 |
| `glass-clink` | `audio/kept/glass-clink.wav` | ElevenLabs sound effects, POST /v1/sound-generation, the default model (eleven_text_to_sound_v2), PCM at 48 kHz | 2 | 2026-11-24 |
| `lift` | `audio/kept/lift.wav` | ElevenLabs sound effects, POST /v1/sound-generation, the default model (eleven_text_to_sound_v2), PCM at 48 kHz | 3 | 2026-11-24 |
| `music-box` | `audio/kept/music-box.wav` | ElevenLabs sound effects, POST /v1/sound-generation, the default model (eleven_text_to_sound_v2), PCM at 48 kHz | 1 | 2026-11-25 |
| `music-fall` | `audio/kept/music-fall.wav` | ElevenLabs music, POST /v1/music, the default model (music_v1), pcm_48000 | 1 | 2026-11-25 |
| `music-spring` | `audio/kept/music-spring.wav` | ElevenLabs music, POST /v1/music, the default model (music_v1), pcm_48000 | 2 | 2026-11-25 |
| `music-summer` | `audio/kept/music-summer.wav` | ElevenLabs music, POST /v1/music, the default model (music_v1), pcm_48000 | 2 | 2026-11-25 |
| `music-winter` | `audio/kept/music-winter.wav` | ElevenLabs music, POST /v1/music, the default model (music_v1), pcm_48000 | 1 | 2026-11-25 |
| `riser` | `audio/kept/riser.wav` | ElevenLabs sound effects, POST /v1/sound-generation, the default model (eleven_text_to_sound_v2), PCM at 48 kHz | 3 | 2026-11-25 |
| `shake-spring` | `audio/kept/shake-spring.wav` | ElevenLabs sound effects, POST /v1/sound-generation, the default model (eleven_text_to_sound_v2), PCM at 48 kHz | 2 | 2026-11-25 |
| `ui-send` | `audio/kept/ui-send.wav` | ElevenLabs sound effects, POST /v1/sound-generation, the default model (eleven_text_to_sound_v2), PCM at 48 kHz | 1 | 2026-11-25 |
| `ui-sound-on` | `audio/kept/ui-sound-on.wav` | ElevenLabs sound effects, POST /v1/sound-generation, the default model (eleven_text_to_sound_v2), PCM at 48 kHz | 1 | 2026-11-24 |
| `ui-tick` | `audio/kept/ui-tick.wav` | ElevenLabs sound effects, POST /v1/sound-generation, the default model (eleven_text_to_sound_v2), PCM at 48 kHz | 2 | 2026-11-24 |

### The sounds of film A's opening (decision 330, ruling 335)

Twelve files carried over unchanged, byte for byte, from another film of the same owner: Halation v2, repo `Space-Shooter-Game-v2` (private), commit `1dfa9d884affc2867fd9efee3d67b88a8a8fd836`, folder `assets-src/sound/film`. That repo's `ASSETS.md` holds one line for each file, lines 89 to 100, and the texts below are from those lines. They were made on 2026-11-24 with ElevenLabs text to sound effects for that film's prompt opening. No call to ElevenLabs or to any other paid service was made for them in this project: credits spent in this project 0. They are not takes, so the sum of credits in `audio/RECORDS.json` does not hold them and did not move.

The files lie in `audio/kept/typing/`. Like every wav under `audio/` they are git-ignored and are not in this repo. Their record is `audio/kept/typing/set.json`, and `npm run sound -- --typing` checks the files of a workspace against it and writes the entry `typing` of `audio/RECORDS.json`. All twelve are laid in film A's opening (ruling 335; until then ten were, and two came with the set and were not laid). Ten are the cue `key-tap`, one for each character typed. `step-0.wav` is the cue `ui-level`, on each of the two presses of the reasoning level change. `send-0.wav` is the cue `ui-send`, on the press of Send, where the Send made for this film (`audio/kept/ui-send.wav`, in the table above) is laid 0 times and keeps its record. None is in the app's sound pack. All are 48 kHz, mono, 16 bit.

| File | Class | Use | Bytes | sha256 | Text asked for, from the other film's record | Its line there | Made (UTC), model |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `audio/kept/typing/key-0.wav` | key | laid, one for each character that is not a space | 10,666 | `f6a48e630da7581a4ad5add806ac60b9c29a4a2d8cacfae9826d926232c28c69` | A single key pressed once on a mechanical keyboard: one crisp plastic click with a soft bottom-out, very short, dry, close, no room, one key only | 89 | 2026-11-24 21:57:15 UTC, eleven_text_to_sound_v2, 0.5 s |
| `audio/kept/typing/key-1.wav` | key | laid, one for each character that is not a space | 13,484 | `740862d612ece1f31d7c415d46d3d41b495ffc24c33342eb1d1d96dd940ef55d` | A single key pressed once on a mechanical keyboard: one crisp plastic click with a soft bottom-out, very short, dry, close, no room, one key only | 90 | 2026-11-24 21:57:18 UTC, eleven_text_to_sound_v2, 0.5 s |
| `audio/kept/typing/key-2.wav` | key | laid, one for each character that is not a space | 13,484 | `9ea21aac9b845e09889c6fa73e2e58ca97cddce75848ad7cd277f4f2fe17d14c` | A single key pressed once on a mechanical keyboard: one crisp plastic click with a soft bottom-out, very short, dry, close, no room, one key only | 91 | 2026-11-24 21:57:19 UTC, eleven_text_to_sound_v2, 0.5 s |
| `audio/kept/typing/key-3.wav` | key | laid, one for each character that is not a space | 13,484 | `25ca6465e9396b09f2192d1be67a810e04c08db14decb959b88f77f0d2cdd4c3` | A single key pressed once on a mechanical keyboard: one crisp plastic click with a soft bottom-out, very short, dry, close, no room, one key only | 92 | 2026-11-24 21:57:23 UTC, eleven_text_to_sound_v2, 0.5 s |
| `audio/kept/typing/key-4.wav` | key | laid, one for each character that is not a space | 13,484 | `5ac84cb48854ab231da1fa310380058dde4e91a74e45ea9160abac8301a63538` | A single key pressed once on a mechanical keyboard: one crisp plastic click with a soft bottom-out, very short, dry, close, no room, one key only | 93 | 2026-11-24 21:57:24 UTC, eleven_text_to_sound_v2, 0.5 s |
| `audio/kept/typing/key-5.wav` | key | laid, one for each character that is not a space | 13,484 | `a8d2d3d87f19e7a0671b0350343efa985b5325c6af525b1a906119961ea57619` | A single key pressed once on a mechanical keyboard: one crisp plastic click with a soft bottom-out, very short, dry, close, no room, one key only | 94 | 2026-11-24 21:57:25 UTC, eleven_text_to_sound_v2, 0.5 s |
| `audio/kept/typing/key-6.wav` | key | laid, one for each character that is not a space | 13,484 | `7380ba77f7bab4b0777eb3d0d2b2449c97df635ab6c7040c3060d22193fa3909` | A single key pressed once on a mechanical keyboard: one crisp plastic click with a soft bottom-out, very short, dry, close, no room, one key only | 95 | 2026-11-24 21:57:26 UTC, eleven_text_to_sound_v2, 0.5 s |
| `audio/kept/typing/key-7.wav` | key | laid, one for each character that is not a space | 13,484 | `856689c2b410ca98ebeb78ca95e6fdd1300e393bb629e6658fa16808c32bc112` | A single key pressed once on a mechanical keyboard: one crisp plastic click with a soft bottom-out, very short, dry, close, no room, one key only | 96 | 2026-11-24 21:57:29 UTC, eleven_text_to_sound_v2, 0.5 s |
| `audio/kept/typing/space-0.wav` | space | laid, one for each space | 17,324 | `e107f52a654d47632fd409f21753395c593d0dcf101b508e29365eced315889a` | The space bar pressed once on a mechanical keyboard: one deeper hollow clack with a faint rattle, short, dry, close, no room, one press only | 97 | 2026-11-24 21:57:35 UTC, eleven_text_to_sound_v2, 0.5 s |
| `audio/kept/typing/space-1.wav` | space | laid, one for each space | 17,324 | `05b37f49c89a4273e85959b35b4393f7a3d865dcb43e5761f277ac4de0f76b0a` | The space bar pressed once on a mechanical keyboard: one deeper hollow clack with a faint rattle, short, dry, close, no room, one press only | 98 | 2026-11-24 21:57:32 UTC, eleven_text_to_sound_v2, 0.5 s |
| `audio/kept/typing/send-0.wav` | send | laid as `ui-send`, on the press of Send | 25,004 | `0ad9a092db3681b605c4cc67c80fe12cc79ca101c651e8cbe73860fd5fe5443a` | The large enter key pressed once, firmly, on a mechanical keyboard: one heavier solid clack with a low thud, short, dry, close, no room, one press only | 99 | 2026-11-24 21:57:39 UTC, eleven_text_to_sound_v2, 0.5 s |
| `audio/kept/typing/step-0.wav` | step | laid as `ui-level`, on each of the two presses of the level change | 8,684 | `2b01b940b141de9e1997dd02c999fe13e3b6c594749e151c52128b0554d1b647` | One very soft tiny tick, a small plastic switch settling once, quiet, dull, dry, close, no room | 100 | 2026-11-24 21:57:44 UTC, eleven_text_to_sound_v2, 0.5 s |

## The opening of film A

Drawn by code, with no generated picture in it (2026-11-26, and again on 2026-11-28 with the typing of decision 330 and the shorter level change of ruling 335): `public/opening/manifest.json` (103,860 bytes, sha256 173da632cb2d2e3c48868d75397ffc6039efbe4987c64242afff03c67035717d) and `public/opening/opening.bin` (1,744,580 bytes, sha256 0a1cc0a463174a50b34e2f94aa1107a85e384d208c04385ea02af0de71e0322b), both by `tools/opening.mjs` through `npm run opening`. They hold the 738 frames of the prompt opening as 486 different pictures in 437 lossless images. The pictures are drawn with the team's skill for the product's interface (`synthetic-ui` 2.1.0 and, for the change of the reasoning level only, `synthetic-query-typing` 2.1.0), read where they are installed. Nothing of either package is in this repo: not its code and not its typeface. The opening is not a recording, no prompt was sent by it, and its timings are the film's own. 1 take, the command gives the same bytes on each run with the renderer it was drawn with; the recipe is `assets-src/opening/RECIPE.md`.

## Third-party files

| File | What it is | Source URL | License | Date added |
| --- | --- | --- | --- | --- |
| `public/fonts/jost-latin-wght-normal.woff2` | Jost variable font, weight axis 100 to 900, latin subset, font version 3.710, 232 glyphs, 26576 bytes, sha256 7726a5cd6f3c0e876c028ea2a643d45f7aad4b0f164b70966c669f4a4668f4b9. The typeface of the interface and the probe page. Not subset or converted here: it is the file as the package publishes it | https://cdn.jsdelivr.net/npm/@fontsource-variable/jost@5.3.0/files/jost-latin-wght-normal.woff2 (npm package `@fontsource-variable/jost`, version 5.3.0, file `files/jost-latin-wght-normal.woff2`) | SIL Open Font License 1.1, text in `public/fonts/OFL.txt` | 2026-11-24 |
| `public/fonts/OFL.txt` | The license text for Jost: "Copyright 2020 The Jost Project Authors" followed by the SIL Open Font License 1.1. 4384 bytes, sha256 1af3438a4d5f0ed2bdbc5751a5a67ebf6d537334161184b7fbb68503ef0ea0c5 | https://raw.githubusercontent.com/google/fonts/392d8403c9bcff1bdb011c16a24b0d5436eb35d0/ofl/jost/OFL.txt (repo `google/fonts`, path `ofl/jost/OFL.txt`, pinned to the last commit that changed the file) | SIL Open Font License 1.1, this file is the text | 2026-11-24 |

Both downloads were compared with the files here on 2026-11-24 05:35 UTC and are byte for byte the same. The font was looked at in the interface stills before it shipped.
