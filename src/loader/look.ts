/**
 * The look of the pre-loader: its words, its sheet and its nodes.
 *
 * One picture, with the glass in its middle. The page's stored first picture stays where the app will draw the globe and
 * is not dimmed as a whole. A fine arc of progress runs around the glass and opens downwards. The page's own face (Jost)
 * sets all of it, in four sizes: the number, the headline, the text, and the two small spaced lines, which on a wide
 * page are of the text's size.
 *
 * On a page less wide than three to two, one shade lies under the glass, where the words stand, and leaves the outline
 * of the globe's foot to be seen. In the arc's opening stand the number and the step at work, with the words under them
 * in one column: the name and the headline, the two sentences, and the thanks on a row of their own. On a tall upright
 * phone the name and the headline stand in the room above the arc, and on every upright phone each sentence is set on
 * lines of its own.
 *
 * On a wide page, three to two and wider, no word and no shade lie on the globe's foot (Order 688, B6): it keeps its
 * carving and its colour while the page loads, as it does on the phone. The words stand beside the glass, about the
 * height of its middle: at the left the name, the headline, the sentences and the thanks, at the right the number, the
 * step at work and the line of a second load, each in a column of 0.8 of the room between the arc and the page's edge
 * (`--w`). The shade is two dark sides, clear between the two edges of the arc, so the glass, the foot and its
 * reflection stand as the picture has them. The text is 0.0405 of that room, so that a column holds 19.75 em of it and
 * the name, the step at work, the second sentence and the line of a second load each stand in one line; it is 16px at
 * the least on a page 1280px wide. A phone lying on its side is such a page too: its text is 13px and its columns set
 * their lines in more rows.
 *
 * On a wide page the name, the step and the line with 100 are of the text's size (Order 688, B7): 16px at the least on a
 * page 1280px wide, growing with the picture as the text does. The headline and the number stay the largest lines.
 *
 * The loader is part of the page from its first paint: the build writes these nodes, this sheet and the face into the
 * page (vite.config.ts), and the page's first script shows them on the visitor's page and takes them out on every other
 * (index.html). The loader's script, which comes later, takes the nodes over as they stand (`adopt`). Where a page has
 * none of them the same nodes are made here (`build`).
 *
 * All that moves is a transform or an opacity, which a browser carries on while the page's thread works: the arc is two
 * half rings that turn, a small light at its end breathes, a second light runs along the arc's track from its beginning
 * to its end and begins again, and the whole goes by its opacity as the canvas comes in. The two lights are animations
 * of the sheet alone, each on a layer of its own: no script moves them, so none can hold them, and for as long as the
 * loader is up something in it is in motion. The number says how much of the work is done and never how long it took.
 *
 * A loader that is held, where the page's picture is lost and the page will load itself (`data-pre=held`,
 * src/loader/index.ts), looks as it looked: the number, the step and the arc stay where they are, at their last values,
 * until the page loads again (Order 688, B5). The sheet has no rule for that state, so that no hole opens and nothing
 * jumps.
 *
 * The line of a load the page made by itself (`.pre-again`) takes no room where the words stand under the glass on a
 * page wider than an upright phone: its lower margin is the height of its own line, so it stands in the gap between the
 * step and the name, and what stands under it stands where it stands on a first load, with the same room to the lower
 * edge (Order 688, B4). On a wide page it stands at the right, under the step, in the row of the thanks, and adds no
 * height where it is one line. On an upright phone, where the gap is another, the line flows as it did.
 *
 * On an upright phone whose words all stand under the globe (320 by 568, 360 by 640, 375 by 667) the headline is set in
 * one line, `--h` of 7vw at the most: a second line there costs the lowest line its room over the edge (Order 689, B).
 * An upright phone twice as high as wide has the name and the headline over the globe, and keeps the two lines.
 *
 * Each phrase of the sentences is set on lines of its own (Order 688, B1): the first sentence turns after its colon.
 * Where the column holds the longest phrase the sentences stand in three lines at the phrases: under the glass, and
 * beside it on a page 1920px wide. Where the column beside the glass is narrower, as on a page 1280px wide, that phrase
 * is set in two balanced lines and turns after its comma: four lines, each ending where a phrase ends. Under the glass
 * the room for the third line is taken from the leading of those lines, from the margin over the thanks and from the
 * column, which begins higher by the rest; the lowest line keeps its room to the lower edge. An upright phone sets each
 * phrase on lines of its own, balanced. The sheet stays under its bar of bytes (tests/loader.test.ts), which is why the
 * line of a second load carries no rule against a break: beside the glass it is one line where the column is 215px
 * wide, as on a phone of 844px lying on its side.
 *
 * The words are /root's, on the owner's word of December 4 (Order 689, B): friendly, with thanks, and saying plainly
 * that this is a heavy application and that this is why the wait is a few moments. No line boasts. They are here and
 * nowhere else in the source.
 */

