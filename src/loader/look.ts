/**
 * The look of the pre-loader: its words, its sheet and its nodes.
 *
 * The page's stored first picture stays as it is, and the globe in it is the one thing to look at. The loader stands in
 * the margins beside it on a wide screen and under it on a tall one, in the page's own face (Jost) and its warm light on
 * a dark ground. All that moves is a transform or an opacity, which a browser carries on while the page's thread works:
 * the bar grows by a scale, a light runs along it, and the whole comes and goes by its opacity. The light is cut where
 * the bar's fill ends: nothing lies on the part of the bar that is not yet filled, so that its length is the fraction and
 * no more.
 *
 * The number ends where the bar ends, set to the right in a box as wide as its widest value: its figures grow to the
 * left and its sign stands still, so that nothing on the page steps aside when the number gains a figure.
 *
 * The words are the owner's, and they are here and nowhere else: the page that captures, the film and the loop never
 * load this file.
 */

/** The owner's line, sentence by sentence. Joined by one space it is his line, letter for letter. */
export const WORDS: readonly [string, string, string, string] = [
  'This is not a video.',
  'It is Three.js pushing the limits of what code can do in a browser, with every snowflake, petal and grain of sand drawn live.',
  'Loading all of that detail up front.',
  'Please be patient.',
]

/** How long the loader takes to come, and to go: it goes as the canvas comes in (index.html, `#view[data-live]`). */
export const COME_MS = 350
export const GO_MS = 500

const INK = '255 242 222'
const SHADE = '7 8 10'
const GLOW = '255 188 116'

export const CSS = `
.pre{position:absolute;inset:0;container:pre/size;overflow:hidden;pointer-events:none;-webkit-user-select:none;user-select:none;opacity:0;transition:opacity ${COME_MS}ms ease;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;color:rgb(${INK});-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;-webkit-text-size-adjust:100%;text-size-adjust:100%}
.pre[data-face=own]{font-family:'Jost',ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif}
.pre[data-pre=on]{opacity:1}
.pre[data-pre=out]{opacity:0;transition:opacity ${GO_MS}ms ease}
.pre-in{position:absolute;inset:0;box-sizing:border-box;display:flex;flex-direction:column;justify-content:flex-end;--w:1vw;--h:1vh;--pad:max(calc(3.4*var(--w)),20px,env(safe-area-inset-left),env(safe-area-inset-right));--size:clamp(15px,min(calc(4.36*var(--w)),calc(2.3*var(--h))),23px);padding:0 var(--pad) max(calc(3.2*var(--h)),16px,env(safe-area-inset-bottom));font-size:var(--size);line-height:1.36;letter-spacing:.012em}
@supports (width:1cqw){.pre-in{--w:1cqw;--h:1cqh}}
.pre-in::before{content:'';position:absolute;inset:0;background:linear-gradient(to top,rgb(${SHADE}/.9) 0,rgb(${SHADE}/.84) calc(31*var(--h)),rgb(${SHADE}/0) calc(40*var(--h)))}
.pre-a,.pre-b{position:relative}
.pre-a{margin-bottom:.55em}
.pre-s{margin:0;padding:0;font-weight:400;text-wrap:pretty;text-shadow:0 1px 2px rgb(${SHADE}/.9),0 0 .7em rgb(${SHADE}/.8)}
.pre-s1{font-size:1.36em;font-weight:500;line-height:1.16;letter-spacing:.004em;margin-bottom:.22em}
.pre-s3{font-weight:500}
.pre-meter{display:grid;grid-template-columns:1fr auto;align-items:center;column-gap:.8em;margin:.3em 0 .34em}
.pre-num{display:block;order:1;min-width:2.15em;text-align:right;font-size:1.9em;font-weight:300;line-height:1;letter-spacing:-.01em;font-variant-numeric:tabular-nums lining-nums;white-space:nowrap;text-shadow:0 1px 2px rgb(${SHADE}/.9)}
.pre-num b{font-weight:inherit}
.pre-num small{font-size:.46em;font-weight:400;margin-left:.14em;letter-spacing:0}
.pre-bar{position:relative;height:max(2px,calc(.4*var(--h)));border-radius:99px;overflow:hidden;background:rgb(255 235 208/.22);box-shadow:0 0 0 1px rgb(${SHADE}/.35)}
.pre-bar i{position:absolute;inset:0;overflow:hidden;border-radius:inherit;background:rgb(${GLOW});transform-origin:0 50%;transform:scaleX(0);transition:transform .32s linear;will-change:transform}
.pre-bar i::after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,rgb(255 246 230/0) 0,rgb(255 246 230/.95) 50%,rgb(255 246 230/0) 100%);transform:translateX(-101%);animation:pre-glint 2.4s cubic-bezier(.45,0,.25,1) infinite;will-change:transform}
@keyframes pre-glint{0%{transform:translateX(-101%)}62%,100%{transform:translateX(101%)}}
@media (min-aspect-ratio:3/2){
.pre-in{display:block;padding:0;--edge:calc(39*var(--h));--col:calc(50*var(--w) - var(--edge) - var(--pad));--size:min(max(calc(4.1*var(--h)),18px),calc(var(--col)*.085))}
.pre-in::before{background:radial-gradient(ellipse calc(64*var(--h)) calc(80*var(--h)) at 50% 44%,rgb(${SHADE}/0) 51.5%,rgb(${SHADE}/.8) 61%)}
.pre-a,.pre-b{position:absolute;top:46%;width:min(var(--col),13.5em);margin:0;transform:translateY(-50%)}
.pre-a{right:calc(50% + var(--edge))}
.pre-b{left:calc(50% + var(--edge))}
.pre-s1{margin-bottom:.3em}
.pre-meter{grid-template-columns:1fr;row-gap:.3em;margin:.5em 0 .6em}
.pre-num{order:0;font-size:2.2em}
}
@media (prefers-reduced-motion:reduce){
.pre,.pre[data-pre=out],.pre-bar i{transition:none}
.pre-bar i::after{animation:none;display:none}
}
`

