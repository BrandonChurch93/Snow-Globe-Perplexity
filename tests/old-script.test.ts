import fs from 'node:fs'
import path from 'node:path'
import { parseSync } from 'rolldown/experimental'
import { describe, expect, it } from 'vitest'
import { reader } from '../src/app/mark'
import { copy } from '../src/copy'
import { FACE, GO_MS, ID, SAYS, SAYS_CSS } from '../src/loader/look'
import { answer } from '../src/ui/answer'
import { engineHash } from '../tools/lib/hashes.mjs'
import { looks, offLine, old, oldLine, said, sentences as cut } from '../src/ui/old'

/**
 * A browser that knows no module scripts (Order 693, M8). The build writes one script for it behind the page's first
 * script, with the attribute `nomodule` (vite.config.ts, out of src/ui/old.ts). These tests read its text with the
 * parser that is installed, as a script, and fail on any form that is newer than ES5; they hold the page's first
 * script, joined as the build joins it, to the same list, the script's looks to old CSS, its calls to the oldest ones
 * and its words to src/copy.ts. Then they run the text in a page made by hand and say what it does with such a page.
 * They do not say what a browser without module scripts does with it: no such browser is here. What a current browser
 * lays out and paints when it is made to run the script, `npm run promises -- --only M8` asks on the built page.
 */

const root = path.resolve(__dirname, '..')
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
const config = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8')
const copySource = fs.readFileSync(path.join(root, 'src/copy.ts'), 'utf8')
const builtFile = path.join(root, 'dist/index.html')
const stampFile = path.join(root, 'dist/build.json')
/**
 * The built page, where the workspace has one built of this source: the build's stamp over src and config
 * (tools/lib/hashes.mjs) is the one of the files as they stand. A page of an older source says nothing of this one and
 * is not read. The stamp does not cover index.html and vite.config.ts: a page built before a change of those alone is read.
 */
const built = fs.existsSync(builtFile) && fs.existsSync(stampFile) && (JSON.parse(fs.readFileSync(stampFile, 'utf8')) as { engineHash?: string }).engineHash === engineHash() ? fs.readFileSync(builtFile, 'utf8') : null
/** Where the build writes the script: a line of its own, behind the page's first script and the element that script is followed by. */
const PLACE = '<!--no:module-->'
/** The script, as the build makes it. */
const script = old(said(copySource, 'cannot'), FACE)
/** The page's first script, joined as the build joins it (vite.config.ts): the reader of the record and the answer in their places. */
const firstSource = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? ''
const first = firstSource.replace('/*again:mark*/', () => reader().trim()).replace('/*lost:script*/', () => answer(GO_MS, said(copySource, 'cannot')).trim())

interface Node {
  type: string
  start: number
  end: number
  [key: string]: unknown
}
const isNode = (v: unknown): v is Node => typeof v === 'object' && v !== null && typeof (v as { type?: unknown }).type === 'string'
/** Every node of what the parser read, the outer before the inner. */
function each(tree: unknown, see: (node: Node) => void): void {
  if (Array.isArray(tree)) {
    for (const v of tree) each(v, see)
    return
  }
  if (!isNode(tree)) return
  see(tree)
  for (const key of Object.keys(tree)) if (key !== 'type') each(tree[key], see)
}
const read = (text: string) => parseSync('script.js', text, { sourceType: 'script' })

/** The forms ES5 has, by the names the parser gives them. Whatever else it reads is newer. */
const ES5 = new Set([
  ...['Program', 'EmptyStatement', 'BlockStatement', 'ExpressionStatement', 'IfStatement', 'LabeledStatement', 'BreakStatement', 'ContinueStatement'],
  ...['WithStatement', 'SwitchStatement', 'SwitchCase', 'ReturnStatement', 'ThrowStatement', 'TryStatement', 'CatchClause', 'WhileStatement'],
  ...['DoWhileStatement', 'ForStatement', 'ForInStatement', 'DebuggerStatement', 'FunctionDeclaration', 'VariableDeclaration', 'VariableDeclarator'],
  ...['ThisExpression', 'ArrayExpression', 'ObjectExpression', 'Property', 'FunctionExpression', 'SequenceExpression', 'UnaryExpression'],
  ...['BinaryExpression', 'AssignmentExpression', 'UpdateExpression', 'LogicalExpression', 'ConditionalExpression', 'NewExpression', 'CallExpression'],
  ...['MemberExpression', 'Identifier', 'Literal', 'ParenthesizedExpression'],
])
/** The newer forms the order names, by the names the parser gives them. */
const NAMED: Record<string, string> = {
  ArrowFunctionExpression: 'arrow',
  TemplateLiteral: 'template text',
  TaggedTemplateExpression: 'template text',
  TemplateElement: 'template text',
  ClassDeclaration: 'class',
  ClassExpression: 'class',
  ClassBody: 'class',
  SpreadElement: 'spread',
  RestElement: 'rest',
  AssignmentPattern: 'default value',
  ObjectPattern: 'destructuring',
  ArrayPattern: 'destructuring',
  ChainExpression: 'optional chain',
  ForOfStatement: 'for-of',
  AwaitExpression: 'async',
  YieldExpression: 'generator',
}

