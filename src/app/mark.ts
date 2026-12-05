/**
 * What a page that loads itself after a lost drawing (src/app/lost.ts) leaves for the document it loads, and how that
 * document reads it (Order 693, M5). This file takes nothing from another: the build reads it as it stands
 * (vite.config.ts) and writes the reader into the page's first script (index.html).
 */

/** Where the time of that load is kept: it lives through a load, belongs to this tab alone and goes with it. */
export const MEMORY = 'globe:loaded-after-loss'
/**
 * How the document that is loaded next is told, before its first paint, that this page loaded it: a record under this
 * name, with the time, in the state of the tab's entry of the history. That state lives through a load of the entry
 * and belongs to it alone: no other page can write it, and a page that is opened from this one has an entry of its
 * own. The page writes it right before its load and nowhere else (src/app/lost.ts, `load`), and takes it back where
 * that load does not begin. The window's name is neither read nor written: another page can set it. The time of the
 * load (`MEMORY`) is not named in the page's first script (Order 579, 2 l).
 */
export const MARK = 'globe:again'
/**
 * How long a load that was asked for is given to begin. A document that still stands after it was not replaced: the
 * browser dropped the load without a word, or holds it. Such a page stays, with its words, and takes back what it
 * wrote for that load (src/app/lost.ts, `stop`). The record runs out in the same time: a document that comes later
 * than this was given up by the page that asked for it, and is a load like any other.
 */
export const LOAD_MS = 10_000

/**
 * The reader of that record, as the text of a part of the page's first script. It runs where the loader stands, which
 * is on a visitor's page: a capture page, the probe's page, a page held at its first files and a page with no still
 * have taken the loader out before it, read nothing and take nothing out. The record is taken out by the document
 * that reads it, whether it shows the loader's line for such a load or not: a load by the visitor's hand that follows
 * finds none. The line is shown where the record is a time, not later than the clock and younger than `LOAD_MS`.
 *
 * The text is in the manner of the page's first script, for a browser that knows no newer one.
 */
export function reader(): string {
  return `        if (pre.parentNode) {
          try {
            var state = history.state
            if (state && typeof state === 'object' && '${MARK}' in state) {
              var at = state['${MARK}']
              var rest = null
              for (var key in state) if (key !== '${MARK}') (rest = rest || {})[key] = state[key]
              history.replaceState(rest, '')
              var age = Date.now() - at
              if (typeof at === 'number' && age >= 0 && age < ${LOAD_MS}) pre.dataset.again = ''
            }
          } catch (e) {}
        }
`
}