/**
 * What the loader says, in three rows: the headline, the two sentences that say why the wait is a few moments, and the
 * thanks on a row of its own. Letter for letter as Order 689 gives them.
 */
export const WORDS = {
  name: 'Snow Globe Seasons',
  head: 'Getting your snow globe ready',
  body: ['This is a heavy application: four detailed 3D seasons, drawn live in your browser.', 'That is why it takes a few moments to load.'],
  thanks: 'Thank you for your patience.',
  /** Beside the number: what it counts to. */
  of: '/ 100',
  /** Under the step, on a load the page made by itself after its picture was lost (src/app/lost.ts), and on no other. */
  again: 'Picking up again after a short interruption.',
} as const

/**
 * The step at work, in plain words that are true of what the page does at that moment (Order 689, B8). `%s` is what it
 * works on: a season or the storm. None is longer than fits one line of the narrowest phone. No step names the quality
 * level that is measured or kept: a visitor is not told a grade of his own device (Order 688, B2).
 */
export const STEPS = {
  engine: 'Starting up',
  files: 'Fetching the pieces',
  build: 'Building %s',
  shaders: 'Preparing the light \u00b7 %s',
  textures: 'Adding detail \u00b7 %s',
  draws: 'Warming up \u00b7 %s',
  picture: 'Drawing the first picture',
  detail: 'Adding the finest detail',
  sound: 'Loading the sound',
  last: 'Finishing touches',
  probe: 'Checking your device',
  frames: 'Bringing it to life',
  settle: 'Setting the scene',
  ready: 'Ready',
} as const

export type StepName = keyof typeof STEPS

/** The number as a reader is told it in words: the value of the bar (`aria-valuetext`). */
export const valueText = (n: number): string => `${n} percent`

/** A step's name as it is shown. */
export function stepText(step: StepName, what = ''): string {
  const named = what ? what.charAt(0).toUpperCase() + what.slice(1) : ''
  return STEPS[step].replace('%s', named).replace(/ \u00b7 $/, '')
}

/** How long the loader takes to go: it goes as the canvas comes in (index.html, `#view[data-live]`). */
export const GO_MS = 1100
/** How long a turn of the arc takes to follow the number. */
export const TURN_MS = 600
/** The arc: where it begins, in degrees from the top, and how far it runs. It opens downwards, where the words stand. */
export const ARC = { from: -120, sweep: 240 } as const
/**
 * The arc at `turn` of one: how far the first half ring, the second and the light at the arc's end are turned. The first
 * half ring draws the arc's first 180 degrees and the second what is beyond them.
 */
export function turnsOf(turn: number): { a: string; b: string; tip: string } {
  const deg = Math.min(1, Math.max(0, turn)) * ARC.sweep
  const of = (v: number): string => `rotate(${v.toFixed(2)}deg)`
  return { a: of(Math.min(180, deg)), b: of(Math.max(0, deg - 180)), tip: of(deg) }
}
/** The share of the arc the first half ring draws. */
export const HALF_TURN = 180 / ARC.sweep
/** How long the light that runs along the track takes for one run, and how long its tail is, in degrees of the ring. */
export const RUN = { ms: 3600, tail: 44 } as const
/** The ids of the loader's nodes. */
export const ID = { root: 'pre', sheet: 'pre-css', name: 'pre-name', ring: 'pre-ring', a: 'pre-a', b: 'pre-b', tip: 'pre-tip', number: 'pre-n', step: 'pre-step' } as const
/** The face as the page carries it for the loader (vite.config.ts): the same file under a name of its own. */
export const FACE = 'Jost Pre'

const INK = '255 242 222'
const SHADE = '7 8 10'
const GLOW = '255 188 116'

