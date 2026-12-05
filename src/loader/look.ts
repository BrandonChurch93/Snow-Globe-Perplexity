/**
 * The look of the pre-loader: its words, its sheet and its nodes.
 *
 * One picture, with the glass in its middle. The page's stored first picture stays where the app will draw the globe and
 * is not dimmed as a whole. A fine arc of progress runs around the glass and opens downwards. The page's own face (Jost)
 * sets all of it: the number, the headline, the text, and the small spaced step at work.
 *
 * THE GLOBE IS WHOLE WHILE IT WAITS (Order 694, F1). The page's first script tells the loader where the glass stands
 * (`--gx`, `--gy`, `--gr`) and the row the base ends at (`--gb`), out of the numbers the still is placed by (index.html,
 * `place`). No box of the loader's text comes nearer than the margin (`MARGIN`) to the glass, to the arc round it, to the
 * base with its icicles or to the window's edge, and no shade lies over the glass or the base: the shade under the base
 * begins at the foot row, the shade over the arc ends at the arc, and the two dark sides are clear between the arc's
 * edges. tools/loaderfit.mjs measures all of it in a real browser, the base's box out of the picture itself.
 *
 * HOW THE SHEET KNOWS THE ROOM. Three boxes carry no look and are as large as the three rooms round the globe: the floor
 * under the foot row (`.pre-fit`), the room over the arc (`.pre-air`) and the room beside the arc and the base
 * (`.pre-side`). Each is a container, and every plan below is a question to them. There is no table of windows: a
 * window gets the plan its rooms hold, and the type that plan's lines leave room for, 12px at the least.
 *
 * UNDER THE BASE, the plan of a phone held upright: the number, the step at work, the line of a second load, the
 * headline, the two sentences and the thanks, in one column on the floor. Where the room over the arc holds the
 * headline it stands there, in one line or in two. The type grows with the width (`--wu`, Order 694, F2). Where the
 * floor of an upright window is too low for the column at that size, the headline and the sentences stand over the arc
 * and the number, the step and the thanks under the base, so the type keeps its size (1080 by 1920). Where the floor is
 * low and wide the words stand on it in two columns under the headline (`COLS`).
 *
 * BESIDE THE GLASS, where the room beside it holds the sentences (`BESIDE`): the headline at the left of the glass, the
 * sentences and the thanks at the right, the number and the step under the base. From a side room of 342px on, the look
 * of a wide page: at the left the headline, the sentences and the thanks, at the right the number, the step at work
 * and the line of a second load right under it, each in a column of 0.8 of the room between the arc and the window's
 * edge (`--sr`), about the height of the glass's middle. The text is 0.0405 of that room, 16px at the least on a
 * page 1280px wide (Order 688, B6 and B7).
 *
 * SMALL WINDOWS (Order 694, F4). A floor lower than 179.4px sets its lines closer, the number in the room beside the
 * base where there is one, and the sentences in two columns: from 320 by 320 on every word stands whole. Below that the
 * words give way in this order: first the two sentences, then the line of a second load. The number, the step, the
 * headline and the thanks stay, down to 320 by 180.
 *
 * The step at work stands on one line in every plan (Order 694, W4), and the line of a second load (`.pre-again`) has
 * room of its own in every plan: it is out of sight on a first load and takes its room all the same, so its coming
 * moves no other word. The loader's name is not shown (Order 694, W1): the arc, which a reader is told of as a bar,
 * carries it as its label.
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
 * A page that stays on its still says so in a notice of its own, under the globe (`SAYS_CSS`, below). The loader's words
 * go at the page's mark for it (`data-cannot`), by the column's own fade and by this sheet alone: the notice waits for
 * that fade by its own sheet, so the two are never read through each other, whatever a script or a timer does.
 *
 * Each phrase of the sentences is set on lines of its own (Order 688, B1): the first sentence turns after its colon.
 * Where the column holds the longest phrase the sentences stand in three lines at the phrases; where it is narrower a
 * phrase is set in balanced lines. No word is changed and no break is written.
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
 * The step at work, in plain words that are true of what the page does at that moment (Order 689, B8). `%s` is the
 * season it works on. Each stands on one line of a window 320px wide in the step's own type, the longest of them at
 * 12px (tools/loaderfit.mjs names the widest and measures it). No step names the quality level that is measured or
 * kept: a visitor is not told a grade of his own device (Order 688, B2); the step that measures it says what the
 * visitor gets from it (Order 694, W2).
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
  probe: 'Tuning the detail to your screen',
  frames: 'Bringing it to life',
  settle: 'Setting the scene',
  ready: 'Ready',
} as const

export type StepName = keyof typeof STEPS

/** The number as a reader is told it in words: the value of the bar (`aria-valuetext`). */
export const valueText = (n: number): string => `${n} percent`

