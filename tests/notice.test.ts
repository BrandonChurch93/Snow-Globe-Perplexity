import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { loadConfigFromFile } from 'vite'
import { copy } from '../src/copy'
import { dropLoader } from '../src/loader/host'
import { CSS as PRE_CSS, html as loaderHtml, ID, MARGIN, SAYS, SAYS_CSS, SAYS_MS, WORDS_GO_MS } from '../src/loader/look'
import { showCannot } from '../src/ui/cannot'
import { engineHash } from '../tools/lib/hashes.mjs'

/**
 * THE NOTICE of a page that stays on its still (Order 694, N1 to N4): a browser that cannot draw the globe, or a globe
 * that stopped drawing. Its look is one sheet, defined once (src/loader/look.ts, `SAYS_CSS`), which the build writes
 * into the head of every page; whoever shows the notice makes its nodes and names them (src/ui/cannot.ts).
 *
 * What a visitor sees of it is measured in a real browser on the page that is built, by
 * `node tools/loaderfit.mjs --part=notice`: its rows are named here beside each property they hold. This file holds
 * what stands in the text: the names, the sheet's place in the page, its fallbacks, the row the page's first script
 * keeps on the root element, the wait, the button and the bytes.
 */

const read = (file: string): string => readFileSync(file, 'utf8')

/** A node as the notice's module needs it. It has no style at all: a module that gave a node a style of its own would throw here. */
class Part {
  kids: (Part | string)[] = []
  textContent = ''
  className = ''
  attrs: Record<string, string> = {}
  onclick: (() => void) | null = null
  constructor(readonly tag: string) {}
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value
  }
  append(...parts: (Part | string)[]): void {
    this.kids.push(...parts)
  }
  replaceChildren(...parts: (Part | string)[]): void {
    this.kids = parts
  }
}
type Shape = string | [string, string, Record<string, string>, string | Shape[]]
const shape = (n: Part | string): Shape => (typeof n === 'string' ? n : [n.tag, n.className, n.attrs, n.kids.length ? n.kids.map(shape) : n.textContent])

/** The notice shown in a page; `pre` is the loader's node in it, or none. */
function show(which: 'cannot' | 'lost', pre: { hidden: boolean } | null = null): { root: Part; line: Part; made: Part[]; mark: Record<string, string>; atMark: string[][]; asked: string[] } {
  const made: Part[] = []
  const asked: string[] = []
  const root = new Part('div')
  root.append('Shake', 'Sound')
  const mark: Record<string, string> = {}
  // What stands in the interface at the moment the page is marked.
  const atMark: string[][] = []
  const dataset = new Proxy(mark, {
    set: (to, key, value: string) => {
      atMark.push(root.kids.map((k) => (typeof k === 'string' ? k : k.className)))
      to[String(key)] = value
      return true
    },
  })
  vi.stubGlobal('document', { createElement: (tag: string) => (made.push(new Part(tag)), made.at(-1)), documentElement: { dataset }, getElementById: (id: string) => (asked.push(id), pre) })
  try {
    const line = showCannot(root as unknown as HTMLElement, which) as unknown as Part
    return { root, line, made, mark, atMark, asked }
  } finally {
    vi.unstubAllGlobals()
  }
}

/** The one rule of the notice's sheet for a selector, before the blocks that ask the floor for its size, as its declarations. */
function rule(selector: string): string {
  const rules = SAYS_CSS.slice(0, SAYS_CSS.indexOf('\n@container')).split('\n').filter((r) => r.startsWith(`${selector}{`) && r.endsWith('}'))
  expect(rules, selector).toHaveLength(1)
  return rules[0]!.slice(selector.length + 1, -1)
}

/** Where the two sheets stand in a page's text. The loader's sheet holds a `<` of its own, so each is read to its end mark. */
function sheets(text: string): { notices: number; loaders: number; inHead: boolean; behindLoaders: boolean; text: string } {
  const open = { pre: `<style id="${ID.sheet}">`, says: `<style id="${SAYS.sheet}">` }
  const end = '</style>'
  const pre = text.indexOf(open.pre)
  const says = text.indexOf(open.says)
  return {
    notices: text.split(`id="${SAYS.sheet}"`).length - 1,
    loaders: text.split(`id="${ID.sheet}"`).length - 1,
    inHead: says > 0 && says < text.indexOf('</head>'),
    behindLoaders: pre > 0 && says === text.indexOf(end, pre) + end.length,
    text: says < 0 ? '' : text.slice(says + open.says.length, text.indexOf(end, says)),
  }
}