export const CSS = `
.pre{position:absolute;inset:0;overflow:hidden;pointer-events:none;-webkit-user-select:none;user-select:none;--gx:50vw;--gy:36vh;--gr:31vh;--fall:radial-gradient(ellipse calc(var(--gr)*1.22) calc(var(--gr)*.52) at var(--gx) calc(var(--gy) + var(--gr)*1.24),rgb(${SHADE}/.94) 0,rgb(${SHADE}/.93) 44%,rgb(${SHADE}/.84) 60%,rgb(${SHADE}/.56) 77%,rgb(${SHADE}/.2) 91%,rgb(${SHADE}/0) 100%);--ring:calc(var(--gr)*1.06);--u:clamp(16px,calc(var(--gr)*.074),21px);--h:clamp(34.5px,calc(var(--gr)*.1564),48.3px);font:400 var(--u)/1.46 '${FACE}','Jost',ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;color:rgb(${INK});text-align:center;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;-webkit-text-size-adjust:100%;text-size-adjust:100%}
.pre[hidden]{display:none}
.pre-veil{position:absolute;inset:0;background:var(--fall),radial-gradient(ellipse calc(var(--gr)*3.3) calc(var(--gr)*1.66) at var(--gx) calc(var(--gy) + var(--gr)*2.34),rgb(${SHADE}/.9) 0,rgb(${SHADE}/.88) 50%,rgb(${SHADE}/.8) 66%,rgb(${SHADE}/.56) 82%,rgb(${SHADE}/.2) 93%,rgb(${SHADE}/0) 100%);transition:opacity ${GO_MS}ms cubic-bezier(.4,0,.2,1);will-change:opacity}
.pre-ring{position:absolute;left:calc(var(--gx) - var(--ring));top:calc(var(--gy) - var(--ring));width:calc(var(--ring)*2);height:calc(var(--ring)*2);transform:rotate(${ARC.from}deg);transition:opacity 700ms ease;will-change:opacity}
.pre-ring i{position:absolute;display:block;box-sizing:border-box}
.pre-track{inset:0;border-radius:50%;border:1px solid rgb(${INK}/.3);-webkit-mask:conic-gradient(#000 0 ${ARC.sweep}deg,transparent ${ARC.sweep}deg);mask:conic-gradient(#000 0 ${ARC.sweep}deg,transparent ${ARC.sweep}deg)}
.pre-half{top:0;bottom:0;width:50%;overflow:hidden}
.pre-ha{left:50%}
.pre-hb{left:0}
.pre-half>i{top:0;width:200%;height:100%;border-radius:50%;border:1.5px solid rgb(${GLOW});transform:rotate(0deg);transition:transform ${TURN_MS}ms linear;will-change:transform}
.pre-ha>i{left:-100%;clip-path:inset(0 50% 0 0)}
.pre-hb>i{left:0;clip-path:inset(0 0 0 50%)}
.pre-tip{inset:0;transform:rotate(0deg);transition:transform ${TURN_MS}ms linear;will-change:transform}
.pre-tip>i{left:50%;top:0;width:.42em;height:.42em;margin:-.21em 0 0 -.21em;border-radius:50%;background:rgb(255 240 218);box-shadow:0 0 .7em .14em rgb(${GLOW}/.62);animation:pre-breathe 2600ms ease-in-out infinite;will-change:opacity}
@keyframes pre-breathe{0%,100%{opacity:.45}50%{opacity:1}}
.pre-run{inset:0;opacity:0;transform:rotate(0deg);animation:pre-run ${RUN.ms}ms cubic-bezier(.42,0,.58,1) infinite;will-change:transform,opacity}
.pre-run>i{inset:0;border-radius:50%;background:conic-gradient(from -${RUN.tail}deg,rgb(255 240 218/0),rgb(255 240 218/.82) ${RUN.tail}deg,rgb(255 240 218/0) ${RUN.tail + 0.6}deg);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 2.2px),#000 calc(100% - 1.4px));mask:radial-gradient(farthest-side,transparent calc(100% - 2.2px),#000 calc(100% - 1.4px))}
@keyframes pre-run{0%{transform:rotate(0deg);opacity:0}16%{opacity:1}84%{opacity:1}100%{transform:rotate(${ARC.sweep}deg);opacity:0}}
.pre-col{position:absolute;left:var(--gx);top:calc(var(--gy) + var(--gr) - 1.74em);width:min(45em,calc(100% - 3em));transform:translateX(-50%);transition:opacity 420ms ease,transform 700ms cubic-bezier(.3,0,.2,1);will-change:opacity,transform}
.pre-col>*,.pre-top>*{margin:0;padding:0;text-shadow:0 1px 2px rgb(${SHADE}/.8),0 0 1.1em rgb(${SHADE}/.7)}
.pre-num{display:flex;justify-content:center;align-items:baseline;padding-right:.3em;font-size:2.5em;line-height:1;font-weight:300;letter-spacing:-.015em;white-space:nowrap;font-variant-numeric:tabular-nums lining-nums}
.pre-num b{display:block;min-width:1.7em;text-align:right;font-weight:inherit}
.pre-num span{margin-left:.62em;font-size:.3em;font-weight:500;letter-spacing:.18em;color:rgb(${INK}/.66)}
.pre-step{margin-top:.62em;padding-left:.22em;min-height:1.3em;font-size:.75em;line-height:1.3;font-weight:500;letter-spacing:.22em;text-transform:uppercase;white-space:nowrap;color:rgb(255 214 170)}
.pre-again{display:none;margin:0 0 -1.25em;font-size:max(.82em,12px);line-height:1.25;color:rgb(${INK}/.86)}
.pre[data-again] .pre-again{display:block}
.pre-name{margin-top:1.5em;padding-left:.34em;font-size:.75em;line-height:1.3;font-weight:500;letter-spacing:.34em;text-transform:uppercase;color:rgb(${INK}/.82)}
.pre-head{margin-top:.2em;font-size:var(--h);line-height:1.12;font-weight:300;letter-spacing:-.012em}
.pre-body{margin-top:.5em;font-weight:400;color:rgb(${INK}/.86);text-wrap:balance}
.pre-body span{display:block;line-height:1.36}
.pre-thanks{margin-top:.3em;font-weight:400;color:rgb(${INK}/.86)}
.pre[data-pre=out] .pre-veil,.pre[data-pre=out] .pre-ring,.pre[data-pre=out] .pre-col{opacity:0}
.pre[data-pre=out] .pre-col{transform:translateX(-50%) translateY(.6em)}
@media (max-aspect-ratio:5/8){
.pre{--u:clamp(12px,3.975vw,16px);--h:min(7vw,34.5px);--low:radial-gradient(ellipse calc(var(--gr)*2.7) calc(var(--gr)*2.02) at var(--gx) calc(var(--gy) + var(--gr)*2.7),rgb(${SHADE}/.9) 0,rgb(${SHADE}/.88) 52%,rgb(${SHADE}/.8) 68%,rgb(${SHADE}/.56) 83%,rgb(${SHADE}/.2) 93%,rgb(${SHADE}/0) 100%)}
.pre-veil{background:var(--fall),var(--low)}
.pre-col{top:calc(var(--gy) + var(--gr) - .7em);width:calc(100% - 2em)}
.pre-step,.pre-name{font-size:max(.78em,11.5px)}
.pre-num span{font-size:.31em}
.pre-again{margin:.3em 0 -.7em}
.pre-name{margin-top:1.2em}
.pre-body span{display:block;text-wrap:balance;line-height:1.46}
.pre-thanks{margin-top:.55em}
}
@media (max-aspect-ratio:1/2){
.pre-veil{background:var(--low),linear-gradient(to bottom,rgb(${SHADE}/.6) 0,rgb(${SHADE}/.48) calc((var(--gy) - var(--ring))*.62),rgb(${SHADE}/0) calc(var(--gy) - var(--gr)*.6))}
.pre-col{top:calc(var(--gy) + var(--gr)*1.5)}
.pre-top{position:absolute;left:0;right:0;top:calc(var(--gy)*-.4 - var(--gr)*2.136);transform:translateY(-50%);--h:34.5px}
.pre-name{margin-top:0}
.pre-body{margin-top:1.5em}
.pre-thanks{margin-top:.8em}
}
@media (min-aspect-ratio:3/2){
.pre{--w:calc(var(--gx) - var(--ring));--u:clamp(clamp(13px,1.25vw,16px),min(var(--w)*.0405,var(--gr)*.074),21px);--h:clamp(17px,var(--w)*.0857,var(--u)*2.3);text-align:left}
.pre-veil{background:radial-gradient(50% 300% at 50%,transparent var(--ring),rgb(${SHADE}/.88) calc(var(--ring)*1.3))}
.pre-col{top:0;width:calc(100% - 2*max(var(--w)*.12,env(safe-area-inset-left)));height:max(var(--gy)*2,300px);display:grid;grid:auto-flow dense/repeat(2,calc(var(--w)*.8));place-content:center space-between;text-wrap:balance}
.pre-num,.pre-step,.pre-again{grid-column:2;text-align:end}
.pre-num{place-self:end;padding:0}
.pre-step{white-space:normal;padding:0;letter-spacing:.08em;font-size:1em}
.pre-again{margin:.7em 0 0}
.pre-name{margin:0;padding:0;font-size:1em}
.pre-num span{font-size:.4em}
}
@media (prefers-reduced-motion:reduce){
.pre-veil,.pre-ring,.pre-col,.pre-half>i,.pre-tip{transition:none}
.pre-tip>i{animation:none;opacity:1}
.pre-run{animation:none;opacity:0}
}
`