/**
 * What the page works on between the seasons: the storm of a shake, which the picture hides while it rests
 * (src/loader/index.ts). A visitor has not seen it yet, so no step names it (Order 694, W3): the step stands alone.
 */
export const UNNAMED = 'storm'

/**
 * A step's name as it is shown: the step's words, with the season it works on behind a middle dot. Where it works on
 * nothing that has a name for the visitor, the words stand alone: no step begins with the dot, or ends in it or in a
 * space, whatever it is given.
 */
export function stepText(step: StepName, what = ''): string {
  const name = what.trim()
  const named = name.toLowerCase() === UNNAMED ? '' : name.charAt(0).toUpperCase() + name.slice(1)
  return STEPS[step].replace('%s', () => named).replace(/^[\s\u00b7]+|[\s\u00b7]+$/g, '')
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
export const ID = { root: 'pre', sheet: 'pre-css', ring: 'pre-ring', a: 'pre-a', b: 'pre-b', tip: 'pre-tip', number: 'pre-n', step: 'pre-step' } as const
/** The face as the page carries it for the loader (vite.config.ts): the same file under a name of its own. */
export const FACE = 'Jost Pre'

const INK = '255 242 222'
const SHADE = '7 8 10'
const GLOW = '255 188 116'

/** How long the loader's words take to go. */
export const WORDS_GO_MS = 420

/**
 * The clear margin: no box of the loader's text comes nearer than this to the glass, to the arc round it, to the base or
 * to the window's edge. It is 8px at the least, and 3 hundredths of the glass's radius where that is more.
 */
export const MARGIN = { px: 8, ofGlass: 0.03 } as const

/** The shade under the foot row: none at the row itself, so that no shade lies over the base. */
const UNDER = `linear-gradient(rgb(${SHADE}/0) var(--gb),rgb(${SHADE}/.62) calc(var(--gb) + var(--m)*2.5),rgb(${SHADE}/.86) calc(var(--gb) + var(--m)*6))`
/** The shade over the arc: none from the arc's top on, so that no shade lies over the glass. */
const OVER = `linear-gradient(rgb(${SHADE}/.6) 0,rgb(${SHADE}/.48) calc((var(--gy) - var(--ring))*.62),rgb(${SHADE}/0) calc(var(--gy) - var(--ring)))`
/**
 * The two dark sides of the wide page, as it had them: clear between the two edges of the arc, a little closer at the
 * page's upper and lower edge. At 16 to 9 and narrower the curve is the one the page had (three heights of the page);
 * on a wider page it is drawn out the further the wider the page is, so that it never bends into the arc.
 */
const SIDES = `radial-gradient(calc(var(--fw)/2 + var(--m)) max(300vh,var(--gx)*33.75 - 2700vh) at var(--gx) 50%,transparent var(--ring),rgb(${SHADE}/.88) calc(var(--ring)*1.3))`
/** The two dark sides of a small page, as two upright bands: clear from one edge of the arc to the other at every row, so the glass, the base and its reflection stand as the picture has them. */
const BANDS = `linear-gradient(90deg,rgb(${SHADE}/.88) calc(var(--gx) - var(--ring)*1.3),transparent calc(var(--gx) - var(--ring)),transparent calc(var(--gx) + var(--ring)),rgb(${SHADE}/.88) calc(var(--gx) + var(--ring)*1.3))`

/**
 * Where the words stand beside the glass: the room beside it is wide against the floor under the base (`14.3em` of a
 * size that is the floor's height by 9.5, or any width where the floor is lower than 90px and holds no sentence), and
 * it holds the sentences at 12px: in six lines where it is 160px wide, in nine where it is 147px, in eleven from 112px.
 */
const BESIDE = '((min-width:14.3em) and (((min-width:160px) and (min-height:106px)) or ((min-width:147px) and (min-height:156px)) or ((min-width:112px) and (min-height:190px))))'
/** Where the floor under the base is low and wide: the words stand on it in two columns. */
const COLS = '((min-aspect-ratio:7/2) and (min-width:616px))'
/** The number in the room beside the base, over what it counts to: its lowest line ends at the foot row. */
const POCKET = 'position:absolute;bottom:calc(100% + var(--m));width:var(--sw);margin:0;padding:0;flex-direction:column;align-items:center'

export const CSS = `
@property --fw{syntax:'<length>';inherits:true;initial-value:0px}
@property --fh{syntax:'<length>';inherits:true;initial-value:0px}
.pre{position:absolute;inset:0;overflow:hidden;pointer-events:none;-webkit-user-select:none;user-select:none;--gx:50vw;--gy:36vh;--gr:31vh;--gb:calc(var(--gy) + var(--gr)*1.6);--ring:calc(var(--gr)*1.06);--m:max(${MARGIN.px}px,var(--gr)*${MARGIN.ofGlass});--wu:max(12px,var(--gx)*.0795);--sw:calc(var(--gx) - var(--ring) - var(--m)*2);--ah:calc(var(--gy) - var(--ring) - var(--m)*2);font:400 16px/1.46 '${FACE}','Jost',ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;color:rgb(${INK});text-align:center;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;-webkit-text-size-adjust:100%;text-size-adjust:100%}
.pre[hidden]{display:none}
.pre-fit{position:absolute;inset:calc(var(--gb) + var(--m)) var(--m) var(--m);container:floor/size;font-size:var(--wu)}
.pre-air{position:absolute;left:0;top:calc(0px - var(--gb));width:100%;height:var(--ah);container:air/size;--fw:100cqw;--fh:100cqh}
.pre-side{position:absolute;left:0;top:0;width:var(--sw);height:calc(var(--gb) - var(--m)*2);container:side/size;font-size:max(1px,min(var(--fh)/9.5,(var(--fh) - 89.9px)*1000))}
.pre-side>*{--u:clamp(12px,min(var(--fh)/14.6,(var(--fh) - 23.1px)/13.1),var(--wu));--h:1.76em;font-size:var(--u)}
.pre-veil{position:absolute;left:calc(0px - var(--m));top:calc(0px - var(--m));width:calc(var(--fw) + var(--m)*2);height:calc(var(--gb) + var(--fh) + var(--m)*2);background:${UNDER};transition:opacity ${GO_MS}ms cubic-bezier(.4,0,.2,1);will-change:opacity}
.pre-ring{position:absolute;left:calc(var(--gx) - var(--ring) - var(--m));top:calc(var(--gy) - var(--ring) - var(--m));width:calc(var(--ring)*2);height:calc(var(--ring)*2);transform:rotate(${ARC.from}deg);transition:opacity 700ms ease;will-change:opacity}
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
.pre-col{position:absolute;left:0;top:0;width:var(--fw);height:calc(var(--gb) + var(--fh));box-sizing:border-box;padding-top:var(--gb);display:flex;flex-direction:column;align-items:center;transition:opacity ${WORDS_GO_MS}ms ease,transform 700ms cubic-bezier(.3,0,.2,1);will-change:opacity,transform}
:where(.pre-col) p{margin:0;padding:0;text-shadow:0 1px 2px rgb(${SHADE}/.8),0 0 1.1em rgb(${SHADE}/.7)}
.pre-read{position:relative;align-self:stretch;padding-top:.62em}
.pre-num{display:flex;justify-content:center;align-items:baseline;padding-right:.3em;font-size:2.5em;line-height:1;font-weight:300;letter-spacing:-.015em;white-space:nowrap;font-variant-numeric:tabular-nums lining-nums}
.pre-num b{display:block;min-width:1.7em;text-align:right;font-weight:inherit}
.pre-num span{margin-left:.62em;font-size:max(.31em,12px);font-weight:500;letter-spacing:.18em;color:rgb(${INK}/.66)}
.pre-step{margin-top:.62em;padding-left:.22em;font-size:max(.78em,12px);line-height:1.3;font-weight:500;letter-spacing:.22em;text-transform:uppercase;white-space:nowrap;color:rgb(255 214 170)}
.pre-again{visibility:hidden;margin:.3em 0 -1.55em;font-size:max(.82em,12px);line-height:1.25;white-space:nowrap;color:rgb(${INK}/.86)}
.pre[data-again] .pre-again{visibility:visible}
.pre-top{margin-top:1.5em}
.pre-head{font-size:var(--h);line-height:1.12;font-weight:300;letter-spacing:-.012em;white-space:nowrap}
.pre-body{margin-top:.5em;font-weight:400;color:rgb(${INK}/.86);text-wrap:balance}
.pre-body span{display:block;line-height:1.36;text-wrap:balance}
.pre-thanks{margin-top:.4em;font-weight:400;color:rgb(${INK}/.86)}
.pre[data-pre=out] .pre-veil,.pre[data-pre=out] .pre-ring,.pre[data-pre=out] .pre-col{opacity:0}
.pre[data-pre=out] .pre-col{transform:translateY(.6em)}
html[data-cannot] .pre-col{opacity:0}
@container side not ${BESIDE}{
@container air (min-height:2.2em){
.pre-side>*{--u:clamp(12px,min(var(--fh)/12.9,(var(--fh) - 23.1px)/11.4),var(--wu));--h:min(1.76em,(var(--ah) - .21em)/1.46);--dc:6.7}
.pre-veil{background:${OVER},${UNDER}}
.pre-top{position:absolute;left:0;right:0;top:0;height:calc(var(--ah) - .21em);margin:0;display:grid;place-content:center}
.pre-say{margin-top:1.5em}
.pre-body{margin:0}
.pre-body span{line-height:1.46}
.pre-thanks{margin-top:.8em}
}
@container air (min-height:5.8em){
.pre-side>*{--h:min(2.226em,(var(--ah) - .21em)/2.6)}
.pre-head{white-space:normal}
}
@container floor (max-height:12.89em){
@container air (min-height:7.4em){
.pre-side>*{--u:clamp(12px,min(var(--ah)/7,var(--fh)/7.8),var(--wu));--h:1.76em}
.pre-top{top:calc((var(--ah) - 6.6em)/2);height:auto;display:block}
.pre-head{white-space:nowrap}
.pre-say{display:contents}
.pre-body{position:absolute;left:0;right:0;top:calc((var(--ah) - 6.6em)/2 + 2.5em)}
.pre-body span{line-height:1.36}
.pre-thanks{margin-top:1.5em}
}
}
@container floor ${COLS}{
.pre-side>*{--u:clamp(12px,min(var(--fw)/46,(var(--fw) - 304px)/26,var(--fh)/var(--dc,9.2)),var(--wu))}
.pre-col{display:grid;grid-template-columns:max(20em,304px) 23em;place-content:start center;column-gap:3em;row-gap:.55em}
.pre-top{grid-column:1/span 2;margin:0;padding-top:.3em}
.pre-read{grid-column:1;grid-row:2;align-self:center;padding:0}
.pre-again{margin:.3em 0 0}
.pre-say{grid-column:2;grid-row:2;margin:0;text-align:left}
}
@container floor (max-height:179.4px) and (not ${COLS}){
@container air (max-height:2.19em){
.pre-side>*{--u:clamp(12px,min(var(--fw)/25.4,var(--fh)/8),var(--wu));--h:1.25em}
.pre-col{line-height:1.2}
.pre-read{padding-top:.13em}
.pre-num{margin-top:.23em;font-size:clamp(1.6em,(var(--fh) - 28.8px - 5.3em)/1.25,2.5em)}
.pre-step,.pre-again,.pre-top,.pre-body,.pre-thanks{margin:0;line-height:1.2}
.pre-say{display:grid;grid-template-columns:11.6em 12.1em}
.pre-body{display:contents}
.pre-body span{line-height:1.2}
.pre-body>span:first-child{grid-row:1/span 2}
@container side (min-width:42px){
.pre-veil{background:${BANDS},${UNDER}}
.pre-num{${POCKET};left:0;font-size:min(2.5em,var(--sw)/1.67)}
.pre-num b{min-width:0}
.pre-num span{margin:0;line-height:1.2}
}
@container floor (max-height:89.98px){
.pre-body{display:none}
.pre-say{display:block}
@container side (max-width:87.98px){
@container floor (max-height:62.78px){
.pre-again{display:none}
}
}
@container side (min-width:88px){
.pre-top{position:absolute;right:0;bottom:calc(var(--fh) + var(--m));width:var(--sw)}
.pre-head{font-size:clamp(12px,var(--sw)/7.3,1.25em);white-space:normal}
}
}
}
}
}
@container side ${BESIDE} and (max-width:341.98px){
.pre-side>*{--u:clamp(12px,min(var(--sw)/14.3,var(--gr)*.074),18px);--h:min(var(--sw)/8.53,2.3em);--cw:max(var(--sw)*.92,min(var(--sw),10em));--hl:var(--gy)}
.pre-veil{background:${BANDS},${UNDER}}
.pre-col{display:block;padding:0}
.pre-top,.pre-say{position:absolute;width:var(--cw);margin:0;text-align:left;text-wrap:balance}
.pre-top{left:calc(var(--sw) - var(--cw));top:max(0px,min(var(--gy),var(--hl)) - var(--m) - var(--h)*1.2825)}
.pre-head{white-space:normal}
.pre-say{right:0;top:0;height:calc(var(--gy)*2 - var(--m)*2);display:grid;align-content:safe center}
.pre-read{position:absolute;left:0;right:0;top:var(--gb);padding-top:.56em;font-size:clamp(12px,min((var(--fh) - 33px)/3.1,var(--fh)/5.3),var(--u))}
.pre-step{margin-top:.3em;line-height:1.2}
.pre-again{margin:0;line-height:1.2}
@container floor (max-height:70.98px){
.pre-side>*{--hl:calc(var(--gb) - 60px - var(--h)*1.2825)}
.pre-read{padding-top:.13em;font-size:12px}
.pre-num{${POCKET};left:calc(var(--sw) - var(--cw));align-items:flex-start}
.pre-num b{min-width:0}
.pre-num span{margin:0;line-height:1.2}
.pre-step{margin:0}
}
}
@container side ${BESIDE} and (min-width:342px){
.pre-side>*{--sr:calc(var(--gx) - var(--ring));--e:max(var(--sr)*.12,env(safe-area-inset-left));--u:clamp(clamp(13px,var(--gx)*.025,16px),min(var(--sr)*.0405,var(--gr)*.074),21px);--h:clamp(17px,var(--sr)*.0857,2.3em)}
.pre-veil{background:${SIDES}}
.pre-col{left:calc(var(--e) - var(--m));top:calc(0px - var(--m));width:calc(var(--fw) + var(--m)*2 - var(--e)*2);height:max(var(--gy)*2,300px);padding:0;display:grid;grid:auto-flow dense/repeat(2,calc(var(--sr)*.8));place-content:center space-between;text-align:left;text-wrap:balance}
.pre-read,.pre-say{display:contents}
.pre-num,.pre-step,.pre-again{grid-column:2;text-align:end}
.pre-num{place-self:end;padding:0}
.pre-num span{font-size:.4em}
.pre-step{margin-left:calc(var(--m) - var(--sr)*.08);padding:0;font-size:min(1em,(var(--sr)*.88 - var(--m) - var(--u)*.21)/20.5);letter-spacing:.08em}
.pre-step,.pre-again{grid-row:2;align-self:start}
.pre-again{margin:2.64em 0 0}
.pre-top{margin:0}
.pre-head{white-space:normal}
.pre-thanks{margin-top:.3em}
}
@media (prefers-reduced-motion:reduce){
.pre-veil,.pre-ring,.pre-col,.pre-half>i,.pre-tip{transition:none}
.pre-tip>i{animation:none;opacity:1}
.pre-run{animation:none;opacity:0}
}
`

/**
 * THE NOTICE of a page that stays on its still (src/ui/cannot.ts): a browser that cannot draw the globe, or a globe that
 * stopped drawing. ITS LOOK IS DEFINED HERE, ONCE. The build writes this sheet into the head of every page, directly
 * behind the loader's (vite.config.ts), and nothing takes it out: it is there when the loader and the loader's sheet
 * have gone. Whoever shows the notice makes its nodes and gives them these names, and nothing else: no style of its
 * own, no module of the page. The nodes are
 *
 *   p.says (.says-lost for a globe that stopped; .says-wait where the loader stands; role=status unless a status
 *           node of the page says the words)
 *     span.says-words > one span for each sentence, a space between them
 *     button.says-again[type=button] with the one word of the page's copy, for a globe that stopped: it loads the
 *           page again
 *
 * WHERE IT LIES. On the floor under the globe, at every window: from the row the base ends at (`--gb`, which the
 * page's first script sets on the root element with the still, index.html `place`) and the clear margin under it, down
 * to the window's lower edge and across its width. Never on the glass, the base or the icicles. The words stand in the
 * middle of that floor, and lower where the floor is high. The floor carries a shade of the notice's own that is none
 * at its upper edge and deepens under it: the ground under the words is dark and plain, whatever the floor mirrors
 * there, and no shade lies over the base. Where no script has set the row, the sheet takes the loader's first values
 * for it, held by the page's width.
 * HOW LARGE. The words are set in the loader's ink at the page's size, 17px to 21px, and are never smaller than the
 * loader's text at the same window. Where the floor is high they grow with the page's width (`--g`), so that an
 * upright page reads as a phone does: 0.044 of the width at the most, and of the floor's height 0.129, so that two
 * lines and the button hold in it, or 0.15 where the floor is so wide that the words of a globe that stopped stand on
 * one line. Each of these four bounds is at least the loader's own for its text under the globe (`--wu`, and the
 * shares of `--fh` and `--fw` in its plans), which is how the notice is never the smaller of the two there. The floor
 * bounds the words: three lines of them hold in its height, or two where the longer sentence stands on one line, and
 * no letter is smaller than 12px; on the lowest floors the lines stand closer. On a floor that is higher than
 * `SAYS_ROW` names, a line of the words is `SAYS_MEASURE` em long at the most: the longer notice then stands a sentence
 * to a line where the width holds its second sentence, and is no single line across a wide page. A browser that does
 * not know the units of a container's size keeps the words at the page's size and the button at the pill's own: `--g`
 * is 0 there, and every rule that reads the floor's size is one it passes over.
 * A GLOBE THAT STOPPED has its button under its words where the floor holds both with air around them. On a lower
 * floor (`SAYS_ROW`) the button stands beside the words: the words in one line where the width holds it (`SAYS_LINE`),
 * else in two, a sentence each, and so small at the least that the longer sentence stands beside the button.
 * THE BUTTON is the Shake pill's kin (src/ui/ui.module.css): the same glass, ring, height and spaced capitals, 46px
 * high at the least; under the words it grows with them.
 * WHEN IT COMES. Where the loader stands, its words go first: the page's mark (`data-cannot`) takes them out by the
 * column's own fade (the loader's sheet, above), and the notice waits that long and a little more. Both are rules of
 * the sheets and start in the same frame: nothing hangs on a script, a timer or the animation interface. A visitor
 * who asked for less motion has both at once. Where no loader stands the notice is there at once.
 */
export const SAYS = { sheet: 'says-css', line: 'says', lost: 'says-lost', wait: 'says-wait', words: 'says-words', again: 'says-again' } as const
/** How long the notice takes to come, and how long it waits first where the loader's words must go. */
export const SAYS_MS = { come: 520, wait: WORDS_GO_MS + 20 } as const
const SAYS_FACE = "'Jost',ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif"
/**
 * The floor's height under which a globe that stopped has its button beside its words and not under them, and the
 * width from which those words are one line there.
 */
const SAYS_ROW = '(max-height:148px)'
/** The longest line of the words on a floor higher than that, in em of their size: the longer notice's second sentence is 25.1 em in the face. */
const SAYS_MEASURE = 34
const SAYS_LINE = '(min-width:calc(27.6em + 124px))'
export const SAYS_CSS = `
.${SAYS.line}{position:absolute;inset:calc(var(--gb,calc(36vh + min(49.6vh,64vw))) + ${MARGIN.px}px) 0 0;box-sizing:border-box;margin:0;padding:0 max(20px,env(safe-area-inset-right)) max(${MARGIN.px}px,env(safe-area-inset-bottom)) max(20px,env(safe-area-inset-left));container:says/size;display:flex;flex-flow:row wrap;place-content:center;align-items:center;column-gap:14px;background:linear-gradient(rgb(${SHADE}/0),rgb(${SHADE}/.7) 32%,rgb(${SHADE}/.9));font:400 clamp(17px,min(2.5vh,4.4vw),21px)/1.46 ${SAYS_FACE};text-align:center;color:rgb(${INK}/.86);-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;-webkit-text-size-adjust:100%;text-size-adjust:100%;pointer-events:none;--g:0px}
@supports (height:1cqh){.${SAYS.line}{--g:min(4.4vw,max(12.9cqh,min(15cqh,100cqw/25.5)))}}
.${SAYS.wait}{animation:says-in ${SAYS_MS.come}ms ease ${SAYS_MS.wait}ms both}
@keyframes says-in{from{opacity:0}}
.${SAYS.line}::before{content:'';flex:0 0 100%;height:clamp(0px,(100cqh - 120px)*.3,min(16cqh,50cqh - var(--g)*3.1))}
.${SAYS.words}{flex:0 0 100%;font-size:clamp(12px,max(22.8cqh,min(34.2cqh,100cqw/28.5)),max(1em,var(--g)));text-wrap:balance}
.${SAYS.lost} .${SAYS.words}{font-size:max(1em,var(--g))}
.${SAYS.words} span{display:inline-block}
.${SAYS.again}{flex:none;height:max(46px,3.83em);margin:max(10px,var(--g)*.5) 0 0;padding:0 1.83em 0 2.07em;border:0;border-radius:999px;background:rgb(24 18 14/.46);-webkit-backdrop-filter:blur(14px) saturate(1.25);backdrop-filter:blur(14px) saturate(1.25);box-shadow:inset 0 0 0 1px rgb(255 235 208/.17),inset 0 1px 0 0 rgb(255 235 208/.1),0 10px 26px -14px rgb(8 6 5/.85);color:rgb(244 234 220/.92);font:500 max(12px,var(--g)*.7)/1 ${SAYS_FACE};letter-spacing:.24em;text-transform:uppercase;white-space:nowrap;cursor:pointer;pointer-events:auto;touch-action:manipulation;-webkit-tap-highlight-color:transparent;outline:0;transition:background-color .25s ease,color .25s ease,transform .16s cubic-bezier(.2,.7,.2,1)}
.${SAYS.again}:focus-visible{outline:2px solid rgb(${INK}/.96);outline-offset:3px}
.${SAYS.again}:active{transform:scale(.97);background:rgb(24 18 14/.62);color:rgb(${INK})}
@media (hover:hover){.${SAYS.again}:hover{background:rgb(24 18 14/.56);color:rgb(${INK})}}
@container says (max-height:54px){
.${SAYS.words}{margin-top:2px;line-height:1.25}
}
@container says not ${SAYS_ROW}{
.${SAYS.words}{box-sizing:border-box;padding:0 max(0px,50% - ${SAYS_MEASURE / 2}em)}
}
@container says ${SAYS_ROW}{
.${SAYS.lost} .${SAYS.words}{flex:0 1 auto;width:min-content;max-width:calc(100% - 124px);font-size:clamp(12px,min(34.2cqh,(100cqw - 108px)/13.7),1em)}
.${SAYS.lost} .${SAYS.words} span{white-space:nowrap}
.${SAYS.again}{margin-top:0;font-size:12px}
}
@container says ${SAYS_ROW} and ${SAYS_LINE}{
.${SAYS.lost} .${SAYS.words}{width:auto}
}
@container says ${SAYS_ROW} and (max-width:430px){
.${SAYS.lost} .${SAYS.words}{max-width:calc(100% - 108px)}
.${SAYS.again}{padding:0 1.17em 0 1.41em}
}
@media (prefers-reduced-motion:reduce){.${SAYS.wait}{animation:none}.${SAYS.again}{transition:none}}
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
      {
        // Three boxes that carry no look of their own: each is as large as a room round the globe, so that the sheet can
        // ask how much room there is. The first is the floor under the foot row, the second the room over the arc, the
        // third the room beside the arc and the base. What is seen stands in the third and is placed from the window's
        // upper left corner, a margin in.
        tag: 'div',
        name: 'pre-fit',
        parts: [
          {
            tag: 'div',
            name: 'pre-air',
            parts: [
              {
                tag: 'div',
                name: 'pre-side',
                parts: [
                  { tag: 'div', name: 'pre-veil' },
                  {
                    tag: 'div',
                    name: 'pre-col',
                    parts: [
                      {
                        // The live reading of the wait: the number, the step at work and the line of a second load.
                        tag: 'div',
                        name: 'pre-read',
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
                        ],
                      },
                      {
                        tag: 'div',
                        name: 'pre-top',
                        parts: [{ tag: 'p', name: 'pre-head', text: headline(words.head) }],
                      },
                      {
                        tag: 'div',
                        name: 'pre-say',
                        parts: [
                          {
                            // Each sentence is a node of its own. A sentence of two phrases carries each as a node in it: a page
                            // sets each phrase on lines of its own, balanced where the column is narrower than the phrase. The
                            // letters are those of the sentence; each phrase is bound as a sentence is (`bound`).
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
                  },
                  {
                    // The arc, which a reader is told of as a bar. It carries the loader's name: the name itself is not shown.
                    tag: 'div',
                    name: 'pre-ring',
                    id: ID.ring,
                    attrs: { role: 'progressbar', 'aria-label': words.name, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0', 'aria-valuetext': valueText(0) },
                    parts: [
                      { tag: 'i', name: 'pre-track' },
                      { tag: 'i', name: 'pre-run', parts: [{ tag: 'i' }] },
                      { tag: 'i', name: 'pre-half pre-ha', parts: [{ tag: 'i', id: ID.a }] },
                      { tag: 'i', name: 'pre-half pre-hb', parts: [{ tag: 'i', id: ID.b }] },
                      { tag: 'i', name: 'pre-tip', id: ID.tip, parts: [{ tag: 'i' }] },
                    ],
                  },
                ],
              },
            ],
          },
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