export interface Look {
  root: HTMLElement
  bar: HTMLElement
  fill: HTMLElement
  number: HTMLElement
}

/**
 * The loader's nodes: the four sentences as text, and between the third and the fourth the progress, a bar a reader is
 * told of (its name is the third sentence) and beside it the same number for the eye.
 */
export function build(doc: Document, words: readonly string[] = WORDS): Look {
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, name: string, text?: string): HTMLElementTagNameMap[K] => {
    const node = doc.createElement(tag)
    if (name) node.className = name
    if (text !== undefined) node.textContent = text
    return node
  }
  const root = el('div', 'pre')
  root.dataset.pre = 'in'
  const inner = el('div', 'pre-in')
  const a = el('div', 'pre-a')
  const b = el('div', 'pre-b')
  const name = el('p', 'pre-s pre-s3', words[2])
  name.id = 'pre-name'
  const meter = el('div', 'pre-meter')
  const shown = el('span', 'pre-num')
  shown.setAttribute('aria-hidden', 'true')
  const number = el('b', '', '0')
  shown.append(number, el('small', '', '%'))
  const bar = el('div', 'pre-bar')
  bar.setAttribute('role', 'progressbar')
  bar.setAttribute('aria-labelledby', name.id)
  bar.setAttribute('aria-valuemin', '0')
  bar.setAttribute('aria-valuemax', '100')
  bar.setAttribute('aria-valuenow', '0')
  const fill = el('i', '')
  bar.append(fill)
  meter.append(shown, bar)
  a.append(el('p', 'pre-s pre-s1', words[0]), el('p', 'pre-s pre-s2', words[1]))
  b.append(name, meter, el('p', 'pre-s pre-s4', words[3]))
  inner.append(a, b)
  root.append(inner)
  return { root, bar, fill, number }
}