/**
 * Where the first sentence turns: before these words of it, which begin its second phrase, after its colon. Every page
 * sets each phrase and the second sentence on lines of their own: three lines at the phrases where the column holds the
 * longest of them (Order 688, B1), balanced lines where it does not. No word is changed and no break is written: each
 * phrase is a node, and the sheet says where a node is a line.
 */
export const TURN = 'four detailed'

/** Where the headline turns on a page too narrow to hold it in one line: before these words of it, and nowhere else. */
export const HEAD_TURN = 'snow globe'

/**
 * The headline as it is set: its words are bound to each other by spaces that do not break, but for the one space
 * before the words of `HEAD_TURN`. A narrow page so sets it in two lines that are both whole ("Getting your" and
 * "snow globe ready") and never leaves one word alone on a line. The letters are those of the headline.
 */
export function headline(head: string): string {
  const at = head.indexOf(` ${HEAD_TURN}`)
  const tied = (s: string): string => s.replace(/ /g, '\u00a0')
  return at < 0 ? head : `${tied(head.slice(0, at))} ${tied(head.slice(at + 1))}`
}

/** A sentence in its phrases: cut before the words of `TURN`, where it has them. */
export function phrases(sentence: string): string[] {
  const at = sentence.indexOf(` ${TURN} `)
  return at < 0 ? [sentence] : [sentence.slice(0, at), sentence.slice(at + 1)]
}

