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
/**
 * The same line where the loader's picture stands (Order 688, B3): in the foot of the page and not across the glass.
 * The lower three tenths of the page hold it, under the glass and its base: where the loader's words sit on a page less
 * wide than three to two, and under the foot of the globe on a wider one, where those words stand beside the glass
 * (Order 688, B6). It is set in the loader's ink and is at least as large as the loader's text (src/loader/look.ts,
 * `--u`). That text is 0.074 of the glass's radius between 16px and 21px, and the radius is under a third of the page's
 * height and under half its width; on an upright phone it is at most 16px; on a page of three to two and wider it is
 * either no more than that 0.074 of the radius or at its least there, which is at most 16px.
 */
const FOOT = [
  'position: absolute',
  'inset: auto 0 0 0',
  'height: 30%',
  'display: grid',
  'place-items: center',
  'margin: 0',
  'padding: 0 max(28px, env(safe-area-inset-left)) 0 max(28px, env(safe-area-inset-right))',
  "font-family: 'Jost', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif",
  'font-size: clamp(17px, min(2.5vh, 4.4vw), 21px)',
  'font-weight: 400',
  'line-height: 1.46',
  'text-align: center',
  'text-wrap: balance',
  'color: rgb(255 242 222 / 0.86)',
  '-webkit-font-smoothing: antialiased',
  '-moz-osx-font-smoothing: grayscale',
].join('; ')
/** The loader's nodes in the page (src/loader/look.ts, `ID.root`), and how long its words take to go (`data-pre=out`). */
const LOADER = 'pre'
const WORDS_GO_MS = 420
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
 * Whether the loader's picture stands: its nodes are in the page, shown, and not on their way out. A page that was
 * revealed has none of them, and its notice lies where it lay.
 */
function underLoader(): boolean {
  try {
    const pre = document.getElementById(LOADER)
    return pre !== null && !pre.hidden && pre.dataset.pre !== 'out'
  } catch {
    return false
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
  const foot = underLoader()
  const line = document.createElement('p')
  const words = document.createElement('span')
  line.style.cssText = foot ? FOOT : LINE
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
  if (foot) {
    // The loader's words go by their fade where these now stand: the line comes in as they go, so that the two are not
    // read through each other. A browser that cannot do it, or a visitor who asked for less motion, has the line at once.
    try {
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) line.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 520, delay: WORDS_GO_MS - 40, easing: 'ease', fill: 'backwards' })
    } catch {
      // The line stands as it is.
    }
  }
  return line
}
