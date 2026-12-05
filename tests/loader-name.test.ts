import { describe, expect, it } from 'vitest'
import { CSS, html, parts, WORDS } from '../src/loader/look'

/**
 * What the pre-loader leaves unsaid and how its step is set (Order 694, W1 and W4): the page's name is kept for a reader
 * and shown to no one, and the step at work is one line in every plan of the sheet.
 */

interface Node {
  tag: string
  name?: string
  id?: string
  text?: string
  attrs?: Record<string, string>
  parts?: Node[]
}
const all = (node: Node): Node[] => [node, ...(node.parts ?? []).flatMap(all)]
/** What a browser reads out of an attribute's value as the page carries it. */
const unescaped = (text: string): string => text.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

describe('the page’s name in the loader (Order 694, W1)', () => {
  it('is carried once, by the bar a reader is told of, and by no node that is seen', () => {
    const nodes = all(parts())
    const named = nodes.filter((n) => n.attrs && 'aria-label' in n.attrs)
    expect(named).toHaveLength(1)
    expect(named[0]!.attrs!.role).toBe('progressbar')
    expect(named[0]!.attrs!['aria-label']).toBe(WORDS.name)
    // No name is borrowed from a node: there is none to borrow it from.
    expect(nodes.filter((n) => n.attrs && 'aria-labelledby' in n.attrs)).toEqual([])
    expect(nodes.filter((n) => (n.text ?? '').toLowerCase().includes(WORDS.name.toLowerCase()))).toEqual([])
    const page = html()
    expect(page.split(WORDS.name)).toHaveLength(2)
    expect(page).toContain(`aria-label="${WORDS.name}"`)
    expect(page).not.toContain('aria-labelledby')
    expect(CSS).not.toContain('pre-name')
  })

  it('is written into the page as an attribute’s value, whatever marks it holds', () => {
    const name = 'Snow "Globe" & <Seasons>'
    const page = html(parts({ ...WORDS, name } as unknown as typeof WORDS))
    expect(page).toContain('aria-label="Snow &quot;Globe&quot; &amp; &lt;Seasons&gt;"')
    // The value ends where the name ends, and a browser reads the name back letter for letter.
    const values = [...page.matchAll(/ aria-label="([^"]*)"/g)].map((m) => unescaped(m[1]!))
    expect(values).toEqual([name])
    // Nothing of the name stands in the page as marks of its own.
    expect(page).not.toContain('"Globe"')
    expect(page).not.toContain('<Seasons>')
    expect(page).not.toMatch(/&(?!amp;|quot;|lt;|gt;)/)
    // The page's other nodes are as they are without it.
    expect(page.replace(/ aria-label="[^"]*"/, '')).toBe(html().replace(/ aria-label="[^"]*"/, ''))
  })
})

describe('a step’s line in the sheet (Order 694, W4)', () => {
  it('is one line in every plan of the sheet: nothing lets the step wrap', () => {
    const rules = [...CSS.matchAll(/(^|[},\n])([^{}\n]*\.pre-step[^{}]*)\{([^}]*)\}/g)].map((m) => m[3]!)
    expect(rules.length).toBeGreaterThan(0)
    const wraps = rules.flatMap((body) => [...body.matchAll(/white-space:([^;}]+)/g)].map((m) => m[1]))
    expect(wraps).toEqual(['nowrap'])
    // The step's own type has a floor of 12 px where it is set first; that no plan of the sheet goes under it is the
    // smallest letter that tools/loaderfit.mjs measures at every window.
    const sizes = rules.flatMap((body) => [...body.matchAll(/font-size:([^;}]+)/g)].map((m) => m[1]!))
    expect(sizes[0]).toBe('max(.78em,12px)')
  })
})