/**
 * What in a script is newer than ES5: each find as the name of the form, where it stands and how it begins. A text that
 * the parser does not read as a script is a find as well. Every form the parser names that ES5 does not have is one,
 * the forms the order lists among them; inside the forms ES5 has, the ways of writing them that came later.
 */
function newer(text: string): string[] {
  const { program, errors } = read(text)
  const found: string[] = errors.map((e) => `not read as a script: ${e.message}`)
  const say = (what: string, node: Node): void => void found.push(`${what} at ${node.start}: ${text.slice(node.start, Math.min(node.end, node.start + 40)).replace(/\s+/g, ' ')}`)
  each(program, (node) => {
    if (!ES5.has(node.type)) say(NAMED[node.type] ?? `a form ES5 does not have (${node.type})`, node)
    if (node.type === 'VariableDeclaration' && node.kind !== 'var') say(String(node.kind), node)
    if (node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression') {
      if (node.async === true) say('async', node)
      if (node.generator === true) say('generator', node)
      const last = (node.params as Node[]).at(-1)
      if (last && isNode(node.body) && text.slice(last.end, node.body.start).includes(',')) say('a comma behind the last name a function takes', node)
    }
    if (node.type === 'CallExpression' || node.type === 'NewExpression') {
      const last = (node.arguments as Node[]).at(-1)
      if (last && text.slice(last.end, node.end).includes(',')) say('a comma behind the last thing a call is given', node)
    }
    if ((node.type === 'CallExpression' || node.type === 'MemberExpression') && node.optional === true) say('optional chain', node)
    if (node.type === 'CatchClause' && !isNode(node.param)) say('catch without a name', node)
    if (node.type === 'Property') {
      if (node.shorthand === true) say('shorthand', node)
      if (node.method === true) say('method', node)
      if (node.computed === true) say('computed property', node)
    }
    if (node.type === 'BinaryExpression' && node.operator === '**') say('**', node)
    if (node.type === 'LogicalExpression' && node.operator !== '||' && node.operator !== '&&') say(String(node.operator), node)
    if (node.type === 'AssignmentExpression' && ['**=', '||=', '&&=', '??='].includes(String(node.operator))) say(String(node.operator), node)
    if (node.type === 'Literal') {
      const raw = text.slice(node.start, node.end)
      const regex = node.regex as { pattern: string; flags: string } | undefined
      if (typeof node.value === 'bigint' || 'bigint' in node) say('a whole number of any length', node)
      else if (regex) {
        if (/[^gim]/.test(regex.flags)) say('a flag of a pattern other than g, i and m', node)
        if (/\(\?<|\\p\{|\\u\{/.test(regex.pattern)) say('a pattern that looks behind it, names a group or asks for a kind of sign', node)
      } else if (typeof node.value === 'number' && /^0[bBoO]|_/.test(raw)) say('a number written in a newer way', node)
      else if (typeof node.value === 'string' && /\\u\{/.test(raw)) say('a sign written in a newer way', node)
    }
  })
  return found
}

/** The names of what a script calls, each once: `name` for `thing.name(...)`, and the text of whatever else is called. */
function called(text: string): string[] {
  const names = new Set<string>()
  each(read(text).program, (node) => {
    if (node.type !== 'CallExpression' && node.type !== 'NewExpression') return
    let callee = node.callee as Node
    while (callee.type === 'ParenthesizedExpression') callee = callee.expression as Node
    if (node.type === 'NewExpression') names.add(`new ${text.slice(callee.start, callee.end)}`)
    else if (callee.type === 'FunctionExpression') names.add('(the script itself)')
    else if (callee.type === 'MemberExpression' && callee.computed !== true) names.add((callee.property as Node).name as string)
    else names.add(text.slice(callee.start, callee.end))
  })
  return [...names].sort()
}

/** Every piece of text a script holds. */
function texts(text: string): string[] {
  const all: string[] = []
  each(read(text).program, (node) => {
    if (node.type === 'Literal' && typeof node.value === 'string') all.push(node.value)
  })
  return all
}

/**
 * What in a piece of CSS the order rules out for this script: the four sides in one word, the sums that pick a size,
 * a grid, and a value of the surroundings or a custom property that no plain value of the same name stands before.
 */
function newCss(css: string): string[] {
  const found: string[] = []
  if (/(?:^|[;{])\s*inset(?:-[a-z-]+)?\s*:/.test(css)) found.push('inset')
  for (const sum of ['clamp', 'min', 'max']) if (new RegExp(`\\b${sum}\\s*\\(`).test(css)) found.push(sum)
  if (/\bgrid\b/.test(css)) found.push('grid')
  const plain = new Set<string>()
  for (const line of css.split(';')) {
    const at = line.indexOf(':')
    if (at < 0) continue
    const name = line.slice(0, at).trim()
    const value = line.slice(at + 1)
    const asks = /\b(env|var)\s*\(/.exec(value)?.[1]
    if (asks && !plain.has(name)) found.push(`${asks} without a plain value before it`)
    if (!asks) plain.add(name)
    if (name === 'font-size' && !/^\s*\d+(\.\d+)?px\s*$/.test(value)) found.push('a size that is not in px')
  }
  return found
}

/** One line of each newer form the order names, put into a script behind the line it begins with. */
const FORMS: [string, string][] = [
  ['arrow', 'var f1 = () => 1'],
  ['let', 'let l1 = 1'],
  ['const', 'const c1 = 1'],
  ['template text', 'var t1 = `x`'],
  ['class', 'class K1 {}'],
  ['spread', 'Math.max(...[1, 2])'],
  ['rest', 'function r1(...a) {}'],
  ['default value', 'function d1(a = 1) {}'],
  ['destructuring', 'var [a1] = [1]'],
  ['optional chain', 'var o1 = window?.name'],
  ['??', "var n1 = window.name ?? ''"],
  ['**', 'var p1 = 2 ** 3'],
  ['for-of', 'for (var x1 of []) {}'],
  ['async', 'var a2 = async function () {}'],
  ['generator', 'function* g1() {}'],
  ['catch without a name', 'try {} catch {}'],
  ['shorthand', 'var s1 = { window }'],
  ['method', 'var m1 = { m() {} }'],
  ['computed property', "var k1 = { ['a']: 1 }"],
]
/** A reading that must find nothing: where it finds something, the failure names each finding with its place. */
const none = (found: string[]): void => expect(found, found.join(' | ')).toEqual([])

const BEGINS = ';(function () {\n'
const put = (text: string, line: string): string => text.replace(BEGINS, () => `${BEGINS}        ${line}\n`)

describe('the script for a browser without module scripts: its text, read by the parser that is installed', () => {
  it('is written by the build on a line of its own behind the page’s first script, with the attribute nomodule (read from index.html and vite.config.ts)', () => {
    expect(html.split(PLACE)).toHaveLength(2)
    // Behind the element the first paint is held for (tests/first-frame.test.ts), which stands right after the first script.
    expect(html).toContain(`\n    </script>\n    <i id="first-laid" hidden></i>\n    ${PLACE}\n    <script type="module" src="/src/main.ts"></script>\n`)
    expect(html.indexOf('</script>')).toBeLessThan(html.indexOf(PLACE))
    expect(html).not.toMatch(/nomodule/)
    expect(config).toContain("\nimport { offLine, oldLine, said } from './src/ui/old.ts'\n")
    // The words the build takes for this script, by their name in src/copy.ts; then the line whole.
    expect(/oldLine\(said\([^\n]*, '(\w+)'\), PRE_FACE\)\)/.exec(config)?.[1], 'the words the build takes for this script, by their name in src/copy.ts').toBe('cannot')
    expect(config).toContain(`.replace('${PLACE}', () => oldLine(said(readFileSync(new URL('./src/copy.ts', import.meta.url), 'utf8'), 'cannot'), PRE_FACE))`)
    expect(config).toMatch(/\nimport \{[^}\n]*\bFACE as PRE_FACE\b[^}\n]*\} from '\.\/src\/loader\/look\.ts'\n/)
    const line = oldLine(copy.cannot, FACE)
    expect(line.startsWith('<script nomodule>\n')).toBe(true)
    expect(line.endsWith('\n    </script>')).toBe(true)
    expect(line.slice('<script nomodule>\n'.length, -'\n    </script>'.length)).toBe(script.trimEnd())
    // As a script of a page its text ends no script, begins no comment of the page, and is whole.
    expect(script).not.toMatch(/<\/script|<!--|\$\{|\[object|undefined/i)
    // The build's own file reads the file as it stands: it takes nothing from another.
    expect(fs.readFileSync(path.join(root, 'src/ui/old.ts'), 'utf8')).not.toMatch(/^import\b|\bimport\(|\brequire\(/m)
  })

  it.skipIf(built === null || !built.includes('<script nomodule>'))('stands behind the first script of the built page, where the workspace has a page built of this source', () => {
    expect(built).not.toContain(PLACE)
    const scripts = [...built!.matchAll(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g)].map((m) => [m[1], m[2]])
    expect(scripts.map(([attrs]) => attrs)).toEqual(['', ' nomodule'])
    expect(scripts[1]?.[1]?.trimEnd()).toBe(`\n${script.trimEnd()}`)
    none(newer(scripts[0]?.[1] ?? 'let none'))
    none(newer(scripts[1]?.[1] ?? 'let none'))
    expect(built).toMatch(/<\/script>\n {4}<i id="first-laid" hidden><\/i>\n {4}<script nomodule>\n[\s\S]*?\n {4}<\/script>\n/)
  })

  it('holds nothing newer than ES5', () => {
    none(newer(script))
  })

  it('the page’s first script, joined as the build joins it, holds nothing newer than ES5', () => {
    expect(firstSource).toContain('/*again:mark*/')
    expect(firstSource).toContain('/*lost:script*/')
    expect(first).not.toMatch(/\/\*again:mark\*\/|\/\*lost:script\*\//)
    expect(first).toContain(reader().trim())
    expect(first).toContain(answer(GO_MS, said(copySource, 'cannot')).trim())
    none(newer(first))
  })

  it.each(FORMS)('the reading names %s when a line of it is put into either script', (name, line) => {
    for (const text of [script, first]) {
      expect(text).toContain(BEGINS)
      const found = newer(put(text, line))
      expect(found.length, line).toBeGreaterThan(0)
      expect(found.some((f) => f.startsWith(`${name} at `)), `${line}: ${found.join('; ')}`).toBe(true)
    }
  })

  it('the reading names a text that is no script, a form ES5 never had and the later ways of writing an old one', () => {
    expect(newer('var a = (')[0]).toMatch(/^not read as a script: /)
    expect(newer('import a from "b"').length).toBeGreaterThan(0)
    expect(newer('function f() { return new.target }').some((f) => f.startsWith('a form ES5 does not have (MetaProperty) at '))).toBe(true)
    expect(newer('f(a, )')).toEqual(['a comma behind the last thing a call is given at 0: f(a, )'])
    expect(newer('function f(a, ) {}')).toEqual(['a comma behind the last name a function takes at 0: function f(a, ) {}'])
    expect(newer('a ||= 1')).toEqual(['||= at 0: a ||= 1'])
    expect(newer('var n = 1n')).toEqual(['a whole number of any length at 8: 1n'])
    expect(newer('var n = 0b1')).toEqual(['a number written in a newer way at 8: 0b1'])
    expect(newer('var r = /a/u')).toEqual(['a flag of a pattern other than g, i and m at 8: /a/u'])
    expect(newer('var s = "\\u{61}"')).toEqual(['a sign written in a newer way at 8: "\\u{61}"'])
    // What ES5 has passes: a getter and a setter, a label, a pattern with its three flags, a comma behind the last of a list.
    expect(newer('var o = { get a() { return 1 }, set a(v) {}, }; out: for (;;) { break out }; var r = /a/gim; var l = [1, 2, ]')).toEqual([])
  })

  it('calls only what the oldest of these browsers have', () => {
    const allowed = ['(the script itself)', 'appendChild', 'createElement', 'createTextNode', 'getAttribute', 'getElementById', 'removeChild', 'setAttribute']
    const calls = called(script)
    const beside = calls.filter((c) => !allowed.includes(c))
    const missing = allowed.filter((c) => !calls.includes(c))
    expect(calls, `called beside the list: ${beside.join(', ') || 'nothing'}; of the list and not called: ${missing.join(', ') || 'nothing'}`).toEqual(allowed)
    // Nothing is asked of the window but the place of the page's last word, and nothing is read that a newer browser brought.
    expect(script).not.toMatch(/dataset|classList|querySelector|addEventListener|matchMedia|\.fonts\b|FontFace|\.hidden\b|\.remove\(|\.append\(|replaceChildren|Promise|setTimeout|location/)
    expect(script.match(/\bwindow\.\w+/g)).toEqual(['window.lastWord'])
  })

  it('its looks are old CSS: the four sides by name, a size in px, no sum, no grid, and no value of the surroundings without a plain one before it', () => {
    const all = texts(script)
    const look = looks(FACE)
    for (const css of Object.values(look)) expect(all, css).toContain(css)
    for (const css of all) expect(newCss(css), `${newCss(css).join(' | ')} in: ${css}`).toEqual([])
    expect(look.line).toMatch(/^position: absolute; top: 0; right: 0; bottom: 0; left: 0; /)
    expect(look.line).toContain('; font-size: 15px; ')
    expect(look.line).toContain(`font-family: 'Jost', '${FACE}', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif; `)
    // A plain colour stands before the one that is seen through.
    expect(look.line).toMatch(/; color: #[0-9a-f]{6}; color: rgba\(244, 234, 220, 0\.66\); /)
    // The check itself names each form that is ruled out.
    expect(newCss('position: absolute; inset: 0')).toEqual(['inset'])
    expect(newCss('inset-inline: 0')).toEqual(['inset'])
    expect(newCss('font-size: clamp(17px, 2vw, 21px)')).toEqual(['clamp', 'a size that is not in px'])
    expect(newCss('padding: 0 min(28px, 4vw)')).toEqual(['min'])
    expect(newCss('padding: 0 max(28px, 4vw)')).toEqual(['max'])
    expect(newCss('display: grid; place-items: center')).toEqual(['grid'])
    expect(newCss('padding-left: env(safe-area-inset-left)')).toEqual(['env without a plain value before it'])
    expect(newCss('color: var(--ink)')).toEqual(['var without a plain value before it'])
    expect(newCss('font-size: 1em')).toEqual(['a size that is not in px'])
    expect(newCss('padding-left: 28px; padding-left: env(safe-area-inset-left); color: #fff; color: var(--ink); max-width: 44em')).toEqual([])
  })

  it('cuts a line of words into its sentences behind every full stop that a space follows, as an expression with a lookbehind does, and holds no lookbehind itself', () => {
    for (const words of [copy.cannot, copy.lost, '', 'One.', 'One. Two.', 'One.. Two', '. One', 'One. ', 'One.  Two', 'no stop here', 'a.b. c.d', 'One . Two', '. . .', 'One.\nTwo. Three'])
      expect(cut(words), JSON.stringify(words)).toEqual(words.split(/(?<=\.) /))
    expect(fs.readFileSync(path.join(root, 'src/ui/old.ts'), 'utf8')).not.toContain('(?<')
  })

  it('says the words of src/copy.ts for a browser that cannot draw, taken out of that file’s text as the build takes them', () => {
    expect(said(copySource, 'cannot')).toBe(copy.cannot)
    expect(said(copySource, 'lost')).toBe(copy.lost)
    expect(() => said(copySource, 'none')).toThrow(/no words named none/)
    expect(said("  a: 'It\\'s \"so\".',\n", 'a')).toBe('It\'s "so".')
    const sentences = copy.cannot.split(/(?<=\.) /)
    expect(sentences.length).toBeGreaterThan(0)
    expect(sentences.join(' ')).toBe(copy.cannot)
    const says = /\n {8}var WORDS = (\[[^\n]*\])\n/.exec(script)?.[1] ?? 'no line of words'
    expect(says, `the script says ${says}`).toBe(JSON.stringify(sentences))
    expect(script).toContain(`\n        var WORDS = ${JSON.stringify(sentences)}\n`)
    expect(texts(script).filter((t) => sentences.includes(t))).toEqual(sentences)
    // Nothing else is said: beside the sentences and the looks no piece of text in it holds more than one word.
    const others = texts(script).filter((t) => !sentences.includes(t) && !Object.values(looks(FACE)).includes(t as never))
    expect(others.filter((t) => /\S\s+\S/.test(t))).toEqual([])
  })
})

type Kid = Part | string
/** A node of a page made by hand, with the calls of the oldest browsers alone: whatever else a script asks of it fails. */
class Part {
  kids: Kid[] = []
  parentNode: Part | null = null
  textContent = ''
  style: Record<string, string> = { cssText: '' }
  attrs: Record<string, string> = {}
  constructor(
    readonly tagName = '',
    readonly id = '',
  ) {}
  get firstChild(): Kid | null {
    return this.kids[0] ?? null
  }
  /** Read by the page's first script alone (src/ui/answer.ts), which is in the manner of newer browsers than this script. */
  get dataset(): Record<string, string | undefined> {
    const attrs = this.attrs
    return new Proxy(
      {},
      {
        get: (_, name) => attrs[`data-${String(name)}`],
        set: (_, name, value) => {
          attrs[`data-${String(name)}`] = String(value)
          return true
        },
      },
    )
  }
  get hidden(): boolean {
    return 'hidden' in this.attrs
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null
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
  find(id: string): Part | null {
    if (this.id === id) return this
    for (const kid of this.kids) {
      const found = typeof kid === 'string' ? null : kid.find(id)
      if (found) return found
    }
    return null
  }
}

/** The words a node holds, as a reader takes them in. */
const wordsOf = (k: Kid): string => (typeof k === 'string' ? k : k.kids.length ? k.kids.map(wordsOf).join('') : k.textContent)
/** What was written: tags, looks, names and words. */
const shape = (p: Kid): unknown => (typeof p === 'string' ? p : { tag: p.tagName, look: p.style.cssText, attrs: p.attrs, said: p.kids.length ? p.kids.map(shape) : p.textContent })

interface Opts {
  /** The page's first script ran: the loader's nodes are shown. Where it stopped at its first line they are in the page as the build wrote them, out of sight. */
  first?: boolean
  /** The loader's nodes are in the page at all. */
  loader?: boolean
  /** The page's first script comes after this one with its answer (src/ui/answer.ts), as in a browser that runs both scripts. */
  answer?: boolean
}

function page(o: Opts = {}) {
  const html = new Part('HTML')
  const head = new Part('HEAD')
  const body = new Part('BODY')
  const app = new Part('DIV', 'app')
  const still = new Part('DIV', 'first')
  const ui = new Part('DIV', 'ui')
  const css = new Part('STYLE', ID.sheet)
  const pre = new Part('DIV', ID.root)
  const own = { tagName: 'SCRIPT', type: 'module', src: 'https://globe.test/shop/assets/main-abc.js' }
  ui.appendChild(new Part('BUTTON'))
  html.appendChild(head)
  html.appendChild(body)
  head.appendChild(css)
  body.appendChild(app)
  app.appendChild(still)
  app.appendChild(ui)
  if (o.loader ?? true) body.appendChild(pre)
  if (!(o.first ?? true)) pre.setAttribute('hidden', '')
  const heard: [string, (e: unknown) => void, unknown][] = []
  const stills: unknown[][] = []
  const timers: unknown[][] = []
  const win: Record<string, unknown> = {
    firstStill: (o.first ?? true) ? {} : undefined,
    stillOf: (...a: unknown[]) => void stills.push(a),
    addEventListener: (type: string, fn: (e: unknown) => void, capture: unknown) => void heard.push([type, fn, capture]),
    matchMedia: () => ({ matches: false }),
    setTimeout: (...a: unknown[]) => timers.push(a),
  }
  const made: Part[] = []
  const doc = {
    documentElement: html,
    getElementById: (id: string) => html.find(id),
    createElement: (tag: string) => {
      const part = new Part(tag)
      made.push(part)
      // The first script's answer asks a canvas of its own whether this browser draws at all (src/ui/answer.ts): here it does. The script of this file makes no canvas.
      if (tag === 'canvas') Object.assign(part, { getContext: () => ({}) })
      return part
    },
    createTextNode: (text: string) => text,
    querySelectorAll: (q: string) => (q === 'script[type="module"][src]' ? [own] : []),
  }
  const run = (text: string): void => void new Function('window', 'document', text)(win, doc)
  if (o.answer) run(answer(GO_MS, said(copySource, 'cannot')))
  const tell = (e: unknown): void => {
    for (const [type, fn] of heard) if (type === 'error') fn(e)
  }
  return { html, head, body, app, still, ui, css, pre, own, win, doc, made, heard, stills, timers, run, refused: () => tell({ target: own }), thrown: () => tell({ target: win, filename: own.src }) }
}

const SIDES = { cssText: '', top: '0', right: '0', bottom: '0', left: '0' }
const look = looks(FACE)
const sentences = copy.cannot.split(/(?<=\.) /)
/** The line the script writes: one status with the words, each sentence a part of its own, in the middle of the page by a table's cell. */
const LINE = {
  tag: 'p',
  look: look.line,
  attrs: { role: 'status' },
  said: [
    {
      tag: 'span',
      look: look.rows,
      attrs: {},
      said: [
        {
          tag: 'span',
          look: look.cell,
          attrs: {},
          said: [{ tag: 'span', look: look.words, attrs: {}, said: sentences.flatMap((s, i) => [...(i ? [' '] : []), { tag: 'span', look: look.sentence, attrs: {}, said: s }]) }],
        },
      ],
    },
  ],
}

describe('the script for a browser without module scripts, run in a page made by hand', () => {
  it('says the words at once, once, as a status, takes the loader’s nodes out and has the still dimmed, where the first script ran', () => {
    const p = page()
    expect(p.html.attrs).toEqual({})
    p.run(script)
    expect(p.ui.kids.map(shape)).toEqual([LINE])
    expect(p.html.attrs).toEqual({ 'data-cannot': '1' })
    expect(p.html.find(ID.root)).toBeNull()
    expect(p.pre.parentNode).toBeNull()
    // The loader's sheet stays: the face of the words is in it.
    expect(p.html.find(ID.sheet)).toBe(p.css)
    // The boxes of the notice and of the still have their four sides by name.
    expect(p.ui.style).toEqual(SIDES)
    expect(p.still.style).toEqual(SIDES)
    // The first script's answer is told that the word is said, as the page's own script tells it.
    expect(p.win.lastWord).toBeNull()
    // Nothing is left to come: no listener, no timer, no still asked for.
    expect(p.heard).toEqual([])
    expect(p.timers).toEqual([])
    expect(p.stills).toEqual([])
  })

  it('says the same words alone where the first script stopped at its first line: no still was laid, the loader’s nodes go unseen', () => {
    const p = page({ first: false })
    expect(p.pre.hidden).toBe(true)
    p.run(script)
    expect(p.ui.kids.map(shape)).toEqual([LINE])
    expect(p.html.attrs).toEqual({ 'data-cannot': '1' })
    expect(p.html.find(ID.root)).toBeNull()
    expect(p.still.kids).toEqual([])
    expect(p.win.firstStill).toBeUndefined()
    expect(p.stills).toEqual([])
  })

  it('says them in a page without the loader’s nodes and without the still’s box, and says nothing in a page without the place for words', () => {
    const p = page({ loader: false })
    p.app.removeChild(p.still)
    p.run(script)
    expect(p.ui.kids.map(shape)).toEqual([LINE])
    const none = page()
    none.app.removeChild(none.ui)
    none.run(script)
    expect(none.html.attrs).toEqual({})
    expect(none.made).toEqual([])
    expect(none.html.find(ID.root)).toBe(none.pre)
  })

  it('says them once: a second run finds the page told and writes nothing, and so does a run in a page that has said words already', () => {
    const p = page()
    p.run(script)
    const line = p.ui.kids[0]
    const made = p.made.length
    p.run(script)
    expect(p.ui.kids).toEqual([line])
    expect(p.made.length).toBe(made)
    const told = page()
    told.html.setAttribute('data-cannot', '1')
    told.run(script)
    expect(told.made).toEqual([])
    expect(told.ui.kids.map(shape)).toEqual([{ tag: 'BUTTON', look: '', attrs: {}, said: '' }])
    expect(told.html.find(ID.root)).toBe(told.pre)
  })

  it('leaves the first script’s answer nothing to say, in a browser that runs both scripts and then reports the page’s own script', () => {
    for (const report of ['refused', 'thrown'] as const) {
      const p = page({ answer: true })
      expect(p.heard.map(([type, , capture]) => [type, capture])).toEqual([['error', true]])
      p.run(script)
      const line = p.ui.kids[0]
      p[report]()
      // The answer hears the report and stands back: the words stand once, as they were written, and the sheet with their face stays.
      expect(p.ui.kids).toEqual([line])
      expect(shape(line!)).toEqual(LINE)
      expect(p.html.find(ID.sheet)).toBe(p.css)
      expect(p.stills).toEqual([])
      expect(p.timers).toEqual([])
      expect(p.html.attrs).toEqual({ 'data-cannot': '1' })
    }
  })

  it('and where the answer were not told, it would still find the page told and say nothing: the words stand once', () => {
    const p = page({ answer: true })
    p.run(script)
    const line = p.ui.kids[0]
    // The sign is taken away by hand: the answer goes its whole way, as after a script of the page that began and failed.
    p.win.lastWord = undefined
    p.refused()
    expect(p.ui.kids).toEqual([line])
    expect(shape(line!)).toEqual(LINE)
    expect(p.html.attrs).toEqual({ 'data-cannot': '1' })
    // What the sign spares the page: the answer takes the loader's sheet out behind the loader, and the face of the words with it.
    expect(p.html.find(ID.sheet)).toBeNull()
  })

  it('the control: without this script the answer speaks in the same page made by hand, so its silence above is this script’s doing', () => {
    for (const report of ['refused', 'thrown'] as const) {
      const p = page({ answer: true })
      p[report]()
      expect(p.ui.kids).toHaveLength(1)
      const line = p.ui.kids[0] as Part
      expect(line.attrs).toEqual({ role: 'status' })
      // Its words, and behind them the one button of a globe that stopped.
      expect(line.kids.map(wordsOf)).toEqual([copy.lost, copy.reload])
      expect(p.html.attrs).toEqual({ 'data-cannot': '1' })
      // The loader is sent out, and its sheet goes with it.
      expect(p.pre.attrs['data-pre']).toBe('out')
      expect(p.timers).toHaveLength(1)
    }
  })
})

describe('the page’s line for a browser with its scripts switched off (Order 693, M8)', () => {
  const MARK = '<!--no:script-->'
  const line = offLine(copy.noscript, FACE, SAYS)

  it('has its words in src/copy.ts beside the others, and the build takes them out of that file’s text', () => {
    expect(copy.noscript).toBe('The globe is drawn with JavaScript. Please turn JavaScript on and reload the page.')
    expect(said(copySource, 'noscript')).toBe(copy.noscript)
  })

  it('is written by the build on a line of its own between the loader’s nodes and the page’s first script (read from index.html and vite.config.ts)', () => {
    expect(html.split(MARK)).toHaveLength(2)
    expect(html).toContain('\n    <!--pre:nodes-->\n    <!--no:script-->\n    <script>\n')
    expect(html).not.toMatch(/<noscript/i)
    expect(config).toContain("\nimport { offLine, oldLine, said } from './src/ui/old.ts'\n")
    expect(config).toContain("\nimport { GO_MS, SAYS } from './src/loader/look.ts'\n")
    // The words the build takes for this line, by their name in src/copy.ts; then the line whole.
    expect(/offLine\(said\([^\n]*, '(\w+)'\), PRE_FACE, SAYS\)\)/.exec(config)?.[1], 'the words the build takes for this line, by their name in src/copy.ts').toBe('noscript')
    expect(config).toContain(`.replace('${MARK}', () => offLine(said(readFileSync(new URL('./src/copy.ts', import.meta.url), 'utf8'), 'noscript'), PRE_FACE, SAYS))`)
  })

  it('is one element that such a browser alone shows: the words in their sentences, in the names of the notice’s sheet, with no status, no button and no script', () => {
    const parts = cut(copy.noscript)
    expect(parts).toHaveLength(2)
    expect(parts.join(' ')).toBe(copy.noscript)
    expect(line).toBe(
      `<noscript><p class="${SAYS.line}" style="font-family:'Jost','${FACE}',ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif"><span class="${SAYS.words}"><span>${parts[0]}</span> <span>${parts[1]}</span></span></p></noscript>`,
    )
    expect(line).not.toMatch(/<script|role=|<button|<img|\n/)
    expect(line.split('<noscript>')).toHaveLength(2)
    expect(line.split('</noscript>')).toHaveLength(2)
    expect(line.split(' class="')).toHaveLength(3)
    expect(line.split(' style="')).toHaveLength(2)
  })

  it('has the nodes that the page’s answer writes for its words (src/ui/answer.ts): the line, the node of its words, each sentence a part of its own and one space between them; less the status, the name of a globe that stopped and the button', () => {
    const p = page({ answer: true })
    p.refused()
    const written = p.ui.kids[0] as Part & { className?: string }
    const words = written.kids[0] as Part & { className?: string }
    const tag = (k: Kid): string => (typeof k === 'string' ? k : k.tagName)
    // What the answer writes where the page's script did not come.
    const names = [written.tagName, String(written.className).split(' ')[0], words.tagName, String(words.className)]
    expect(names).toEqual(['p', SAYS.line, 'span', SAYS.words])
    expect(words.kids.map(tag)).toEqual(['span', ' ', 'span'])
    // The line for a browser without scripts, read as nodes.
    const read = /^<noscript><(\w+) class="([^"]+)" style="[^"]+"><(\w+) class="([^"]+)">(.*)<\/\3><\/\1><\/noscript>$/.exec(line)
    expect(read?.slice(1, 5)).toEqual(names)
    expect((read?.[5] ?? '').replace(/<(\w+)>[^<]*<\/\1>/g, '$1')).toBe(words.kids.map(tag).join(''))
  })

  it('names the faces of the notice’s sheet once more, with the loader’s face, which is in the page, behind the page’s own, which a script asks for', () => {
    const faces = new RegExp(`\\.${SAYS.line}\\{[^}]*;font:[^;]*/[\\d.]+ ([^;]+);`).exec(SAYS_CSS)?.[1] ?? 'no faces in the sheet'
    expect(faces.startsWith("'Jost',"), faces).toBe(true)
    expect(/ style="font-family:([^"]+)"/.exec(line)?.[1]).toBe(faces.replace("'Jost',", `'Jost','${FACE}',`))
  })

  it('writes a sign of a tag or of a name in the words as text, and refuses a name that is no plain word', () => {
    const odd = offLine('a < b & c > d. <script>x</script>', FACE, SAYS)
    expect(odd).toContain('<span>a &lt; b &amp; c &gt; d.</span> <span>&lt;script&gt;x&lt;/script&gt;</span>')
    expect(odd).not.toMatch(/<script/)
    expect(() => offLine(copy.noscript, "Jost'Pre", SAYS)).toThrow(/holds more than letters/)
    expect(() => offLine(copy.noscript, FACE, { line: 'says"', words: SAYS.words })).toThrow(/holds more than letters/)
    expect(() => offLine(copy.noscript, FACE, { line: SAYS.line, words: 'a>b' })).toThrow(/holds more than letters/)
  })

  it.skipIf(built === null)('stands in the built page once, whole, between the loader’s nodes and the first script, and no mark is left (read from dist/index.html)', () => {
    const page = built ?? ''
    expect(page).not.toContain(MARK)
    expect(page.split(line)).toHaveLength(2)
    expect(page.split('<noscript')).toHaveLength(2)
    expect(page).toContain(`\n    ${line}\n    <script>\n`)
    const nodes = page.indexOf(` id="${ID.root}"`)
    expect(nodes).toBeGreaterThan(0)
    expect(nodes).toBeLessThan(page.indexOf(line))
    // The one sheet that gives the line its look is in the head of that page.
    expect(page.indexOf(`<style id="${SAYS.sheet}">`)).toBeGreaterThan(0)
    expect(page.indexOf(`<style id="${SAYS.sheet}">`)).toBeLessThan(page.indexOf('</head>'))
  })
})
