# The review pages of Snow Globe Seasons

One page about how the film was made, built twice from the same source.

- **Page B** is the folder `review/site/`. It is made for the repository owner's own site. It holds no link and names no host.
- **Page A** is the same page with three things more or other: one link, one foot line and its own Full HD film. They are listed in `DIFFERENCES.md`, and what only page A says stands in `src/page-a/`.

Nothing here is served by a host. The built folder is the page, and this file stands outside it.

## Build

The build needs Node 20 and sharp 0.35.5, which this repository already uses (`npm ci` at its top).

```
node review/build.mjs --page b --out review/site
node review/build.mjs --page a --out <folder> --try-out <address> --film-a <file>
```

- `--out` names an empty folder, or one that is not there yet. A file, a folder that holds something, and a name that begins or ends with a blank each stop the build with a sentence.
- Page B reads only files of this repository. Its Full HD film is the Portfolio Video under `portfolio/`, byte for byte. Where that file has left the tree, the build reads the same bytes from commit `aa33b04b6042f802b33519d4979b43e7a71d7651`.
- Page A reads one file more: `--film-a`, the delivered Full HD film, which is too large for this repository. The build stops unless that file has the SHA-256 named in `src/page-a/`. `--try-out` is the address of page A's one link. It is held to a plain shape: `https://`, a host in small letters, digits, dots and hyphens, a port if it has one, then a slash or nothing. The page gets it as the address parser reads it, so a bare host gets its last slash.
- The build writes nothing until every source is held and the page is composed: each picture is there and 16 to 9, the typeface is there, and the tab's sign and each film have their bytes and their SHA-256 in the place they are read from. So a build that stops over a source or an argument leaves nothing at `--out`.
- Run twice, a build writes the same bytes, file for file. `MANIFEST.sha256` in the built folder lists every other file of it with its SHA-256.

The built folder holds `index.html`, `page.css`, `page.js`, `fonts/`, `img/`, `film/` and `MANIFEST.sha256`. Every address in it is relative, so it works under any address that ends in a slash. A host has to answer the folder's address without its last slash with a redirect to the address with it. A host that answers it with the page itself sends every request of the page to the folder above, 27 of them as a reviewer measured: the page then stands without its styles, its script, its pictures and its film, and a `page.js` in the folder above would be asked for as this page's script. No script, font or picture comes from outside, and nothing counts or follows a visitor. The head names the page's icon as an address that holds its own data (`<link rel="icon" href="data:image/png;base64,...">`): the tab's sign, `src/sign.png`, a PNG of 32 by 32 px and 931 bytes, which the build holds by its SHA-256 and writes into that line. So the sign costs no request. Without that line a browser asks the root of the host for `/favicon.ico` by itself, which is a request that leaves the folder.

## Check

```
node review/check.mjs --page b --dir review/site --refuse <word> --refuse <word>
node review/check.mjs --page a --dir <folder> --refuse <word> --refuse <word> --try-out <address>
```

It makes six checks, prints what it counted for each and ends with 1 if one fails. Where it is not given what it needs it stops with one line and ends with 2: a `--dir` that is a file or a folder without a file, or, for page B, fewer than two different words.

