import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { copy } from '../src/copy'
import { LEAVE_MS } from '../src/loader/host'
import { GO_MS } from '../src/loader/look'
import { answer } from '../src/ui/answer'
import { showCannot } from '../src/ui/cannot'

/**
 * A script that does not come (Order 693, M4). The page's first script hears an error the browser reports of the
 * page's own module script, and answers it with the page's words over its still. That part of the script is written
 * by the build (vite.config.ts) out of src/ui/answer.ts, where the words and their looks stand a second time. These
 * tests run its text in a page made by hand. They say what the script does with such a page, and they hold the two
 * equal: its words to src/copy.ts, and what it writes to what the page's later script writes (src/ui/cannot.ts).
 * They do not say what a browser reports, lays out or paints: `npm run promises -- --only M4` asks a real browser on
 * the built page.
 */

const root = path.resolve(__dirname, '..')
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
/** Where the build writes it: the last line of the page's first script. */
const PLACE = '/*lost:script*/'
const script = answer(GO_MS)
const main = fs.readFileSync(path.join(root, 'src/main.ts'), 'utf8')
const builtFile = path.join(root, 'dist/index.html')
const built = fs.existsSync(builtFile) ? fs.readFileSync(builtFile, 'utf8') : null

type Kid = Part | string
class Part {
  kids: Kid[] = []
  parentNode: Part | null = null
  textContent = ''
  style = { cssText: '' }
  attrs: Record<string, string> = {}
  dataset: Record<string, string> = {}
  hidden = false
  type = ''
  src = ''
  animated: unknown[][] = []
  constructor(readonly tagName = '') {}
  get firstChild(): Kid | null {
    return this.kids[0] ?? null
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value
  }
  appendChild(kid: Kid): Kid {
    if (typeof kid !== 'string') kid.parentNode = this
    this.kids.push(kid)
    return kid
  }
  removeChild(kid: Kid): Kid {
    if (!this.kids.includes(kid)) throw new Error('NotFoundError: the node to be removed is not a child of this node')
    this.kids = this.kids.filter((k) => k !== kid)
    if (typeof kid !== 'string') kid.parentNode = null
    return kid
  }
  append(...kids: Kid[]): void {
    for (const kid of kids) this.appendChild(kid)
  }
  replaceChildren(...kids: Kid[]): void {
    for (const kid of [...this.kids]) this.removeChild(kid)
    this.append(...kids)
  }
  animate(...how: unknown[]): void {
    this.animated.push(how)
  }
}

/** What was written, without the empty text a script may put before the first sentence: tags, looks, names and words. */
const shape = (p: Kid): unknown =>
  typeof p === 'string' ? p : { tag: p.tagName, look: p.style.cssText, attrs: p.attrs, animated: p.animated, said: p.kids.length ? p.kids.filter((k) => k !== '').map(shape) : p.textContent }

interface Opts {
  /** The loader's nodes: standing (`up`), in the page and never shown (`hidden`), on their way out (`out`), or not in the page. */
  loader?: 'up' | 'hidden' | 'out' | 'none'
  calm?: boolean
  /** A still is laid, as on the page a visitor opens; a film's address has none. */
  still?: boolean
  /** The page of a capture: its first script lays no still and gives no way to ask for one. */
  capture?: boolean
  face?: boolean
}

