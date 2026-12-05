import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { copy } from '../src/copy'
import { LEAVE_MS } from '../src/loader/host'
import { GO_MS, SAYS } from '../src/loader/look'
import { answer } from '../src/ui/answer'
import { showCannot } from '../src/ui/cannot'
import { said } from '../src/ui/old'
import { engineHash } from '../tools/lib/hashes.mjs'

/**
 * A script that does not come (Order 693, M4). The page's first script hears an error the browser reports of the
 * page's own module script, and answers it with the page's words over its still. That part of the script is written
 * by the build (vite.config.ts) out of src/ui/answer.ts, where the words and the names of the notice's nodes stand a
 * second time; the look is the notice's one sheet in the head of the page (src/loader/look.ts, tests/notice.test.ts).
 * These tests run its text in a page made by hand. They say what the script does with such a page, and they hold the
 * two equal: its words to src/copy.ts, and what it writes to what the page's later script writes (src/ui/cannot.ts),
 * in the words of a globe that stopped and, where a canvas is given no context for WebGL2, of a browser that cannot draw.
 * They do not say what a browser reports, lays out or paints: `npm run promises -- --only M4` asks a real browser on
 * the built page.
 */

const root = path.resolve(__dirname, '..')
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
/** Where the build writes it: the last line of the page's first script. */
const PLACE = '/*lost:script*/'
const script = answer(GO_MS, copy.cannot)
const main = fs.readFileSync(path.join(root, 'src/main.ts'), 'utf8')
const builtFile = path.join(root, 'dist/index.html')
const stampFile = path.join(root, 'dist/build.json')
/**
 * The built page, where the workspace has one built of this source: the build's stamp over src and config
 * (tools/lib/hashes.mjs) is the one of the files as they stand. A page of an older source says nothing of this one and
 * is not read. The stamp does not cover index.html and vite.config.ts: a page built before a change of those alone is read.
 */
const built = fs.existsSync(builtFile) && fs.existsSync(stampFile) && (JSON.parse(fs.readFileSync(stampFile, 'utf8')) as { engineHash?: string }).engineHash === engineHash() ? fs.readFileSync(builtFile, 'utf8') : null

