import { copy } from '../copy'

/**
 * The names of the notice's nodes. Its look is one sheet that the build writes into the head of every page
 * (src/loader/look.ts, `SAYS`, `SAYS_CSS`; a test holds these names against it): the notice is part of the page's first
 * script and asks the network for nothing, and the page's own script can make the same nodes where this module never
 * came. No node of it carries a style of its own.
 */
const SAYS = { line: 'says', lost: 'says-lost', wait: 'says-wait', words: 'says-words', again: 'says-again' } as const
/** The loader's nodes in the page (src/loader/look.ts, `ID.root`). */
const LOADER = 'pre'

/**
 * The face of the words where the interface has not brought it (src/ui/face.css): the same file, asked for only here,
 * at the moment the words are needed. It is asked for with `swap`: the words stand at once in the next face of the
 * list and change to this one when its file has come. A browser would show no words at all until then, or until its
 * own limit, were it asked for as the interface asks; and where the network is gone they stay in the next face.
 */
function face(): void {
  try {
    for (const f of document.fonts) if (f.family.replace(/['"]/g, '') === 'Jost') return
    const file = new URL('fonts/jost-latin-wght-normal.woff2', document.baseURI).href
    document.fonts.add(new FontFace('Jost', `url(${JSON.stringify(file)}) format('woff2')`, { weight: '100 900', style: 'normal', display: 'swap' }))
  } catch {
    // A browser without the means: the next face of the list.
  }
}

/**
 * Whether the loader's words may still be seen: its nodes are in the page and shown, whatever their state, on their
 * way out too. The notice then waits until those words have gone. A page that was revealed has none of these nodes.
 */
function underLoader(): boolean {
  try {
    const pre = document.getElementById(LOADER)
    return pre !== null && !pre.hidden
  } catch {
    return false
  }
}

/**
 * A line of words as its sentences: parted at every space that follows a full stop, each sentence with its full stop.
 * It is written without a lookbehind. An engine that does not know one refuses the whole script that holds it, and
 * this is the module that speaks where a browser cannot draw.
 */
export function sentences(words: string): string[] {
  const parts = words.split('. ')
  return parts.map((part, i) => (i < parts.length - 1 ? `${part}.` : part))
}

/**
 * The notice, in the words of a browser that has no WebGL2 (`cannot`) or of a page whose globe stopped drawing (`lost`).
 * `status` is a status node that was in the page before the words, the interface's (src/ui/index.ts). The words are put
 * into it and it stays where it is: a reader says what comes into a status it knows already, and may pass over a status
 * that comes with its words. The line that is seen is then no status of its own, so that the words are said once.
 *
 * It lies under the globe's base at every window, on the floor (the sheet says how). Where the loader's picture stands,
 * the loader's words go first and the notice comes after them (`wait`): both by the sheets, at the page's mark, and
 * not by a script, a timer or the animation interface. A globe that stopped has one button with its words, which loads
 * the page again: a visitor inside an app's own browser has no other means at hand. A browser that cannot draw has
 * none, since a second load would end the same.
 */
export function showCannot(root: HTMLElement, which: 'cannot' | 'lost' = 'cannot', status: HTMLElement | null = null): HTMLElement {
  const known = status !== null && root.contains(status)
  const line = document.createElement('p')
  const words = document.createElement('span')
  line.className = [SAYS.line, ...(which === 'lost' ? [SAYS.lost] : []), ...(underLoader() ? [SAYS.wait] : [])].join(' ')
  words.className = SAYS.words
  if (!known) line.setAttribute('role', 'status')
  sentences(copy[which]).forEach((sentence, i) => {
    const part = document.createElement('span')
    part.textContent = sentence
    if (i) words.append(' ')
    words.append(part)
  })
  line.append(words)
  if (which === 'lost') {
    const again = document.createElement('button')
    again.className = SAYS.again
    again.setAttribute('type', 'button')
    again.textContent = copy.reload
    again.onclick = () => location.reload()
    line.append(again)
  }
  face()
  if (known) {
    for (const part of [...root.childNodes]) if (!part.contains(status)) part.remove()
    root.append(line)
    status.textContent = copy[which]
  } else root.replaceChildren(line)
  document.documentElement.dataset.cannot = '1'
  return line
}
