import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { createGfx } from '../src/core/gl'
import { readParams } from '../src/core/params'

/**
 * three reads what the compiler said of a program at its first use and writes it to the console
 * (`renderer.debug.checkShaderErrors`). The render tools read those lines on the pages they open. A visitor's page does
 * not ask: Direct3D has a warning for a shader that draws as it should, and it stood in the visitor's console. A tool
 * that draws from the visitor's route (tools/poster.mjs) keeps the question by a mark it sets on the window
 * (tools/lib/shaders.mjs). With a shader broken on purpose the built page is read by `npm run shadercheck`.
 */

vi.mock('three', async (original) => ({
  ...(await original<typeof import('three')>()),
  // The renderer as three makes it: the check is on until a page turns it off.
  WebGLRenderer: class {
    debug = { checkShaderErrors: true, onShaderError: null }
    info = { autoReset: true }
    outputColorSpace = ''
    toneMapping = 0
    autoClear = false
    setPixelRatio(): void {}
  },
}))

const card = { RENDERER: 1, MAX_TEXTURE_SIZE: 2, MAX_SAMPLES: 3, getExtension: (): null => null, getParameter: (): number => 4096 }
const canvas = { getContext: () => card } as unknown as HTMLCanvasElement
const checks = (opts: { preserve: boolean; visitor?: boolean; shaderCheck?: boolean }): boolean => createGfx(canvas, { deny: [], ...opts }).renderer.debug.checkShaderErrors

describe('what three asks the shader compiler', () => {
  it('live page: false, capture page: true', () => {
    expect(checks({ preserve: false, visitor: true })).toBe(false)
    expect(checks({ preserve: true, visitor: false })).toBe(true)
    // A page that says nothing of itself is read as a tool's.
    expect(checks({ preserve: true })).toBe(true)
  })

  it('live page that a tool marked: true, and the mark alone does it', () => {
    expect(checks({ preserve: false, visitor: true, shaderCheck: true })).toBe(true)
    expect(checks({ preserve: false, visitor: true, shaderCheck: false })).toBe(false)
    expect(checks({ preserve: true, visitor: false, shaderCheck: false })).toBe(true)
  })

  it('is told by the one word that gives a live page its answer to a lost context', () => {
    const main = readFileSync('src/main.ts', 'utf8')
    expect(main).toContain("const capture = params.mode === 'capture'\n")
    expect(main).toContain('const visitor = !capture\n')
    expect(main).toContain('const context = visitor ? new ContextWatch(canvas) : null\n')
    expect(main).toContain('createGfx(canvas, { deny: params.deny, preserve: capture, visitor, shaderCheck: window.shaderCheck === true })')
    expect(main.match(/createGfx\(/g)).toHaveLength(1)
    expect(main.match(/checkShaderErrors/g)).toBeNull()
  })

  it('the watch of the context is made before the renderer: its listeners are on the canvas first, and are heard before any of the renderer', () => {
    const main = readFileSync('src/main.ts', 'utf8')
    expect(main.indexOf('new ContextWatch(canvas)')).toBeGreaterThan(-1)
    expect(main.indexOf('new ContextWatch(canvas)')).toBeLessThan(main.indexOf('createGfx(canvas'))
  })

  it('the mark is read from the window, once, as the one value a tool sets, and the visitor path does not turn on it', () => {
    const main = readFileSync('src/main.ts', 'utf8')
    // Its declaration and its one reading: nothing in the page writes it, and no other line of the page asks for it.
    expect(main.match(/shaderCheck/g)).toHaveLength(3)
    expect(main.match(/window\.shaderCheck === true/g)).toHaveLength(1)
    expect(main).not.toMatch(/shaderCheck\s*=[^=]/)
    for (const file of ['src/app/app.ts', 'src/app/lost.ts', 'src/core/params.ts', 'index.html']) expect(readFileSync(file, 'utf8')).not.toMatch(/shaderCheck/i)
    // The watch of the context is the visitor's, marked or not.
    expect(main).not.toMatch(/ContextWatch\(canvas\)[^\n]*shaderCheck|shaderCheck[^\n]*ContextWatch/)
  })

  it('no address carries the mark', () => {
    const plain = readParams('?season=winter', 'example.org')
    for (const search of ['?season=winter&shaderCheck=true', '?season=winter&shaderCheck=1&shadercheck=1&check=shaders', '?shaderCheck']) {
      expect(readParams(search, 'example.org')).toEqual({ ...plain, season: readParams(search, 'example.org').season })
      expect(JSON.stringify(readParams(search, 'localhost'))).not.toMatch(/shader/i)
    }
  })

  it('the tool that draws the first stills from the live route sets the mark before it opens the page', () => {
    const lib = readFileSync('tools/lib/shaders.mjs', 'utf8')
    expect(lib).toMatch(/export const keepShaderCheck = \(page\) =>\n  page\.addInitScript\(\(\) => \{\n    window\.shaderCheck = true\n  \}\)/)
    const poster = readFileSync('tools/poster.mjs', 'utf8')
    const draw = poster.slice(poster.indexOf('async function draw('))
    const mark = draw.indexOf('await keepShaderCheck(page)')
    const open = draw.indexOf('await page.goto(')
    expect(mark).toBeGreaterThan(0)
    expect(open).toBeGreaterThan(mark)
    // The address the stills are drawn from is the visitor's: a season and a quality, and nothing of the mark.
    expect(draw.slice(open, draw.indexOf('\n', open))).toBe('await page.goto(`${session.server.url}?season=${season}&quality=${TOP}`)')
  })
})