function page(o: Opts = {}) {
  const ui = new Part('DIV')
  ui.append(new Part('BUTTON'))
  const pre = o.loader === 'none' ? null : new Part('DIV')
  if (pre) {
    pre.hidden = o.loader === 'hidden'
    if (o.loader === 'out') pre.dataset.pre = 'out'
  }
  const css = new Part('STYLE')
  const body = new Part('BODY')
  body.append(ui, css)
  if (pre) body.append(pre)
  const own = new Part('SCRIPT')
  own.type = 'module'
  own.src = 'https://globe.test/shop/assets/main-abc.js'
  const dataset: Record<string, string> = {}
  const timers: [() => void, number][] = []
  const heard: [string, (e: unknown) => void, unknown][] = []
  const faces: unknown[][] = []
  const fonts = o.face ? [{ family: '"Jost"' }] : []
  const stills: unknown[][] = []
  const win = {
    firstStill: (o.still ?? true) ? {} : undefined,
    stillOf: o.capture ? undefined : (...a: unknown[]) => void stills.push(a),
    lastWord: undefined as undefined | null | (() => void),
    matchMedia: (query: string) => ({ matches: query === '(prefers-reduced-motion: reduce)' && o.calm === true }),
    setTimeout: (fn: () => void, ms: number) => timers.push([fn, ms]),
    addEventListener: (type: string, fn: (e: unknown) => void, capture: unknown) => void heard.push([type, fn, capture]),
    FontFace: class {
      constructor(...a: unknown[]) {
        faces.push(a)
      }
    },
  }
  const doc = {
    baseURI: 'https://globe.test/shop/',
    documentElement: { dataset },
    fonts: { forEach: (fn: (f: { family: string }) => void) => fonts.forEach(fn), add: () => undefined, [Symbol.iterator]: () => fonts[Symbol.iterator]() },
    getElementById: (id: string) => (id === 'ui' ? ui : id === 'pre' ? (pre?.parentNode ? pre : null) : id === 'pre-css' ? (css.parentNode ? css : null) : null),
    createElement: (tag: string) => new Part(tag),
    createTextNode: (text: string) => text,
    querySelectorAll: (q: string) => (q === 'script[type="module"][src]' ? [own] : []),
  }
  new Function('window', 'document', script)(win, doc)
  const tell = (e: unknown): void => {
    for (const [type, fn] of heard) if (type === 'error') fn(e)
  }
  return { ui, pre, css, body, own, dataset, timers, heard, faces, stills, win, doc, tell, refused: () => tell({ target: own }), thrown: (filename: string) => tell({ target: win, filename }) }
}

/** The same page given to the page's later script (src/ui/cannot.ts): what `showCannot` writes into it. */
function later(o: Opts = {}) {
  const p = page(o)
  vi.stubGlobal('document', p.doc)
  vi.stubGlobal('matchMedia', p.win.matchMedia)
  vi.stubGlobal('FontFace', p.win.FontFace)
  showCannot(p.ui as unknown as HTMLElement, 'lost')
  vi.unstubAllGlobals()
  return p
}

afterEach(() => vi.unstubAllGlobals())