1. Every file of the folder is listed in `MANIFEST.sha256` with its SHA-256, and nothing listed is missing. The folder holds the files a build of that page writes and nothing else. Their names are known from `review/src/pictures.json` and the films' paths, so one file more in `fonts/` or `img/` fails, also when the list names it, and so does a folder besides `film`, `fonts` and `img`, also when it is empty.
2. No address in the markup, the styles or the script leads outside the folder, apart from the one link on page A. `page.css`, `page.js`, the 720p film, the typeface and its license are held by their SHA-256 to the files of this repository they are copied from, in `review/src` and `public/fonts`: the styles and the script of a built page are then the ones of the commit that checks it. Two addresses hold their own data and are let pass, each once and in its own place: the cover's small picture, in the one style element of the head, and the icon in the head, which is held by the length and the SHA-256 of its address. The empty icon that earlier builds wrote (`data:,`) fails. The head holds the policy line (see The policy) once, right after the line of the character set, letter for letter, and the sum in it is the SHA-256 of the style element's text. A second style element, a style attribute, any other `http-equiv` line, a refresh among them, or a policy line that is changed, missing or moved fails. The markup is read in the one form a build writes: `<!doctype html>` at the top, end tags, and start tags with their names in small letters and every value in double quotes. A `<` that begins anything else fails, a comment too, because a tag the check cannot read is a tag whose addresses it cannot see. The page holds one script element, the line of the head that loads `page.js`, with no text inside. An attribute whose name begins with `on` fails, and so does `srcdoc`. A page without that icon line fails, because a browser then asks the root of the host for an icon by itself. The films are named in the markup by the player's two attributes and by `<source>` lines that repeat them, and nowhere else. Every video element says `preload="none"` and names no film itself.
3. On page B the refused words stand in no file's bytes. They are given on the command line, so the script holds neither, and page B is held to two of them. It finds them in any case, as plain letters and as UTF-16, in the names of the files and in every byte, and in the text files also behind character references, percent signs and backslashes. Each match is printed with its file, its offset and the bytes around it, and in a film with the box and the sample it lies in. Page A is not held to this point: it names its maker in its foot. What is found there is printed.
4. No picture and no film carries a record of the tool that made it: no EXIF, no XMP, no colour profile, no box or text field beyond the ones a plain film is made of, no name of a tool, no run of bytes that reads as text. Three stamps are let pass, in the two Full HD films alone, because those films are taken byte for byte: the stamp of the library that wrote the file, the stamp of the library that coded it, and the line of the picture coder. Each is printed with its file and its place. The 720p copy and the pictures carry none. The two pictures written into `index.html` are unpacked and read in the same way: the small cover, and the icon, a PNG that is let hold its header, its colours, its data and its end, and no part for text. Four letters that spell a short name by chance inside the coded data of a picture are printed and not failed: that data has no field for text, and a tool's record is a line of 12 characters or more that stands in a box, in a note beside a picture or in a sound sample. There it fails. The check prints how often such a chance is to be expected in a file of that size.
5. No file is over 100 MiB. Page A's Full HD film is over it. It is the one file let pass there, held by its SHA-256 and printed, and page A's folder is held to 500 MB.
6. `index.html` stands at the top.

What the third check cannot see: a word inside packed data, such as the tables of the typeface.

## The player

Before a press nothing of the film is fetched. The cover shows the poster, and the same picture stands very small inside `index.html`, as the one rule of the style element in the head, so the four globes are there with the first paint. While the poster is under way the script keeps it back, so that the small copy stands alone, and shows it in one step when it is whole and decoded. A poster that never comes whole stays away. A script that comes late does not take back a poster the browser has begun to draw. So the line of the head that loads the script asks for it with high priority (`fetchpriority="high"`). Measured in Chromium 147 on a host that speaks HTTP/1.1: with the attribute the browser asks for the script before the cover's picture, and without it after. A host that speaks HTTP/2 is not measured. Without the script the poster comes as the browser draws it.

The first press asks the host once for the film from its first byte, as a request for part of the file.

- The host answers with part of the file (206): the page ends that request and gives the film's address to the video element. The film starts as soon as the browser has enough of it.
- The host answers with the whole file (200): the page keeps reading that answer, shows the share that has arrived as a whole number, and plays the film from memory when it is complete.
- The page cannot ask in this way: the video element gets the address as it is.
- The film does not load: the player says so and offers to try again.
- The browser refuses to start the film after the wait: the cover shows the play mark again, and one more press starts it.

Phones (shorter side of the screen at most 480 px) and browsers that ask to save data get the 720p copy. After the cover the browser's own controls are used, without a download control. Fullscreen is hidden only where the page's frame forbids it.

On a host that answers with the whole file, every visit that plays the film fetches all of it, and a reload fetches it again: 100,837,941 bytes on a wide screen on page B, 195,052,741 on page A, and 41,273,846 on a phone. The page asks with `cache: 'no-store'`, so that the answer to its question is the host's own and never the browser's store. Measured in Chromium 147 without that word: a store of 320 MiB does not keep the Full HD film. It keeps the 720p copy, which a store of 300 MiB does not. So the word stays. On a host that serves parts the film comes as it is watched.

