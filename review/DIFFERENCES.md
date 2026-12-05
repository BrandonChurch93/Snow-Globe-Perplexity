# The two review pages: every difference

Both pages are built from the same source under `review/src/`. Their words and their 23 pictures are the same. They differ in the four things below and in nothing else. `review/src/page-a/` holds what only page A says, and only the build of page A reads it.

| No. | What | Page A, the page the owner shares | Page B, the page for the owner's own site |
|---|---|---|---|
| 1 | The one link | One link at the end of What it is. It reads "Try it out", opens in a new tab and passes nothing about the page it came from. Its address is given to the build by `--try-out`: https://snow-globe-perplexity.vercel.app. The page holds it as the address parser reads it, with the last slash. | No link |
| 2 | The foot line | One more line under the footer: "Made with Perplexity Computer." | No such line |
| 3 | The path of the Full HD film | `film/snow-globe-seasons-without-prompt-1080p60.mp4` | `film/snow-globe-seasons-1080p60.mp4` |
| 4 | The bytes of the Full HD film | The delivered film, as delivered: 195,052,741 bytes, SHA-256 `5a831f416c0aff1bc6061841d2174bf4d5647cf1f9f55a7b5ee8cf39f147096c`. It is given to the build by `--film-a` and is not in this repository. | The Portfolio Video, byte for byte: 100,837,941 bytes, SHA-256 `e9a89538ee71e6299613fff63997278aa01f39db50aebca7fe2a421de3b4266e`, from `portfolio/` at commit `aa33b04b6042f802b33519d4979b43e7a71d7651` |

What follows from these four and is no difference of its own:

- `index.html` differs in the lines that carry the link, the foot line, and the path and the size of the Full HD film.
- `MANIFEST.sha256` differs in the lines of `index.html` and of the Full HD film.
- Every other file of the two built folders is the same, byte for byte: `page.css`, `page.js`, the fonts, all pictures and the 720p copy of the film.