const distPage = 'dist/index.html'
const builtOfThisSource = existsSync(distPage) && existsSync('dist/build.json') && (JSON.parse(read('dist/build.json')) as { engineHash?: string }).engineHash === engineHash()

describe('the notice has one look, defined once: a sheet of its own in the head of every page (Order 694, N4)', () => {
  /** index.html as the build writes it: the page's own plugin, asked as the build asks it. */
  let written = ''
  beforeAll(async () => {
    const own = (await loadConfigFromFile({ command: 'build', mode: 'production' }, 'vite.config.ts'))!.config
    const plugins = (own.plugins ?? []) as unknown as { name?: string; transformIndexHtml?: (html: string) => string }[]
    const page = plugins.find((p) => p?.name === 'showcase-page')
    written = page!.transformIndexHtml!(read('index.html'))
  }, 120000)

  it('gives its nodes the names of the sheet and nothing else', () => {
    const module = read('src/ui/cannot.ts')
    // The module keeps the names itself, since it may read nothing but the page's copy (tests/context-lost.test.ts):
    // they are held here against the sheet's own.
    const own = /^const SAYS = \{([^}]*)\} as const$/m.exec(module)?.[1] ?? ''
    const names = Object.fromEntries([...own.matchAll(/(\w+): '([^']*)'/g)].map((m) => [m[1], m[2]]))
    const { sheet, ...nodes } = SAYS
    expect(names).toEqual(nodes)
    expect(/^const LOADER = '([^']*)'$/m.exec(module)?.[1]).toBe(ID.root)
    // Every name the sheet styles is one of them; it styles nothing by an id, and none of the loader's nodes.
    expect(new Set([...SAYS_CSS.matchAll(/\.(says[\w-]*)/g)].map((m) => m[1]))).toEqual(new Set(Object.values(nodes)))
    expect(SAYS_CSS).not.toMatch(/#|\.pre\b/)
    expect(sheet).not.toBe(ID.sheet)
    // No node gets a style of its own, and the module times and animates nothing: the look and the wait are the sheet's.
    for (const word of ['.style', 'cssText', '.animate(', 'setTimeout', 'setInterval', 'requestAnimationFrame']) expect(module, word).not.toContain(word)
  })

  it('makes a line, its words and a part for each sentence, in either words', () => {
    const cannot = show('cannot')
    expect(shape(cannot.line)).toEqual([
      'p',
      'says',
      { role: 'status' },
      [['span', 'says-words', {}, [['span', '', {}, 'This browser cannot draw the globe.'], ' ', ['span', '', {}, 'Please open it in a current Chrome, Safari, Firefox or Edge.']]]],
    ])
    // The line is the one thing in the interface, and the page is marked.
    expect([cannot.root.kids, cannot.mark]).toEqual([[cannot.line], { cannot: '1' }])
    const lost = show('lost')
    expect(shape(lost.line)).toEqual([
      'p',
      'says says-lost',
      { role: 'status' },
      [
        ['span', 'says-words', {}, [['span', '', {}, 'The globe stopped drawing.'], ' ', ['span', '', {}, 'Reload the page to try again.']]],
        ['button', 'says-again', { type: 'button' }, 'Reload'],
      ],
    ])
    expect([lost.root.kids, lost.mark]).toEqual([[lost.line], { cannot: '1' }])
  })

  it('is written into the head by the build: once, directly behind the loader’s sheet', () => {
    // The page's source has the one place for both sheets, in its head; the build fills it.
    const source = read('index.html')
    expect(source.split('<!--pre:css-->').length).toBe(2)
    expect(source.indexOf('<!--pre:css-->')).toBeLessThan(source.indexOf('</head>'))
    expect(source).not.toContain(SAYS.sheet)
    expect(sheets(written)).toEqual({ notices: 1, loaders: 1, inHead: true, behindLoaders: true, text: SAYS_CSS.trim() })
    // Two lines of the build's file do it: the last of its imports, and what it writes at the place of the loader's sheet.
    const config = read('vite.config.ts').split('\n')
    const imports = config.filter((l) => l.startsWith('import '))
    expect(imports.at(-1)).toBe("import { SAYS_CSS } from './src/loader/look.ts'")
    expect(config[5]).toBe("import { CSS as PRE_CSS, FACE as PRE_FACE, html as preNodes } from './src/loader/look.ts'")
    const writes = config.filter((l) => l.includes(`<style id="${SAYS.sheet}">`))
    expect(writes).toHaveLength(1)
    expect(writes[0]!.startsWith(`  return \`<style id="${ID.sheet}">@font-face{`)).toBe(true)
    expect(writes[0]!.endsWith(`\${PRE_CSS.trim()}</style><style id="${SAYS.sheet}">\${SAYS_CSS.trim()}</style>\``)).toBe(true)
    // What the build writes for the loader's nodes holds no sheet and no part of the notice: a style element stands in the head.
    expect(loaderHtml()).not.toMatch(/<style|says/)
  })

  it.skipIf(!builtOfThisSource)('stands the same way in the page that is built, where the workspace has one built of this source', () => {
    expect(sheets(read(distPage))).toEqual({ notices: 1, loaders: 1, inHead: true, behindLoaders: true, text: SAYS_CSS.trim() })
  })

  it('is still there when the loader has gone', () => {
    // A page whose loader is taken out because nothing takes it over (src/loader/host.ts): the loader's nodes and the
    // loader's sheet go, by their ids, and nothing else.
    const there = new Set<string>([ID.root, ID.sheet, SAYS.sheet])
    const asked: string[] = []
    dropLoader({ getElementById: (id: string) => (asked.push(id), there.has(id) ? { remove: () => there.delete(id) } : null) } as unknown as Document)
    expect([asked, [...there]]).toEqual([[ID.root, ID.sheet], [SAYS.sheet]])
    // The loader at its own end takes out its nodes and the sheet it found by the loader's id (src/loader/index.ts).
    const loader = read('src/loader/index.ts')
    expect(loader).toMatch(/\n {2}let style = look\.sheet\n/)
    expect(loader).toMatch(/\n {4}const gone = \(\): void => \{\n {6}look\.root\.remove\(\)\n {6}style\?\.remove\(\)\n {4}\}\n/)
    expect(read('src/loader/look.ts')).toContain('sheet: get(ID.sheet) }')
    // Nothing under src names the notice's sheet by its id but the file that defines it: so nothing can take it out.
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)]))
    expect(files('src').filter((f) => /\.(ts|css|html)$/.test(f) && read(f).includes(SAYS.sheet))).toEqual([join('src', 'loader', 'look.ts')])
    // In a real browser, on the page that is built: every row COMES of `node tools/loaderfit.mjs --part=notice` reads
    // the sheet while the loader stands (behind the loader's) and after it has gone (once, in the head), and every
    // row NOTICE fails where it is not once in the head.
  })

  it('reads no custom property that has no value where the page’s first script never ran', () => {
    const line = rule(`.${SAYS.line}`)
    // What the sheet sets itself, in the rule of the line.
    const own = new Set([...line.matchAll(/(?:^|;)(--[\w-]+):/g)].map((m) => m[1]))
    expect([...own]).toEqual(['--g'])
    const reads = [...SAYS_CSS.matchAll(/var\((--[\w-]+)(,?)/g)].map((m) => ({ name: m[1]!, fallback: m[2] === ',' }))
    expect(new Set(reads.map((r) => r.name))).toEqual(new Set(['--gb', '--g']))
    for (const r of reads) expect(r.fallback || own.has(r.name), r.name).toBe(true)
    // The row the base ends at has the loader's first values for it as its fallback: the glass's middle row and 1.6 of
    // its radius, as the loader's sheet has them before the script speaks; on an upright page the radius's part is
    // held at 0.64 of the width, so that the line stays inside the window.
    const first = /--gy:(\d+)vh;--gr:(\d+)vh;--gb:calc\(var\(--gy\) \+ var\(--gr\)\*([\d.]+)\)/.exec(PRE_CSS)
    expect(first).not.toBeNull()
    const [gy, gr, foot] = first!.slice(1).map(Number) as [number, number, number]
    const fallback = `calc(${gy}vh + min(${Math.round(gr * foot * 10) / 10}vh,64vw))`
    expect(fallback).toBe('calc(36vh + min(49.6vh,64vw))')
    expect(line).toContain(`inset:calc(var(--gb,${fallback}) + ${MARGIN.px}px) 0 0;`)
  })

  it('lies under the row the page’s first script keeps on the root element, with the still and at every resize', () => {
    const source = read('index.html')
    const at = source.indexOf('function place(globe, again) {')
    expect(at).toBeGreaterThan(0)
    const place = source
      .slice(at, source.indexOf('\n        }\n', at))
      .split('\n')
      .map((l) => l.trim())
    const row = "g.cy + ((s[7] - s[3]) * g.r) / s[4]"
    const told = place.indexOf('if (!s) return')
    // The loader is told the row in the line before; the root element is told the same row right behind it, and it
    // stays there when the loader has gone.
    expect(place[told - 1]).toContain(`(s ? ';--gb:' + (${row}) + 'px' : '')`)
    expect(place[told + 1]!.startsWith('// ')).toBe(true)
    expect(place[told + 2]).toBe(`if (document.documentElement) document.documentElement.style.setProperty('--gb', ${row} + 'px')`)
    // A window that changes shape has the still laid again, and with it the row.
    expect(source).toMatch(/\n {8}function resized\(\) \{\n {10}exact = null\n {10}place\(null, true\)\n/)
    // In a real browser, on the page that is built: "root's row" in every row NOTICE of
    // `node tools/loaderfit.mjs --part=notice`, held against the row the loader is told at the same window and against
    // the end of the base as the picture shows it; the rows "by resizing, the loader gone" are one page led through
    // 316 windows after its loader went.
  })

  it('comes when the loader’s words have gone, by the two sheets and the page’s mark alone', () => {
    // The page's mark takes the loader's words out by the column's own fade.
    expect(PRE_CSS).toContain('\nhtml[data-cannot] .pre-col{opacity:0}\n')
    expect(Number(/\n\.pre-col\{[^}]*[;{]transition:opacity (\d+)ms ease[,;}]/.exec(PRE_CSS)?.[1])).toBe(WORDS_GO_MS)
    // The notice waits as long as that fade and a little more, and is not seen while it waits: its first frame holds
    // through the wait (`both`).
    expect([SAYS_MS.wait > WORDS_GO_MS, SAYS_MS.wait - WORDS_GO_MS <= 40]).toEqual([true, true])
    expect(SAYS_CSS).toContain(`\n.${SAYS.wait}{animation:says-in ${SAYS_MS.come}ms ease ${SAYS_MS.wait}ms both}\n@keyframes says-in{from{opacity:0}}\n`)
    // A visitor who asked for less motion has the loader's words gone at once and the notice there at once.
    expect(PRE_CSS).toMatch(/\n@media \(prefers-reduced-motion:reduce\)\{\n\.pre-veil,\.pre-ring,\.pre-col,[^{]*\{transition:none\}/)
    expect(SAYS_CSS).toContain(`\n@media (prefers-reduced-motion:reduce){.${SAYS.wait}{animation:none}`)
    // It waits only where the loader's nodes are in the page and shown, and it asks for them by their id.
    const waits = (pre: { hidden: boolean } | null): [string, string[]] => {
      const { line, asked } = show('cannot', pre)
      return [line.className, asked]
    }
    expect([waits(null), waits({ hidden: true }), waits({ hidden: false })]).toEqual([
      ['says', [ID.root]],
      ['says', [ID.root]],
      ['says says-wait', [ID.root]],
    ])
    // The line is in the page, with its wait, at the moment the page is marked: both rules start in one frame.
    for (const which of ['cannot', 'lost'] as const) {
      const { line, atMark } = show(which, { hidden: false })
      expect(atMark).toEqual([[line.className]])
      expect(line.className.split(' ').at(-1)).toBe(SAYS.wait)
    }
    // In a real browser, on the page that is built: the rows COMES of `node tools/loaderfit.mjs --part=notice` count,
    // frame by frame, the frames in which the loader's words and the notice were both seen (0), at four windows, as
    // the browser is, with the animation interface taken away, and where the visitor's system asks for less motion.
  })

  it('adds to the page what is counted here: both sheets, the loader’s nodes and the face', () => {
    // The face is by far the most of it (tests/loader.test.ts holds the loader's part). Each bar stands close above
    // what is measured: the loader's sheet 12,221 bytes, the notice's 3,087, the nodes 1,207, the face 35,436.
    const face = Math.ceil(statSync('public/fonts/jost-latin-wght-normal.woff2').size / 3) * 4
    const [loader, notice, nodes] = [PRE_CSS, SAYS_CSS, loaderHtml()].map((text) => Buffer.byteLength(text)) as [number, number, number]
    expect(notice).toBeLessThan(3150)
    expect(loader + notice + nodes + face).toBeLessThan(52000)
  })
})

describe('a globe that stopped has one button, which loads the page again (Order 694, N2)', () => {
  const again = (): string => rule(`.${SAYS.again}`)

  it('stands behind the words of a globe that stopped, and a browser that cannot draw has none', () => {
    const lost = show('lost')
    const buttons = lost.made.filter((n) => n.tag === 'button')
    expect(buttons.map((b) => [b.className, b.attrs, b.textContent, b.kids])).toEqual([[SAYS.again, { type: 'button' }, 'Reload', []]])
    expect(lost.line.kids.at(-1)).toBe(buttons[0])
    expect(show('cannot').made.filter((n) => n.tag === 'button' || n.onclick !== null)).toEqual([])
  })

  it('says the one word of the page’s copy, which stands directly under the words of a globe that stopped', () => {
    expect(copy.reload).toBe('Reload')
    const lines = read('src/copy.ts').split('\n')
    const lost = lines.findIndex((l) => l.startsWith("  lost: '"))
    expect(lost).toBeGreaterThan(0)
    expect(lines[lost + 1]).toBe("  reload: 'Reload',")
    // The module reads it there and writes it nowhere itself.
    expect(read('src/ui/cannot.ts')).not.toMatch(/['"`]Reload['"`]/)
  })

  it('loads the page again at a press', () => {
    // Making the button loads nothing: the page has no `location` at all while it is made here.
    const button = show('lost').made.find((n) => n.tag === 'button')!
    const reload = vi.fn()
    vi.stubGlobal('location', { reload })
    try {
      button.onclick!()
      expect(reload).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
    }
    // It is a button element: the keyboard reaches it, and Enter and the space bar press it. In a real browser, on the
    // page that is built: "button: Tab true, ring 2px, Enter loads again true, click true" in the rows COMES of
    // `node tools/loaderfit.mjs --part=notice` for a globe that stopped, at four windows.
  })

  it('is 46px high at the least, as the pill is: never under the 44px a finger needs, and it takes the press the line lets through', () => {
    expect(Number(/(?:^|;)height:max\((\d+)px,[\d.]+em\)(?:;|$)/.exec(again())?.[1])).toBe(46)
    // No other rule of the sheet gives it a height.
    expect([...SAYS_CSS.matchAll(/\.says-again[^{]*\{[^}]*\}/g)].filter((r) => /[{;](?:min-|max-)?height:/.test(r[0]))).toHaveLength(1)
    expect(rule(`.${SAYS.line}`)).toContain(';pointer-events:none;')
    expect(again()).toContain(';pointer-events:auto;')
    // In a real browser, on the page that is built: "button N high" in every row NOTICE of a globe that stopped, and
    // "leastButton" in the sum of `node tools/loaderfit.mjs --part=notice`.
  })

  it('is the Shake pill’s kin: the same glass, ring, shadow, ink and spaced capitals, and the same answers to a press, a pointer and the keyboard', () => {
    const css = read('src/ui/ui.module.css')
    const block = (start: string): string => {
      const at = css.indexOf(start)
      expect(at, start).toBeGreaterThan(0)
      return css.slice(at + start.length, css.indexOf('}', at))
    }
    const ui = block('\n.ui {')
    const tokens = Object.fromEntries([...ui.matchAll(/\n {2}(--[\w-]+): ([^;]+);/g)].map((m) => [m[1]!, m[2]!]))
    // The pill's own values as the notice's sheet writes them: the interface's names read out, no space that says nothing.
    const flat = (value: string): string =>
      value
        .replace(/var\((--[\w-]+)\)/g, (all, name: string) => tokens[name] ?? all)
        .replace(/\s*\n\s*/g, '')
        .replace(/ \/ /g, '/')
        .replace(/,\s+/g, ',')
        .replace(/\b0\./g, '.')
    const of = (text: string, property: string): string => flat(new RegExp(`\\n\\s+${property}:\\s*([^;]+);`).exec(text)?.[1] ?? `no ${property}`)
    const alpha = (tint: string): string => String(Math.round((Number(tint) / 255) * 100) / 100).replace(/^0\./, '.')
    const pill = block('\n.shake {')
    const glass = (tint: string): string => `rgb(${tokens['--glass']}/${alpha(tint)})`
    const button = again()
    expect(button.split(';')).toEqual(
      expect.arrayContaining([
        `height:max(${of(pill, 'height')},3.83em)`,
        `border:${of(pill, 'border')}`,
        `border-radius:${of(pill, 'border-radius')}`,
        `background:${glass(of(pill, '--tint'))}`,
        `-webkit-backdrop-filter:${of(pill, '-webkit-backdrop-filter')}`,
        `backdrop-filter:${of(pill, 'backdrop-filter')}`,
        `box-shadow:${of(pill, 'box-shadow')}`,
        `color:${of(pill, 'color')}`,
        `letter-spacing:${of(pill, 'letter-spacing')}`,
        `text-transform:${of(pill, 'text-transform')}`,
        `white-space:${of(pill, 'white-space')}`,
        `cursor:${of(pill, 'cursor')}`,
        `touch-action:${of(pill, 'touch-action')}`,
        `outline:${of(pill, 'outline')}`,
      ]),
    )
    expect([of(pill, 'height'), of(pill, 'border-radius'), of(pill, 'letter-spacing'), of(pill, 'text-transform')]).toEqual(['46px', '999px', '.24em', 'uppercase'])
    // Its letters are the pill's, 12px, weight 500, on one line of their own height; under the words they grow with them.
    expect(button).toMatch(new RegExp(`;font:${of(pill, 'font-weight')} max\\(${of(pill, 'font-size')},var\\(--g\\)\\*\\.7\\)/${of(pill, 'line-height')} 'Jost',`))
    // The spaced capitals leave their space behind the last letter: the left side is that much wider, so the word stands in the middle.
    const [right, left] = /;padding:0 ([\d.]+)em 0 ([\d.]+)em;/.exec(button)!.slice(1).map(Number) as [number, number]
    expect(Math.round((left - right) * 100) / 100).toBe(Number(of(pill, 'letter-spacing').replace('em', '')))
    // What changes under a press, a pointer and the keyboard changes as the pill's does, and as fast.
    for (const part of ['transform .16s cubic-bezier(.2,.7,.2,1)', 'background-color) .25s ease', ',color .25s ease']) expect(of(pill, 'transition'), part).toContain(part)
    expect(button).toContain(';transition:background-color .25s ease,color .25s ease,transform .16s cubic-bezier(.2,.7,.2,1)')
    const pressed = /\n\.shake\[data-press\] \{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule(`.${SAYS.again}:active`)).toBe(`transform:${of(pressed, 'transform')};background:${glass(of(pressed, '--tint'))};color:${of(pressed, 'color')}`)
    // Where a pointer can hover.
    const hovered = /\n {2}\.shake:hover:not\(\[aria-disabled='true'\]\) \{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(SAYS_CSS).toContain(`\n@media (hover:hover){.${SAYS.again}:hover{background:${glass(of(hovered, '--tint'))};color:${of(hovered, 'color')}}}\n`)
    const focused = /\n\.shake:focus-visible,\n\.mark:focus-visible,\n\.sound:focus-visible \{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule(`.${SAYS.again}:focus-visible`)).toBe(`outline:${of(focused, 'outline')};outline-offset:${of(focused, 'outline-offset')}`)
    // A visitor who asked for less motion has the change at once.
    expect(SAYS_CSS).toContain(`.${SAYS.again}{transition:none}}\n`)
  })
})
