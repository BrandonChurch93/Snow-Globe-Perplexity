/**
 * The page's word for a browser that knows no module scripts (Order 693, M8), as the text of a script. The build
 * writes it into the page behind the page's first script (vite.config.ts, index.html) with the attribute `nomodule`:
 * a browser that knows module scripts passes it over, and one that does not runs it and never asks for the page's own
 * script. Such a browser starts the page's first script, which is in its manner: it may lay the still and show the
 * loader, and then nothing would ever answer it. This script says at once, once, as a status, the words for a browser
 * that cannot draw the globe, takes the loader's nodes out and has the still dimmed, as the page's notice does
 * (src/ui/cannot.ts). It asks nothing of the first script: where that one stopped before the still was laid, the
 * words stand alone on the dark page.
 *
 * The words are the string `cannot` of src/copy.ts. The build's own file cannot take that file in, which hangs on the
 * page's config: it reads the file's text and takes the string out of it (`said`), so that a new wording follows by
 * itself. tests/old-script.test.ts holds the two equal.
 *
 * Nothing of the page speaks after it. The page's other words are said only where the root element does not carry
 * `data-cannot` (the answer of the first script, src/ui/answer.ts; the page's last word, src/main.ts), and the notice
 * of the page's own script takes the place of whatever stands in `#ui`. A browser that knows module scripts and not
 * the attribute runs both scripts. Where the page's script then fails as it starts, the first script's answer is told
 * as the page's script tells it (`window.lastWord = null`) that the word has been said: it adds nothing, and the
 * loader's sheet stays in the page, which carries the face these words are set in.
 *
 * The text is ES5 and calls only what the oldest of these browsers have: getElementById, getAttribute, setAttribute,
 * createElement, createTextNode, appendChild and removeChild, with `style` and `textContent`. Its look is its own and
 * as near to the notice as old CSS allows: the four sides by name and the size in px, the middle by a table's cell,
 * and a plain colour before the one that is seen through. It gives the boxes of `#ui` and of the still their four
 * sides by name as well: the page's sheet names them in one word that such a browser may not know.
 *
 * The page's line for a browser with its scripts switched off is written here as well (`offLine`): the words of
 * src/copy.ts for it, taken by the build as the others are, in an element of the page itself.
 *
 * This file takes nothing from any other: the build's own file reads it as it stands.
 */

/** A piece of text as an ES5 script holds it, and so that it ends no script of a page. */
const text = (s: string): string =>
  JSON.stringify(s)
    .replace(/</g, '\\x3c')
    .replace(/[\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16)}`)

/** The words of `key` in the text of src/copy.ts: one line of that file, a name and one piece of text in single quotes. */
export function said(source: string, key: string): string {
  const found = new RegExp(`^ {2}${key}: '((?:[^'\\\\\\n]|\\\\.)*)',$`, 'm').exec(source)
  if (!found?.[1]) throw new Error(`src/copy.ts has no words named ${key} on a line of their own`)
  return JSON.parse(`"${found[1].replace(/\\'/g, "'").replace(/"/g, '\\"')}"`) as string
}

/** The looks of the nodes the script writes, from the line that fills the page to one sentence. `face` is the loader's face, which is in the page. */
export const looks = (face: string) =>
  ({
    line: `position: absolute; top: 0; right: 0; bottom: 0; left: 0; margin: 0; padding: 0; font-family: 'Jost', '${face}', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; font-size: 15px; font-weight: 400; line-height: 1.6; letter-spacing: 0.02em; text-align: center; color: #a39d95; color: rgba(244, 234, 220, 0.66); -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale`,
    rows: 'display: table; width: 100%; height: 100%',
    cell: 'display: table-cell; vertical-align: middle; padding: 0 28px',
    words: 'display: inline-block; max-width: 44em',
    sentence: 'display: inline-block',
  }) as const

/**
 * The sentences of a line of words: cut behind every full stop that a space follows, the full stop kept, the space
 * dropped. Written without a lookbehind: a browser that does not know one refuses a whole script for it, and this file
 * is held to none (tests/old-script.test.ts).
 */
export const sentences = (words: string): string[] => words.split('. ').map((part, i, all) => (i < all.length - 1 ? `${part}.` : part))

/** The script's text. `words` are the words it says (`said`), `face` the name of the loader's face (src/loader/look.ts). */
export function old(words: string, face: string): string {
  const look = looks(face)
  return `      ;(function () {
        var root = document.documentElement
        var ui = document.getElementById('ui')
        if (!ui || root.getAttribute('data-cannot') !== null) return
        var WORDS = ${JSON.stringify(sentences(words)).replace(/</g, '\\x3c')}
        var pre = document.getElementById('pre')
        var first = document.getElementById('first')
        var line = document.createElement('p')
        var rows = document.createElement('span')
        var cell = document.createElement('span')
        var all = document.createElement('span')
        var part
        var i
        line.setAttribute('role', 'status')
        line.style.cssText = ${text(look.line)}
        rows.style.cssText = ${text(look.rows)}
        cell.style.cssText = ${text(look.cell)}
        all.style.cssText = ${text(look.words)}
        for (i = 0; i < WORDS.length; i++) {
          part = document.createElement('span')
          part.style.cssText = ${text(look.sentence)}
          part.textContent = WORDS[i]
          if (i) all.appendChild(document.createTextNode(' '))
          all.appendChild(part)
        }
        cell.appendChild(all)
        rows.appendChild(cell)
        line.appendChild(rows)
        if (pre && pre.parentNode) pre.parentNode.removeChild(pre)
        ui.style.top = ui.style.right = ui.style.bottom = ui.style.left = '0'
        if (first) first.style.top = first.style.right = first.style.bottom = first.style.left = '0'
        while (ui.firstChild) ui.removeChild(ui.firstChild)
        ui.appendChild(line)
        root.setAttribute('data-cannot', '1')
        window.lastWord = null
      })()
`
}

/** The script as the page carries it: one element, passed over by a browser that knows module scripts. */
export const oldLine = (words: string, face: string): string => `<script nomodule>\n${old(words, face).trimEnd()}\n    </script>`

/**
 * The page's line for a browser with its scripts switched off (Order 693, M8). No script of the page runs there, so
 * the build writes the words into the page itself, in the one element that such a browser alone shows. Their look is
 * the notice's one sheet, which stands in the head of every built page (src/loader/look.ts, `SAYS_CSS`): `names` are
 * that sheet's names for the line and for its words, handed in by the one who asks. One thing the sheet cannot give
 * here: it sets the words in the page's face, which a script asks for. So the line itself names the faces of the
 * sheet once more, with the loader's face, which is in the page (`face`), behind the page's own. No status and no
 * button: nothing changes in such a page, and a reload brings nothing before scripts are switched on.
 */
export const offLine = (words: string, face: string, names: { line: string; words: string }): string => {
  for (const name of [face, names.line, names.words])
    if (!/^[\w -]+$/.test(name)) throw new Error(`a name of the page's line for a browser without scripts holds more than letters, digits, spaces, _ and -: ${name}`)
  const held = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const parts = sentences(words)
    .map((part) => `<span>${held(part)}</span>`)
    .join(' ')
  return `<noscript><p class="${names.line}" style="font-family:'Jost','${face}',ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif"><span class="${names.words}">${parts}</span></p></noscript>`
}