describe('a script that does not come: the answer of the page’s first script, run in a page made by hand', () => {
  it('is written by the build at the end of the page’s first script, after the still is laid and the loader shown (read from index.html and vite.config.ts)', () => {
    const first = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? ''
    expect(html.split(PLACE)).toHaveLength(2)
    expect(first).toMatch(/\n {6}\}\)\(\)\n(?: {6}\/\/.*\n)* {6}\/\*lost:script\*\/\n {4}$/)
    expect(first.indexOf('window.stillOf = function')).toBeGreaterThan(0)
    expect(first.indexOf('window.stillOf = function')).toBeLessThan(first.indexOf('pre.hidden = false'))
    expect(first.indexOf('pre.hidden = false')).toBeLessThan(first.indexOf(PLACE))
    const config = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8')
    expect(config).toContain("import { answer } from './src/ui/answer.ts'")
    expect(config).toContain("\nimport { GO_MS } from './src/loader/look.ts'\n")
    expect(config).toContain(".replace('/*lost:script*/', () => answer(GO_MS).trim())")
    // As a part of a script in the page its text ends no script, begins no comment of the page, and is whole.
    expect(script).not.toMatch(/<\/script|<!--|\$\{|\[object/i)
    expect(() => new Function('window', 'document', script)).not.toThrow()
    // The build's own file reads it as it stands: it takes nothing from another file.
    expect(fs.readFileSync(path.join(root, 'src/ui/answer.ts'), 'utf8')).not.toMatch(/^import\b|\bimport\(|\brequire\(/m)
  })

  it.skipIf(built === null || !built.includes('window.lastWord'))('stands at the end of the first script of the built page, where the workspace has a page built with it', () => {
    const first = /<script>([\s\S]*?)<\/script>/.exec(built!)?.[1] ?? ''
    expect(built).not.toContain(PLACE)
    expect(first.trimEnd().endsWith(script.trim())).toBe(true)
  })

  it('is one listener for errors at the window, in the capture phase, and does nothing until one is reported', () => {
    const p = page()
    expect(p.heard.map(([type, , capture]) => [type, capture])).toEqual([['error', true]])
    // Until an error is reported nothing is written, nothing is counted and no still is asked for.
    expect([p.ui.kids.length, p.dataset, p.timers, p.stills, p.pre!.dataset]).toEqual([1, {}, [], [], {}])
  })

  it('carries the words of src/copy.ts, sentence for sentence as src/ui/cannot.ts parts them', () => {
    const words = JSON.parse(/var WORDS = (\[.*\])\n/.exec(script)![1]!) as string[]
    expect(words.join(' ')).toBe(copy.lost)
    expect(words).toEqual(copy.lost.split(/(?<=\.) /))
    expect(copy.lost).toBe('The globe stopped drawing. Reload the page to try again.')
    // No other sentence is in it: every quoted text that begins with a capital and ends with a full stop is one of the two.
    expect([...script.matchAll(/["']([A-Z][^"'\n]*\.)["']/g)].map((m) => m[1])).toEqual(words)
  })

  it('is given the time of the loader’s leaving by the one who asks, and the build gives it the time the page’s later script takes (read from src/loader/host.ts)', () => {
    expect(script).toContain(`window.setTimeout(gone, ${LEAVE_MS + 60})`)
    expect(answer(250)).toContain('window.setTimeout(gone, 310)')
    expect(answer(250).replace('gone, 310)', `gone, ${GO_MS + 60})`)).toBe(script)
    expect(GO_MS).toBe(LEAVE_MS)
    expect(fs.readFileSync(path.join(root, 'src/loader/host.ts'), 'utf8')).toContain('page.setTimeout(() => dropLoader(doc), LEAVE_MS + 60)')
  })

  it('writes, on an error of the page’s module script, the nodes that showCannot writes into the same page: under a standing loader, with none, with no motion, with the face at hand', () => {
    for (const o of [{}, { loader: 'none' }, { loader: 'hidden' }, { loader: 'out' }, { calm: true }, { face: true }] as Opts[]) {
      const first = page(o)
      first.refused()
      const second = later(o)
      const note = JSON.stringify(o)
      expect(first.ui.kids.map(shape), note).toEqual(second.ui.kids.map(shape))
      expect(first.ui.kids, note).toHaveLength(1)
      expect(first.dataset, note).toEqual({ cannot: '1' })
      expect(second.dataset, note).toEqual({ cannot: '1' })
      expect(first.faces, note).toEqual(second.faces)
      expect(first.faces, note).toHaveLength(o.face ? 0 : 1)
      const line = first.ui.kids[0] as Part
      const there = second.ui.kids[0] as Part
      const foot = (o.loader ?? 'up') === 'up'
      // Said once more, by its parts: the line and its look, the two looks inside it, and the fade of the words.
      expect([line.tagName, line.attrs], note).toEqual(['p', { role: 'status' }])
      expect(line.style.cssText, note).toBe(there.style.cssText)
      expect(line.style.cssText, note).toMatch(foot ? /^position: absolute; inset: auto 0 0 0; height: 30%; / : /^position: absolute; inset: 0; /)
      expect(line.animated, note).toEqual(there.animated)
      expect(line.animated, note).toHaveLength(foot && !o.calm ? 1 : 0)
      const [all, was] = [line.kids[0] as Part, there.kids[0] as Part]
      expect([all.style.cssText, all.kids.filter((k) => typeof k !== 'string').map((k) => (k as Part).style.cssText)], note).toEqual([
        was.style.cssText,
        was.kids.filter((k) => typeof k !== 'string').map((k) => (k as Part).style.cssText),
      ])
      expect(all.style.cssText, note).not.toBe('')
    }
    expect(page().faces).toEqual([])
    const p = page()
    p.refused()
    expect(p.faces).toEqual([['Jost', 'url("https://globe.test/shop/fonts/jost-latin-wght-normal.woff2") format(\'woff2\')', { weight: '100 900', style: 'normal', display: 'swap' }]])
  })

  it('lets the loader go by its fade and takes it out with its sheet LEAVE_MS + 60 later; at once where no motion is asked or it was never shown; and leaves a loader alone that is going', () => {
    const p = page()
    p.refused()
    expect([p.pre!.attrs, p.pre!.dataset, p.timers.map(([, ms]) => ms)]).toEqual([{ 'aria-hidden': 'true' }, { pre: 'out' }, [LEAVE_MS + 60]])
    expect([p.pre!.parentNode, p.css.parentNode]).toEqual([p.body, p.body])
    p.timers[0]![0]()
    expect([p.pre!.parentNode, p.css.parentNode]).toEqual([null, null])
    for (const o of [{ calm: true }, { loader: 'hidden' }] as Opts[]) {
      const q = page(o)
      q.refused()
      expect([q.pre!.parentNode, q.css.parentNode, q.timers, q.pre!.attrs], JSON.stringify(o)).toEqual([null, null, [], {}])
    }
    const going = page({ loader: 'out' })
    going.refused()
    expect([going.pre!.parentNode, going.timers, going.pre!.attrs]).toEqual([going.body, [], {}])
    const none = page({ loader: 'none' })
    none.refused()
    expect([none.css.parentNode, none.timers]).toEqual([null, []])
  })

  it('hears the page’s module script and errors thrown out of the folder of that script; it passes over every other error', () => {
    const said = (tell: (p: ReturnType<typeof page>) => void): boolean => {
      const p = page()
      tell(p)
      return p.dataset.cannot === '1'
    }
    expect(said((p) => p.refused())).toBe(true)
    expect(said((p) => p.thrown('https://globe.test/shop/assets/main-abc.js'))).toBe(true)
    expect(said((p) => p.thrown('https://globe.test/shop/assets/config-def.js'))).toBe(true)
    // A picture, a sheet, a script of another kind; an error with no file, of the page itself, of another place.
    const img = new Part('IMG')
    img.src = 'https://globe.test/shop/first/winter.avif'
    const link = new Part('LINK')
    const classic = new Part('SCRIPT')
    classic.src = 'https://globe.test/shop/assets/old.js'
    for (const target of [img, link, classic, null, undefined]) expect(said((p) => p.tell({ target }))).toBe(false)
    for (const filename of ['', 'https://globe.test/shop/', 'https://globe.test/shop/index.html', 'https://elsewhere.test/shop/assets/main-abc.js', 'chrome-extension://abc/assets/main-abc.js', undefined]) {
      expect(said((p) => p.tell({ target: p.win, filename })), String(filename)).toBe(false)
    }
    // An error that is thrown out of the script's folder but told of another target than the window is not the page's.
    expect(said((p) => p.tell({ target: {}, filename: 'https://globe.test/shop/assets/main-abc.js' }))).toBe(false)
  })

  it('speaks once: a second error writes nothing more and counts nothing more', () => {
    const p = page()
    p.refused()
    p.thrown('https://globe.test/shop/assets/main-abc.js')
    p.refused()
    expect([p.ui.kids.length, p.timers.length, (p.ui.kids[0] as Part).animated.length]).toEqual([1, 1, 1])
  })

  it('gives the word to the page’s script while that script starts (window.lastWord), writes the words itself where that script wrote none, and says nothing once the script has started (null)', () => {
    // The script says its words itself: the first script writes none over them, and takes the loader out where it stands.
    const p = page()
    let asked = 0
    p.win.lastWord = () => {
      asked++
      p.ui.replaceChildren('the words of the script')
      p.dataset.cannot = '1'
    }
    p.thrown('https://globe.test/shop/assets/main-abc.js')
    expect([asked, p.ui.kids, p.pre!.dataset]).toEqual([1, ['the words of the script'], { pre: 'out' }])
    // The script has no word, or fails over it: the words are written here.
    for (const word of [() => undefined, () => { throw new Error('no word') }]) {
      const q = page()
      q.win.lastWord = word
      q.refused()
      expect([q.dataset, (q.ui.kids[0] as Part).tagName, q.pre!.dataset]).toEqual([{ cannot: '1' }, 'p', { pre: 'out' }])
    }
    // The script has started: nothing is heard here any more.
    const r = page({ still: false })
    r.win.lastWord = null
    r.refused()
    r.thrown('https://globe.test/shop/assets/main-abc.js')
    expect([r.ui.kids.length, r.dataset, r.timers, r.stills, r.pre!.dataset]).toEqual([1, {}, [], [], {}])
  })

  it('asks for the still of the address where none is laid (a film, the loop), and for none where one lies', () => {
    const film = page({ still: false, loader: 'none' })
    film.refused()
    expect([film.stills, film.dataset]).toEqual([[[]], { cannot: '1' }])
    const usual = page()
    usual.refused()
    expect(usual.stills).toEqual([])
  })

  it('is not there on a page that has no way to ask for a still (a capture, a page given no table of stills)', () => {
    const p = page({ capture: true })
    expect(p.heard).toEqual([])
    p.refused()
    expect([p.ui.kids.length, p.dataset]).toEqual([1, {}])
  })

  it('names one clock, the loader’s leaving, and starts it only on an error (read from the script)', () => {
    expect(script.match(/setTimeout\(/g)).toEqual(['setTimeout('])
    expect(script).not.toMatch(/setInterval|requestAnimationFrame|Date\.now|performance\.now/)
    expect(script.match(/addEventListener\(/g)).toEqual(['addEventListener('])
    expect(script).not.toMatch(/unhandledrejection/)
  })
})

describe('a script that fails as it starts: the word src/main.ts gives the page’s first script (read from its source)', () => {
  it('gives its last word once the watch and `stay` are there, hands a loader that has begun over with it, and takes the word back at the end of each of its two ways', () => {
    const word = main.indexOf('  window.lastWord = (): void => {\n    stay()\n    counting?.stays()\n  }\n')
    const stay = main.indexOf('const stay = (): void => {')
    const made = main.indexOf('const made = (() => {')
    const begun = main.indexOf('\nconst pre = loader?.begin(canvas, stay) ?? null\ncounting = pre\n')
    const order = [stay, word, made, begun]
    expect(order[0]).toBeGreaterThan(0)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(main).toContain('\nlet counting: { stays(): void } | null = null\nif (visitor) {\n  window.lastWord = (): void => {\n')
    // Taken back twice: where a page that is given no context has said its words, and where the app is there to answer.
    expect(main.match(/window\.lastWord = null\n/g)).toHaveLength(2)
    expect(main).toMatch(/\n\}\)\(\)\n(?:\/\/.*\n)*if \(!made\) window\.lastWord = null\n(?:\/\/.*\n)*const gfx = made \?\? /)
    expect(main).toMatch(/ {2}pre\?\.attach\(\{[^\n]*\}\)\n(?: {2}\/\/.*\n)* {2}window\.lastWord = null\n(?: {2}\/\/.*\n)* {2}if \(gated && !pre\) giveUp\(canvas, stay\)\n\}\n$/)
    expect(main.match(/window\.lastWord\b/g)).toHaveLength(3)
  })

  it('has the loader answer `stays` as it answers a picture that is gone (read from src/loader/index.ts; tests/loader.test.ts runs it)', () => {
    const loader = fs.readFileSync(path.join(root, 'src/loader/index.ts'), 'utf8')
    expect(loader).toContain("  const lost = (): void => end('lost')\n")
    expect(loader).toContain('  return { gate, attach, stays: lost }\n}\n')
  })
})