type Kid = Part | string
class Part {
  kids: Kid[] = []
  parentNode: Part | null = null
  textContent = ''
  className = ''
  /** No script writes into these two any more; they stay, so that a look or a motion of a node's own would be seen. */
  style = { cssText: '' }
  animated: unknown[][] = []
  onclick: (() => void) | null = null
  /** A canvas made by the page's script answers here what a browser answers one that asks for a context; no other node has it. */
  getContext: ((...how: unknown[]) => unknown) | undefined = undefined
  attrs: Record<string, string> = {}
  dataset: Record<string, string> = {}
  hidden = false
  type = ''
  src = ''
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

/** What was written, without the empty text a script may put before the first sentence: tags, names, attributes and words, a look or a motion of a node's own, and whether a press is heard. */
const shape = (p: Kid): unknown =>
  typeof p === 'string'
    ? p
    : { tag: p.tagName, name: p.className, attrs: p.attrs, look: p.style.cssText, animated: p.animated, pressed: p.onclick !== null, said: p.kids.length ? p.kids.filter((k) => k !== '').map(shape) : p.textContent }

interface Opts {
  /** The loader's nodes: standing (`up`), in the page and never shown (`hidden`), on their way out (`out`), or not in the page. */
  loader?: 'up' | 'hidden' | 'out' | 'none'
  calm?: boolean
  /** A still is laid, as on the page a visitor opens; a film's address has none. */
  still?: boolean
  /** The page of a capture: its first script lays no still and gives no way to ask for one. */
  capture?: boolean
  face?: boolean
  /** What the browser answers a canvas that asks for a context for WebGL2: one, as a browser of today; none; or an error. */
  webgl2?: 'given' | 'none' | 'throws'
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
  const loads: unknown[][] = []
  const asks: unknown[][] = []
  const canvases: Part[] = []
  const win = {
    location: { reload: (...a: unknown[]) => void loads.push(a) },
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
    createElement: (tag: string) => {
      const part = new Part(tag)
      if (tag === 'canvas') {
        canvases.push(part)
        part.getContext = (...how: unknown[]) => {
          asks.push(how)
          if (o.webgl2 === 'throws') throw new Error('no context to be had')
          return o.webgl2 === 'none' ? null : {}
        }
      }
      return part
    },
    createTextNode: (text: string) => text,
    querySelectorAll: (q: string) => (q === 'script[type="module"][src]' ? [own] : []),
  }
  new Function('window', 'document', script)(win, doc)
  const tell = (e: unknown): void => {
    for (const [type, fn] of heard) if (type === 'error') fn(e)
  }
  return { ui, pre, css, body, own, dataset, timers, heard, faces, stills, loads, asks, canvases, win, doc, tell, refused: () => tell({ target: own }), thrown: (filename: string) => tell({ target: win, filename }) }
}

/** The same page given to the page's later script (src/ui/cannot.ts): what `showCannot` writes into it, in the words of a globe that stopped, or of a browser that cannot draw where the page gives a canvas no context. */
function later(o: Opts = {}) {
  const p = page(o)
  vi.stubGlobal('document', p.doc)
  vi.stubGlobal('matchMedia', p.win.matchMedia)
  vi.stubGlobal('FontFace', p.win.FontFace)
  showCannot(p.ui as unknown as HTMLElement, o.webgl2 === 'none' || o.webgl2 === 'throws' ? 'cannot' : 'lost')
  vi.unstubAllGlobals()
  return p
}

/** A press of the one button of the line that stands in the page; `p.loads` then holds every load it asked for. */
function press(p: ReturnType<typeof page>): void {
  const again = (p.ui.kids[0] as Part).kids[1] as Part
  vi.stubGlobal('location', p.win.location)
  again.onclick?.()
  vi.unstubAllGlobals()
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
    expect(config).toContain("\nimport { GO_MS, SAYS } from './src/loader/look.ts'\n")
    expect(config).toContain(".replace('/*lost:script*/', () => answer(GO_MS, said(readFileSync(new URL('./src/copy.ts', import.meta.url), 'utf8'), 'cannot')).trim())")
    // The words the build hands in are the page's: `said` takes them out of the text of src/copy.ts.
    expect(said(fs.readFileSync(path.join(root, 'src/copy.ts'), 'utf8'), 'cannot')).toBe(copy.cannot)
    // As a part of a script in the page its text ends no script, begins no comment of the page, and is whole.
    expect(script).not.toMatch(/<\/script|<!--|\$\{|\[object/i)
    expect(() => new Function('window', 'document', script)).not.toThrow()
    // The build's own file reads it as it stands: it takes nothing from another file.
    expect(fs.readFileSync(path.join(root, 'src/ui/answer.ts'), 'utf8')).not.toMatch(/^import\b|\bimport\(|\brequire\(/m)
  })

  it.skipIf(built === null || !built.includes('window.lastWord'))('stands at the end of the first script of the built page, where the workspace has a page built of this source', () => {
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

  it('carries the words of src/copy.ts, sentence for sentence as src/ui/cannot.ts parts them: those of a globe that stopped as they stand in it, those of a browser that cannot draw as the one who asks hands them in', () => {
    const words = JSON.parse(/var WORDS = (\[.*\])\n/.exec(script)![1]!) as string[]
    expect(words.join(' ')).toBe(copy.lost)
    expect(words).toEqual(copy.lost.split(/(?<=\.) /))
    expect(copy.lost).toBe('The globe stopped drawing. Reload the page to try again.')
    const cannot = JSON.parse(/var CANNOT = (\[.*\])\n/.exec(script)![1]!) as string[]
    expect(cannot.length).toBeGreaterThan(0)
    expect(cannot.join(' ')).toBe(copy.cannot)
    expect(cannot).toEqual(copy.cannot.split(/(?<=\.) /))
    // No other sentence is in it: every quoted text that begins with a capital and ends with a full stop is one of these.
    expect([...script.matchAll(/["']([A-Z][^"'\n]*\.)["']/g)].map((m) => m[1])).toEqual([...words, ...cannot])
    // Whatever words are handed in are parted the same way, by an expression without a lookbehind, and end no script of a page.
    for (const text of ['One.', 'One. Two.', 'One.. Two', 'no stop here', 'One.  Two', 'a.b. c.d', '. . .', 'One. </script><!-- Two.', 'One.\u2028 Two.\u2029']) {
      const made = answer(GO_MS, text)
      const parts = new Function(`return ${/var CANNOT = (\[.*\])\n/.exec(made)![1]!}`)() as string[]
      expect(parts, JSON.stringify(text)).toEqual(text.split(/(?<=\.) /))
      expect(made, JSON.stringify(text)).not.toMatch(/<\/script|<!--|[\u2028\u2029]/i)
    }
    expect(fs.readFileSync(path.join(root, 'src/ui/answer.ts'), 'utf8')).not.toContain('(?<')
  })

  it('is given the time of the loader’s leaving by the one who asks, and the build gives it the time the page’s later script takes (read from src/loader/host.ts)', () => {
    expect(script).toContain(`window.setTimeout(gone, ${LEAVE_MS + 60})`)
    expect(answer(250, copy.cannot)).toContain('window.setTimeout(gone, 310)')
    expect(answer(250, copy.cannot).replace('gone, 310)', `gone, ${GO_MS + 60})`)).toBe(script)
    expect(GO_MS).toBe(LEAVE_MS)
    expect(fs.readFileSync(path.join(root, 'src/loader/host.ts'), 'utf8')).toContain('page.setTimeout(() => dropLoader(doc), LEAVE_MS + 60)')
  })

  it('writes, on an error of the page’s module script, the nodes that showCannot writes into the same page: under a loader that stands or is on its way out, with one never shown, with none, with no motion, with the face at hand', () => {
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
      // Said once more, by its parts. The line is a status with the names of a globe that stopped. It waits for the
      // loader's words wherever the loader's nodes are in the page and shown, on their way out too, with or without motion.
      const waits = o.loader === undefined || o.loader === 'out'
      expect([line.tagName, line.attrs, line.className], note).toEqual(['p', { role: 'status' }, [SAYS.line, SAYS.lost, ...(waits ? [SAYS.wait] : [])].join(' ')])
      expect(line.kids, note).toHaveLength(2)
      // The words: one part for each sentence and a space between them.
      const [all, again] = line.kids as [Part, Part]
      expect([all.tagName, all.className, all.attrs], note).toEqual(['span', SAYS.words, {}])
      expect(all.kids.map((k) => (typeof k === 'string' ? k : [k.tagName, k.className, k.attrs, k.textContent])), note).toEqual(copy.lost.split(/(?<=\.) /).flatMap((sentence, i) => [...(i ? [' '] : []), ['span', '', {}, sentence]]))
      // The one button, with the one word of the page's copy: a press loads the page again, once, in either script.
      expect([again.tagName, again.className, again.attrs, again.textContent, again.kids], note).toEqual(['button', SAYS.again, { type: 'button' }, copy.reload, []])
      for (const p of [first, second]) {
        expect(p.loads, note).toEqual([])
        press(p)
        expect(p.loads, note).toEqual([[]])
      }
      // No node has a look or a motion of its own: both are the sheet's.
      const nodes = [line, all, again, ...all.kids.filter((k): k is Part => typeof k !== 'string')]
      expect(nodes.map((n) => [n.style.cssText, n.animated]), note).toEqual(nodes.map(() => ['', []]))
    }
    expect(page().faces).toEqual([])
    const p = page()
    p.refused()
    expect(p.faces).toEqual([['Jost', 'url("https://globe.test/shop/fonts/jost-latin-wght-normal.woff2") format(\'woff2\')', { weight: '100 900', style: 'normal', display: 'swap' }]])
  })

  it('says the words of a browser that cannot draw where a canvas is given no context for WebGL2, or fails when it is asked, in the nodes that showCannot writes for those words into the same page, with no button: under a loader that stands or is on its way out, with one never shown, with none, with no motion, with the face at hand', () => {
    for (const webgl2 of ['none', 'throws'] as const) {
      for (const o of [{}, { loader: 'none' }, { loader: 'hidden' }, { loader: 'out' }, { calm: true }, { face: true }] as Opts[]) {
        const first = page({ ...o, webgl2 })
        first.refused()
        const second = later({ ...o, webgl2 })
        const note = JSON.stringify([webgl2, o])
        expect(first.ui.kids.map(shape), note).toEqual(second.ui.kids.map(shape))
        expect(first.ui.kids, note).toHaveLength(1)
        expect(first.dataset, note).toEqual({ cannot: '1' })
        expect(second.dataset, note).toEqual({ cannot: '1' })
        expect(first.faces, note).toEqual(second.faces)
        expect(first.faces, note).toHaveLength(o.face ? 0 : 1)
        const line = first.ui.kids[0] as Part
        // A status with the name of the notice and without the name of a globe that stopped. It waits for the loader's words as the other line does.
        const waits = o.loader === undefined || o.loader === 'out'
        expect([line.tagName, line.attrs, line.className], note).toEqual(['p', { role: 'status' }, [SAYS.line, ...(waits ? [SAYS.wait] : [])].join(' ')])
        // The words alone, one part for each sentence and a space between them. No button: a second load would end the same.
        expect(line.kids, note).toHaveLength(1)
        const all = line.kids[0] as Part
        expect([all.tagName, all.className, all.attrs], note).toEqual(['span', SAYS.words, {}])
        expect(all.kids.map((k) => (typeof k === 'string' ? k : [k.tagName, k.className, k.attrs, k.textContent])), note).toEqual(copy.cannot.split(/(?<=\.) /).flatMap((sentence, i) => [...(i ? [' '] : []), ['span', '', {}, sentence]]))
        // No node hears a press, and none has a look or a motion of its own.
        const nodes = [line, all, ...all.kids.filter((k): k is Part => typeof k !== 'string')]
        expect(nodes.map((n) => [n.tagName === 'button', n.onclick, n.style.cssText, n.animated]), note).toEqual(nodes.map(() => [false, null, '', []]))
        expect(first.loads, note).toEqual([])
      }
      // The loader goes as it goes after the other words.
      const p = page({ webgl2 })
      p.refused()
      expect([p.pre!.attrs, p.pre!.dataset, p.timers.map(([, ms]) => ms)], webgl2).toEqual([{ 'aria-hidden': 'true' }, { pre: 'out' }, [LEAVE_MS + 60]])
    }
  })

  it('asks the page’s own question before it speaks and only then: a canvas of its own, never put into the page, asked once with what src/core/gl.ts asks a visitor’s canvas with (read from that file and from src/main.ts)', () => {
    const gl = fs.readFileSync(path.join(root, 'src/core/gl.ts'), 'utf8')
    const asked = /canvas\.getContext\('webgl2', \{\n([\s\S]*?)\n {2}\}\)/.exec(gl)?.[1] ?? ''
    // `preserve` is the page of a capture alone, which has none of this; a visitor's page asks with false.
    expect(main).toContain('createGfx(canvas, { deny: params.deny, preserve: capture, visitor, ')
    expect(main).toContain('\nconst visitor = !capture\n')
    const how = Object.fromEntries(
      asked.split('\n').map((line) => {
        const [, name, value] = /^ {4}(\w+): (.+),$/.exec(line) ?? []
        return [name, value === 'opts.preserve' || value === 'false' ? false : value === 'true' ? true : /^'(.*)'$/.exec(value ?? '')?.[1]]
      }),
    )
    expect(Object.keys(how).length).toBeGreaterThan(0)
    expect(Object.entries(how).every(([name, value]) => name !== 'undefined' && value !== undefined)).toBe(true)
    expect(how).toHaveProperty('preserveDrawingBuffer', false)
    for (const webgl2 of ['given', 'none', 'throws'] as const) {
      const p = page({ webgl2 })
      // On a load that goes well no canvas is made and nothing is asked.
      expect([p.asks, p.canvases], webgl2).toEqual([[], []])
      p.refused()
      expect(p.asks, webgl2).toEqual([['webgl2', how]])
      expect(p.canvases.map((c) => [c.parentNode, c.kids]), webgl2).toEqual([[null, []]])
      // A second error asks nothing more.
      p.thrown('https://globe.test/shop/assets/main-abc.js')
      p.refused()
      expect([p.asks.length, p.canvases.length], webgl2).toEqual([1, 1])
    }
  })

  it('does not ask where the page’s later script was given its context already (window.lastWord is there to be called) or where words stand in the page: a context that was given and then lost is a globe that stopped', () => {
    for (const webgl2 of ['none', 'throws'] as const) {
      // The later script has no word of its own, or fails over it: the words of a globe that stopped are written here, unasked.
      for (const word of [() => undefined, () => { throw new Error('no word') }]) {
        const p = page({ webgl2 })
        p.win.lastWord = word
        p.refused()
        const line = p.ui.kids[0] as Part
        expect([p.asks, p.canvases, line.className, line.kids.length], webgl2).toEqual([[], [], [SAYS.line, SAYS.lost, SAYS.wait].join(' '), 2])
      }
      // Words stand in the page already, the notice of the page's own script or the word for a browser without module scripts: nothing is asked and nothing is written over them.
      const q = page({ webgl2, still: false })
      q.dataset.cannot = '1'
      q.refused()
      expect([q.asks, q.canvases, q.ui.kids.length, (q.ui.kids[0] as Part).tagName, q.stills], webgl2).toEqual([[], [], 1, 'BUTTON', [[]]])
    }
    // Read from src/main.ts: the word is given just before the page asks for its context, with nothing waited for between, and taken back where none was given.
    expect(main).toMatch(/\n {2}window\.lastWord = \(\): void => \{\n[\s\S]{0,80}\n {2}\}\n\}\nconst made = \(\(\) => \{\n {2}try \{\n {4}return createGfx\(canvas, /)
    expect(main).toContain('\nif (!made) window.lastWord = null\n')
  })

  it('asks for no still under the words of a browser that cannot draw where none is laid (a film, the loop), as the page’s later script lays one there only for a tab that drew before (read from src/main.ts)', () => {
    for (const webgl2 of ['none', 'throws'] as const) {
      const film = page({ still: false, loader: 'none', webgl2 })
      film.refused()
      expect([film.stills, film.dataset, (film.ui.kids[0] as Part).className], webgl2).toEqual([[], { cannot: '1' }, SAYS.line])
    }
    expect(main).toContain('if (before && !window.firstStill) window.stillOf?.(params.season)')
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
    const line = p.ui.kids[0]
    p.thrown('https://globe.test/shop/assets/main-abc.js')
    p.refused()
    expect([p.ui.kids.length, p.timers.length, p.faces.length]).toEqual([1, 1, 1])
    expect(p.ui.kids[0]).toBe(line)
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

  it('gives its nodes the names of the notice’s sheet and no look of their own: no style text, no animation, and not the sheet’s own id (read from the script)', () => {
    const { sheet, ...nodes } = SAYS
    const named = [...script.matchAll(/'( ?says[\w -]*)'/g)].flatMap((m) => m[1]!.trim().split(' '))
    expect(named).toHaveLength(5)
    expect(new Set(named)).toEqual(new Set(Object.values(nodes)))
    for (const word of ['.style', 'cssText', '.animate(', sheet]) expect(script, word).not.toContain(word)
    // The one word on the button is the page's.
    expect(/\n {8}var AGAIN = ("[^"\n]*")\n/.exec(script)?.[1]).toBe(JSON.stringify(copy.reload))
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