/**
 * A sentence as it is set: its first word and each of its short words are bound to the word after them by a space that
 * does not break, so that no line ends with "and", "the" or "in" or cuts the first word from its sentence. The letters
 * are the owner's; only the kind of space differs.
 */
export function bound(sentence: string): string {
  const words = sentence.split(' ')
  return words.map((word, i) => (i === words.length - 1 ? word : word + (i === 0 || word.length <= 3 || word === 'with' ? '\u00a0' : ' '))).join('')
}

/** A node of the loader, as it is written into the page and as it is made. */
interface Part {
  tag: string
  name?: string
  id?: string
  text?: string
  attrs?: Record<string, string>
  parts?: Part[]
}

/** The loader's nodes: the veil, the arc a reader is told of as a bar, and the column with the number, the step and the words. */
export function parts(words: typeof WORDS = WORDS): Part {
  return {
    tag: 'div',
    name: 'pre',
    id: ID.root,
    attrs: { 'data-pre': 'on' },
    parts: [
      { tag: 'div', name: 'pre-veil' },
      {
        tag: 'div',
        name: 'pre-ring',
        id: ID.ring,
        attrs: { role: 'progressbar', 'aria-labelledby': ID.name, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0', 'aria-valuetext': valueText(0) },
        parts: [
          { tag: 'i', name: 'pre-track' },
          { tag: 'i', name: 'pre-run', parts: [{ tag: 'i' }] },
          { tag: 'i', name: 'pre-half pre-ha', parts: [{ tag: 'i', id: ID.a }] },
          { tag: 'i', name: 'pre-half pre-hb', parts: [{ tag: 'i', id: ID.b }] },
          { tag: 'i', name: 'pre-tip', id: ID.tip, parts: [{ tag: 'i' }] },
        ],
      },
      {
        tag: 'div',
        name: 'pre-col',
        parts: [
          {
            tag: 'p',
            name: 'pre-num',
            attrs: { 'aria-hidden': 'true' },
            parts: [
              { tag: 'b', id: ID.number, text: '0' },
              { tag: 'span', text: words.of },
            ],
          },
          // The step at work is told to a reader when it changes, after what the reader is saying, and whole.
          { tag: 'p', name: 'pre-step', id: ID.step, text: stepText('engine'), attrs: { 'aria-live': 'polite', 'aria-atomic': 'true' } },
          // One line for a load the page made by itself: out of sight but where the loader carries the page's mark.
          { tag: 'p', name: 'pre-again', text: words.again },
          {
            // The name and the headline are one block: on an upright phone it stands in the room above the arc.
            tag: 'div',
            name: 'pre-top',
            parts: [
              { tag: 'p', name: 'pre-name', id: ID.name, text: words.name },
              { tag: 'p', name: 'pre-head', text: headline(words.head) },
            ],
          },
          {
            // Each sentence is a node of its own. A sentence of two phrases carries each as a node in it: a page sets
            // each phrase on lines of its own, balanced where the column is narrower than the phrase. The letters are
            // those of the sentence; each phrase is bound as a sentence is (`bound`).
            tag: 'p',
            name: 'pre-body',
            parts: words.body.map((sentence, i, all): Part => {
              const end = i < all.length - 1 ? ' ' : ''
              const cut = phrases(sentence)
              if (cut.length < 2) return { tag: 'span', text: bound(sentence) + end }
              return { tag: 'span', parts: cut.map((phrase, j) => ({ tag: 'span', text: bound(phrase) + (j < cut.length - 1 ? ' ' : end) })) }
            }),
          },
          { tag: 'p', name: 'pre-thanks', text: bound(words.thanks) },
        ],
      },
    ],
  }
}

const escaped = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** The nodes as the build writes them into the page, out of sight until the page's first script shows them. */
export function html(part: Part = parts(), top = true): string {
  const attrs = { ...(part.name ? { class: part.name } : {}), ...(part.id ? { id: part.id } : {}), ...part.attrs }
  const open = Object.entries(attrs)
    .map(([k, v]) => ` ${k}="${escaped(v)}"`)
    .join('')
  const inner = part.text !== undefined ? escaped(part.text) : (part.parts ?? []).map((p) => html(p, false)).join('')
  return `<${part.tag}${open}${top ? ' hidden' : ''}>${inner}</${part.tag}>`
}

export interface Look {
  root: HTMLElement
  /** The arc, which a reader is told of as a bar. */
  bar: HTMLElement
  /** The two half rings and the light at the arc's end. */
  a: HTMLElement
  b: HTMLElement
  tip: HTMLElement
  number: HTMLElement
  step: HTMLElement
  /** The loader's sheet, where the page carries it. */
  sheet: HTMLElement | null
}

/** The loader's nodes, made: for a page that was not given them. */
export function build(doc: Document, words: typeof WORDS = WORDS): Look {
  const by = new Map<string, HTMLElement>()
  const make = (part: Part): HTMLElement => {
    const node = doc.createElement(part.tag)
    if (part.name) node.className = part.name
    if (part.id) {
      node.id = part.id
      by.set(part.id, node)
    }
    for (const [k, v] of Object.entries(part.attrs ?? {})) {
      if (k.startsWith('data-')) node.dataset[k.slice(5)] = v
      else node.setAttribute(k, v)
    }
    if (part.text !== undefined) node.textContent = part.text
    else if (part.parts) node.append(...part.parts.map(make))
    return node
  }
  const root = make(parts(words))
  return { root, bar: by.get(ID.ring)!, a: by.get(ID.a)!, b: by.get(ID.b)!, tip: by.get(ID.tip)!, number: by.get(ID.number)!, step: by.get(ID.step)!, sheet: null }
}

/** The loader's nodes as the page carries them, or nothing where it carries none or has not shown them. */
export function adopt(doc: Document): Look | null {
  const get = (id: string): HTMLElement | null => doc.getElementById(id)
  const root = get(ID.root)
  const [bar, a, b, tip, number, step] = [get(ID.ring), get(ID.a), get(ID.b), get(ID.tip), get(ID.number), get(ID.step)]
  if (!root || root.hidden || !bar || !a || !b || !tip || !number || !step) return null
  return { root, bar, a, b, tip, number, step, sheet: get(ID.sheet) }
}
