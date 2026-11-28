import { copy } from '../copy'

/**
 * The look of the notice, set on its own elements. The notice is part of the page's first script: a page that must stay
 * has its words without asking the network for anything, and a style sheet of its own would be one more file for every
 * page to load.
 */
const LINE = [
  'position: absolute',
  'inset: 0',
  'display: grid',
  'place-items: center',
  'margin: 0',
  'padding: 0 max(28px, env(safe-area-inset-left)) 0 max(28px, env(safe-area-inset-right))',
  "font-family: 'Jost', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  'font-size: 15px',
  'font-weight: 400',
  'line-height: 1.6',
  'letter-spacing: 0.02em',
  'text-align: center',
  'text-wrap: balance',
  'color: rgb(244 234 220 / 0.66)',
  '-webkit-font-smoothing: antialiased',
  '-moz-osx-font-smoothing: grayscale',
].join('; ')
const WORDS = 'max-width: 44em'
const SENTENCE = 'display: inline-block'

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
 * The notice, in the words of a browser that has no WebGL2 (`cannot`) or of a page whose globe stopped drawing (`lost`).
 * `status` is a status node that was in the page before the words, the interface's (src/ui/index.ts). The words are put
 * into it and it stays where it is: a reader says what comes into a status it knows already, and may pass over a status
 * that comes with its words. The line that is seen is then no status of its own, so that the words are said once.
 */
export function showCannot(root: HTMLElement, which: 'cannot' | 'lost' = 'cannot', status: HTMLElement | null = null): HTMLElement {
  const known = status !== null && root.contains(status)
  const line = document.createElement('p')
  const words = document.createElement('span')
  line.style.cssText = LINE
  words.style.cssText = WORDS
  if (!known) line.setAttribute('role', 'status')
  copy[which].split(/(?<=\.) /).forEach((sentence, i) => {
    const part = document.createElement('span')
    part.style.cssText = SENTENCE
    part.textContent = sentence
    words.append(i ? ' ' : '', part)
  })
  line.append(words)
  face()
  if (known) {
    for (const part of [...root.childNodes]) if (!part.contains(status)) part.remove()
    root.append(line)
    status.textContent = copy[which]
  } else root.replaceChildren(line)
  document.documentElement.dataset.cannot = '1'
  return line
}
