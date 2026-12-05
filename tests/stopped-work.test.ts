import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { copy } from '../src/copy'
import { showCannot } from '../src/ui/cannot'

/**
 * A page that lost its picture and stands: the work that was under way is let go, and the words are said by the status
 * node that was in the page already.
 */

/** As much of an element as the notice touches. */
class Part {
  kids: Part[] = []
  parent: Part | null = null
  textContent = ''
  style = { cssText: '' }
  attrs: Record<string, string> = {}
  /** How often this part was taken out of its parent. */
  removed = 0
  constructor(readonly name = '') {}
  get childNodes(): Part[] {
    return this.kids
  }
  setAttribute(name: string, value: string): void {
    this.attrs[name] = value
  }
  append(...parts: (Part | string)[]): void {
    for (const p of parts) {
      if (typeof p === 'string') continue
      p.parent = this
      this.kids.push(p)
    }
  }
  remove(): void {
    if (!this.parent) return
    this.parent.kids = this.parent.kids.filter((k) => k !== this)
    this.parent = null
    this.removed++
  }
  replaceChildren(...parts: Part[]): void {
    for (const k of [...this.kids]) k.remove()
    this.append(...parts)
  }
  contains(other: Part | null): boolean {
    for (let p = other; p; p = p.parent) if (p === this) return true
    return false
  }
}

const page = (): { root: Part; controls: Part; status: Part; opening: Part; dataset: Record<string, string> } => {
  const dataset: Record<string, string> = {}
  vi.stubGlobal('document', { createElement: () => new Part(), documentElement: { dataset } })
  const root = new Part('root')
  const controls = new Part('controls')
  const status = new Part('status')
  const opening = new Part('opening')
  status.setAttribute('role', 'status')
  status.textContent = 'Winter'
  controls.append(status)
  root.append(controls, opening)
  return { root, controls, status, opening, dataset }
}

describe('the words of a page that stands, and the status node that was there before them', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('are put into the status node that is in the page already: it is never taken out, and the line that is seen is no second status', () => {
    for (const which of ['lost', 'cannot'] as const) {
      const p = page()
      const line = showCannot(p.root as unknown as HTMLElement, which, p.status as unknown as HTMLElement) as unknown as Part
      expect(p.status.textContent).toBe(copy[which])
      expect([p.status.removed, p.controls.removed, p.status.parent, p.controls.parent]).toEqual([0, 0, p.controls, p.root])
      // All else that was in the interface is gone, and the line is in it.
      expect([p.root.kids, p.opening.removed, p.dataset]).toEqual([[p.controls, line], 1, { cannot: '1' }])
      expect(line.attrs).toEqual({})
      expect(p.status.attrs).toEqual({ role: 'status' })
    }
  })

  it('look the same with and without that node, and without it the line is the status as before', () => {
    // The look is the names that the line and its parts carry (the notice's sheet, src/loader/look.ts); none carries style text.
    const look = (line: Part): string[] => [line, ...line.kids, ...line.kids.flatMap((k) => k.kids)].map((p) => `${(p as unknown as { className?: string }).className ?? ''} | ${p.style.cssText} | ${p.textContent}`)
    const a = page()
    const withNode = showCannot(a.root as unknown as HTMLElement, 'lost', a.status as unknown as HTMLElement) as unknown as Part
    const b = page()
    const without = showCannot(b.root as unknown as HTMLElement, 'lost') as unknown as Part
    expect(look(withNode)).toEqual(look(without))
    expect(look(without).join(' ')).toContain('The globe stopped drawing.')
    expect([b.root.kids, without.attrs, b.status.textContent]).toEqual([[without], { role: 'status' }, 'Winter'])
    // A node that is not in the interface is not written to: the line is the status.
    const c = page()
    const stray = new Part('stray')
    const line = showCannot(c.root as unknown as HTMLElement, 'lost', stray as unknown as HTMLElement) as unknown as Part
    expect([c.root.kids, line.attrs, stray.textContent]).toEqual([[line], { role: 'status' }, ''])
  })

  it('the interface leaves its status node in the page for them, alone and empty, and the app hands it on', () => {
    const ui = readFileSync('src/ui/index.ts', 'utf8')
    const app = readFileSync('src/app/app.ts', 'utf8')
    expect(ui).toMatch(/ {4}dispose\(keep = false\): HTMLElement \| null \{\n/)
    expect(ui).toMatch(/ {6}if \(!keep\) \{\n {8}ui\.remove\(\)\n {8}return null\n {6}\}\n {6}for \(const part of \[\.\.\.ui\.childNodes\]\) if \(part !== live\) part\.remove\(\)\n {6}live\.textContent = ''\n {6}return live\n/)
    expect(app).toMatch(/ {6}showCannot\(ui, 'lost', face\?\.dispose\(true\) \?\? null\)\n/)
    expect(app.match(/dispose\(true\)/g)).toHaveLength(1)
  })
})

describe('work that was under way when the page stopped', () => {
  const app = readFileSync('src/app/app.ts', 'utf8')
  const stand = app.slice(app.indexOf('    stand(): string {\n'), app.indexOf('    cannot(): void {\n'))

  it('the engine is told to stop with the stage and the pictures', () => {
    expect(stand).toMatch(/ {6}cancelAnimationFrame\(next\)\n {6}keepStill\(\)\n {6}stage\.stop\?\.\(\)\n {6}stopDetail\(\)\n {6}sim\.stop\?\.\(\)\n/)
    const runner = readFileSync('src/particles/engine/remote.ts', 'utf8')
    expect(runner).toMatch(/ {2}stop\(\): void \{\n {4}this\.drop\(\)\n {2}\}\n/)
  })

  it('the sound that arrives after the picture is gone is not made', () => {
    expect(app).toMatch(/ {4}if \(!audioShips \|\| probing \|\| gone\) return\n {4}const audio = await loadAudio\(\)\n(?: {4}\/\/.*\n)* {4}if \(gone\) return\n {4}if \(!audio\) \{\n/)
  })

  it('a whole picture that is decoded and waits for its frame is let go, one on its way is let go when it comes, and no more are fetched', () => {
    const textures = readFileSync('src/core/textures.ts', 'utf8')
    expect(textures).toMatch(/export function stopDetail\(\): void \{\n {2}stopped = true\n {2}for \(const bitmap of decoded\) bitmap\.close\(\)\n {2}decoded\.clear\(\)\n\}\n/)
    expect(textures).toMatch(/ {4}for \(let o = stopped \? undefined : owed\.shift\(\); o; o = stopped \? undefined : owed\.shift\(\)\) \{\n/)
    expect(textures).toMatch(/ {8}assets\.release\(file\.path\)\n(?: {8}\/\/.*\n)* {8}if \(stopped\) return bitmap\.close\(\)\n {8}decoded\.add\(bitmap\)\n {8}handing = handing\.then\(turn\)\.then\(\(\) => \{\n {10}decoded\.delete\(bitmap\)\n {10}if \(stopped\) return bitmap\.close\(\)\n/)
  })
})