The film can be played without `page.js` too. In the markup the cover is the summary of a `details` element, and a press on it shows the film with the browser's own controls. A press on the play control starts it. The script takes that ground away and puts its button in the same place. If a press came before the script, the film stays as that press left it. With scripts off the film stands in the player with the browser's own controls from the start. Its box carries the small copy from the first paint, and `page.css` lays the cover over it as a border image, which comes in one step when it is whole (measured in Chromium 147, which draws a film's own poster in parts as it arrives; so that film has no poster). That border image is the cover's 1920 px file, and its 960 px file where the film's box is no wider than 960 px on a screen with no more than one device pixel a CSS pixel. The picture under the film is fetched there too, though it is not shown, and it takes the same file, so one file of the cover is asked for. In these three cases a window at most 480 px wide gets the 720p copy. No line of script and no handler is written into the page, so the page works under its own policy and on a host whose header allows scripts from the page's own address alone (`script-src 'self'`).

A limit of that rule for the cover's file, named and not mended: in a zoomed window the picture can take the 960 px file while the rule does not hold, and then both files of the cover are asked for. Measured in Chromium 147 with scripts off at 1164 by 655 px with 1.1 device pixels a CSS pixel, which is a window of 1280 by 720 px zoomed to 110 %: 225,050 bytes in two files, where the 1920 px file alone has 165,112.

## The policy

The second line of the head of both pages is the page's own policy. It is a `meta` line, so it comes with the page on any host, and it is read before anything is fetched:

```
default-src 'none'; script-src 'self'; style-src 'self' 'sha256-<sum>'; img-src 'self' data:; font-src 'self'; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; form-action 'none'
```

The page loads its own files and nothing else. A script written into the page does not run. Of the styles written into the page one element counts: the one style element of the head, whose one rule is the small copy of the cover. `<sum>` is the SHA-256 of that element's text in base64. The build computes it and writes it into the line, and the markup holds no style attribute.

A host can send a policy of its own in a header. The browser then holds the page to both, so the host's policy must allow what the page uses, or the browser refuses it:

- the style element, by its sum: `'sha256-<sum>'` in `style-src`. `check.mjs` prints the policy line of a built page with its sum. Where the element is refused, the small copy does not stand before the cover's picture has come.
- `data:` for pictures, in `img-src`: the small copy and the icon in the head hold their own data.
- `blob:` for media, in `media-src`, on a host that sends whole files: there the film plays from memory. Where it is refused, the film does not play on such a host.

Beside these three the page needs its own address for scripts, styles, pictures, the typeface, media and the one request for the film (`connect-src`).

## The films

| File of the built page | What it is |
|---|---|
| `film/snow-globe-seasons-1080p60.mp4` (page B) | The Portfolio Video, byte for byte: 100,837,941 bytes, SHA-256 `e9a89538ee71e6299613fff63997278aa01f39db50aebca7fe2a421de3b4266e` |
| Page A's Full HD film | The delivered film, byte for byte. Its path, bytes and SHA-256 stand in `DIFFERENCES.md`. |
| `film/snow-globe-seasons-720p60.mp4` (both) | The copy for phones, `src/film/snow-globe-seasons-720p60.mp4`: 41,273,846 bytes, SHA-256 `995aeb1042c756be4daaccd7f99f9a110cc2372c14f1f41f4918664096d292b4` |

The 720p copy was made once, on the build machine, from the delivered Full HD film (195,052,741 bytes), with ffmpeg 8.0.1. The build does not make it, because an encode is not promised to give the same bytes on every machine. The build holds it to the bytes and the SHA-256 above. These three lines made it, with `FILM` for the delivered film:

```
ffmpeg -i FILM -map 0:v:0 -vf scale=1280:720:flags=lanczos -c:v libx264 -preset slow -b:v 4000k -g 120 -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -pass 1 -passlogfile p720 -an -f null /dev/null

ffmpeg -i FILM -map 0:v:0 -vf scale=1280:720:flags=lanczos -c:v libx264 -preset slow -b:v 4000k -g 120 -pix_fmt yuv420p -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv -pass 2 -passlogfile p720 -map 0:a:0 -c:a copy -bsf:v filter_units=remove_types=6 -map_metadata -1 -map_chapters -1 -fflags +bitexact -flags:v +bitexact -movflags +faststart snow-globe-seasons-720p60.mp4

node -e "const fs=require('fs'),f=process.argv[1],b=fs.readFileSync(f);let n=0,i=0;while((i=b.indexOf('Lavc62.11.100',i,'latin1'))>=0){b.fill(0,i,i+13);n++}i=b.indexOf('Lavc libx264',0,'latin1');if(i>=0&&b[i-1]===12){b.fill(0,i-1,i+31);n++}fs.writeFileSync(f,b);console.log(n+' stamps blanked')" snow-globe-seasons-720p60.mp4
```

The first two are the two passes: 1280 by 720 at 60 frames a second, H.264 at about 4 megabits a second, the sound copied, the index at the front, no note of the picture coder beside the pictures. The third writes zeros over 16 stamps of the coding library: 15 in filler bytes of the copied sound and one in the name field of the picture track, 208 bytes in all. The sound decodes to the same samples as the sound of the delivered film.

## The pictures

`src/pictures.json` lists the 23 pictures with their origins, their widths and their alt texts. The build writes each anew as WebP in two widths, without anything of its source's metadata. It adds nothing and paints nothing.

"The finished film" is the delivered Full HD film (195,052,741 bytes, SHA-256 `5a831f416c0aff1bc6061841d2174bf4d5647cf1f9f55a7b5ee8cf39f147096c`). It is not in this repository, so its frames were cut once on the build machine and are kept under `src/pictures/`. The frames of the two early films were cut the same way from files of this repository. Frames count from 0. The line that cut frame `F` of a film with `R` frames a second:

```
ffmpeg -ss (F-0.5)/R -i FILM -frames:v 1 -an -map_metadata -1 -fflags +bitexact -flags:v +bitexact frame.png
```

| No. | Place on the page | Origin |
|---|---|---|
| 1 | Cover of the player | `portfolio/Snow Globe Seasons - Poster - 1920x1080.webp` |
| 2, 3 | Process 1, a pair | `references/approved/winter-rest.png` and `winter-shake.png`, commit `3aabcbb2c04d5e5fa01e4d3fbab75772929f8dcf`. Reference pictures approved before the build, not frames of the globe. They go onto the page only as copies encoded anew. |
| 4 | Process 2, left | The rough cut, `out/roughcut.mp4` (18,278,016 bytes) at commit `681b78b8d6d53fb71289a8f140efcf51c6556023`, frame 60 of 30 a second |
| 5 | Process 2, right | The first build, `out/preview-b.mp4` (19,134,961 bytes) at commit `086655549ed4f3fdfb4fdd200fa5e6d5b624f37c`, frame 60 of 30 a second |
| 6 | Process 3 | The finished film, frame 210 |
| 7 | Process 4 | The finished film, frame 2142 |
| 8 | Process 5 | `portfolio/Snow Globe Seasons - Still 05 - Three Globes - 1920x1080.webp` |
| 9 | Process 6 | The finished film, frame 4350 |
| 10 | Process 7 | A new shot of the globe's public site with its controls, made on the build machine |
| 11, 12, 13 | Iterations, row 1 | Rough cut and first build, frame 1740; the finished film, frame 0 |
| 14, 15, 16 | Iterations, row 2 | Rough cut and first build, frame 324; the finished film, frame 1080 |
| 17, 18, 19 | Iterations, row 3 | Rough cut and first build, frame 600; the finished film, frame 1260 |
| 20 to 23 | Design system | Stills 01 to 04 under `portfolio/` |

The typeface is the globe's own, `public/fonts/jost-latin-wght-normal.woff2`, copied with its license `OFL.txt`. The head asks for it before the styles, and the words are not drawn in another typeface while it is under way (`font-display: block`). Measured in Chromium 147 at 1280x720: on the build machine's own line, and with every answer held to 1.6 Mbit a second and 150 ms, the file is there before the first paint; at 400 kbit a second and 400 ms the words are unseen for 0.18 s after it, at 150 kbit a second and 500 ms for 1.0 s, which is as long as another typeface stood there before, and the small copy of the cover stands alone for 3.8 s and 12.4 s on those two lines. When the file fails, the reader's own typeface is drawn at once. When the file alone is late, the words are unseen until it comes, for 3 s at most, and the reader's own typeface is drawn after that.

## What the owner's site takes

- The folder `review/site/` at a named commit, as its own build made it. A change is made in this build and brought again whole.
- `index.html` stands at the top. No file is over 100 MiB. No file names the app host.
- The Full HD film sits at one relative path, `film/snow-globe-seasons-1080p60.mp4`, and stands in `MANIFEST.sha256` with its SHA-256, so the site can serve its own one copy of those bytes at that path.
- The folder can be taken in two ways: copied at the named commit as it is, or built anew at that commit, which writes the same bytes. `check.mjs` holds either against `MANIFEST.sha256`.
- The built folder is not kept beside this source. It is committed on a branch of its own, one commit on top of the source.
